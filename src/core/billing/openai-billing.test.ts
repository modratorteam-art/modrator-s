import { describe, expect, it } from "vitest";
import { openSecret, sealSecret } from "./secret-box";
import { classifyResponse, testKey, transcribeModelBillable, validateKeyShape } from "./openai-keys";
import { computeModelCosts, ratesToApprove, sellUsdPerM, splitLineItem, syncWindow, type CostLine, type UsageLine } from "./openai-cost";
import { sellRatePerM } from "./pricing";

const SECRET = "x".repeat(64);
const res = (status: number, body = "{}") => new Response(body, { status });

describe("secure key storage", () => {
  it("encrypts and decrypts; ciphertext never contains the key", async () => {
    const box = await sealSecret("sk-test-1234567890abcdefghij", SECRET);
    expect(box.ciphertext).not.toContain("sk-test");
    expect(await openSecret(box, SECRET)).toBe("sk-test-1234567890abcdefghij");
  });
  it("replacing a key yields a new ciphertext (random IV)", async () => {
    const a = await sealSecret("sk-same-key-000000000000", SECRET), b = await sealSecret("sk-same-key-000000000000", SECRET);
    expect(a.iv).not.toBe(b.iv);
  });
  it("wrong or missing encryption secret fails", async () => {
    const box = await sealSecret("sk-abc-00000000000000000000", SECRET);
    await expect(openSecret(box, "y".repeat(64))).rejects.toThrow();
    await expect(sealSecret("sk-abc", "")).rejects.toThrow();
  });
});

describe("key validation and connection tests", () => {
  it("rejects invalid shapes and wrong key kinds", () => {
    expect(validateKeyShape("admin", "bad")).not.toBeNull();
    expect(validateKeyShape("admin", "sk-proj-aaaaaaaaaaaaaaaaaaaa")).not.toBeNull();
    expect(validateKeyShape("usage", "sk-admin-aaaaaaaaaaaaaaaaaaaa")).not.toBeNull();
    expect(validateKeyShape("admin", "sk-admin-aaaaaaaaaaaaaaaaaaaa")).toBeNull();
    expect(validateKeyShape("usage", "sk-proj-aaaaaaaaaaaaaaaaaaaa")).toBeNull();
  });
  it("classifies auth failure, missing permissions and connection errors", () => {
    expect(classifyResponse(200, "").status).toBe("ok");
    expect(classifyResponse(401, "").status).toBe("auth_failed");
    expect(classifyResponse(403, "").status).toBe("insufficient_permissions");
    expect(classifyResponse(500, "").status).toBe("connection_error");
  });
  it("admin key is tested on costs AND usage independently", async () => {
    const seen: string[] = [];
    const ok = await testKey("admin", "k", async (u) => { seen.push(u); return res(200); });
    expect(ok.status).toBe("ok");
    expect(seen.some((u) => u.includes("/organization/costs"))).toBe(true);
    expect(seen.some((u) => u.includes("/organization/usage/completions"))).toBe(true);
    const perm = await testKey("admin", "k", async (u) => res(u.includes("usage") ? 403 : 200));
    expect(perm.status).toBe("insufficient_permissions");
  });
  it("usage key success, auth failure and network error", async () => {
    expect((await testKey("usage", "k", async () => res(200))).status).toBe("ok");
    expect((await testKey("usage", "k", async () => res(401))).status).toBe("auth_failed");
    expect((await testKey("usage", "k", async () => { throw new Error("ECONNRESET"); })).status).toBe("connection_error");
  });
  it("voice transcription must be token-billed", () => {
    expect(transcribeModelBillable("gpt-4o-mini-transcribe")).toBe(true);
    expect(transcribeModelBillable("whisper-1")).toBe(false);
  });
});

const w = syncWindow(new Date("2026-10-15T10:00:00Z"));
const day = (n: number) => ({ start: w.start + n * 86400, end: w.start + (n + 1) * 86400 });
const cost = (lineItem: string, usd: number, n = 0): CostLine => ({ lineItem, usd, ...day(n) });
const use = (model: string, input: number, output: number, n = 0): UsageLine => ({ model, input, cachedInput: 0, output, ...day(n) });

describe("actual cost per 1M tokens", () => {
  it("window uses complete days ending yesterday", () => {
    expect(new Date(w.end * 1000).toISOString()).toBe("2026-10-14T00:00:00.000Z");
    expect(w.end - w.start).toBe(7 * 86400);
  });
  it("splits line items into input/output", () => {
    expect(splitLineItem("gpt-4o-mini, cached input")).toEqual({ model: "gpt-4o-mini", kind: "input" });
    expect(splitLineItem("gpt-4o-mini, output").kind).toBe("output");
  });
  it("computes input and output $/M separately", () => {
    const r = computeModelCosts(w, [cost("m, input", 0.3), cost("m, output", 1.2)], [use("m", 2_000_000, 2_000_000)]);
    expect(r.models[0]!.inputUsdPerM).toBeCloseTo(0.15);
    expect(r.models[0]!.outputUsdPerM).toBeCloseTo(0.6);
    expect(r.models[0]!.valid).toBe(true);
  });
  it("never mixes periods: data outside the window is ignored", () => {
    const outside = { lineItem: "m, input", usd: 99, start: w.end, end: w.end + 86400 };
    const r = computeModelCosts(w, [cost("m, input", 0.3), cost("m, output", 1.2), outside], [use("m", 2_000_000, 2_000_000)]);
    expect(r.models[0]!.inputUsdPerM).toBeCloseTo(0.15);
    expect(r.issues.join()).toContain("خارج فترة");
  });
  it("incomplete data is not approved (keeps last approved rate)", () => {
    const r = computeModelCosts(w, [cost("m, input", 0.3)], [use("m", 1_000_000, 1_000_000)]);
    expect(r.models[0]!.valid).toBe(false);
    expect(ratesToApprove(r.models, [])).toEqual([]);
    expect(ratesToApprove(computeModelCosts(w, [], []).models, [])).toEqual([]);
  });
  it("non-token costs are reported as unattributed, not distributed", () => {
    const r = computeModelCosts(w, [cost("m, input", 1), cost("m, output", 1), cost("web search", 5)], [use("m", 1e6, 1e6)]);
    expect(r.unattributed).toEqual([{ lineItem: "web search", usd: 5 }]);
    expect(r.models[0]!.inputUsdPerM).toBe(1);
  });
  it("alias maps only when exactly one dated snapshot matches", () => {
    const r = computeModelCosts(w, [cost("gpt-4o-mini-2024-07-18, input", 1), cost("gpt-4o-mini-2024-07-18, output", 2)], [use("gpt-4o-mini-2024-07-18", 1e6, 1e6)]);
    expect(ratesToApprove(r.models, ["gpt-4o-mini"]).map((x) => x.model)).toEqual(["gpt-4o-mini-2024-07-18", "gpt-4o-mini"]);
  });
});

describe("sale price", () => {
  it("100% margin doubles the cost", () => {
    expect(sellUsdPerM(0.15, 100)).toBeCloseTo(0.3);
    expect(sellUsdPerM(0.6, 100)).toBeCloseTo(1.2);
  });
  it("converts to EGP with the admin exchange rate", () => {
    expect(sellRatePerM(0.15, 100, 50)).toBeCloseTo(15);
    expect(() => sellRatePerM(1, 100, 0)).toThrow();
  });
});
