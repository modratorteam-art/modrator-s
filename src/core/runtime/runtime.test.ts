import { describe, expect, it } from "vitest";
import { SAFE_PRICE, verifyClaims } from "./claims";
import { actionKey, auditForPublish, canSendAutomatic, planDataSteps } from "./guards";
import { parseIntent } from "./intent";

const facts = { prices: [500, 60], numbers: [], phones: ["01012345678"], deliveryPromise: null };

describe("claim verifier", () => {
  it("keeps a price that exists in the facts", () => expect(verifyClaims("السعر 500 ج.م", facts).ok).toBe(true));
  it("replaces a price not in the facts", () => {
    const r = verifyClaims("السعر 450 جنيه", facts);
    expect(r.text).toContain(SAFE_PRICE); expect(r.issues[0]?.kind).toBe("price");
  });
  it("reads Arabic digits", () => expect(verifyClaims("السعر ٤٥٠ جنيه", facts).ok).toBe(false));
  it("removes an unbacked delivery promise", () => {
    const r = verifyClaims("المنتج متاح. التوصيل غدًا إن شاء الله.", facts);
    expect(r.text).not.toContain("غدًا");
  });
  it("removes an unknown phone number", () => expect(verifyClaims("كلمنا على 01198765432", facts).text).not.toContain("01198765432"));
});

describe("guards", () => {
  it("blocks sends on human-held conversations", () => expect(canSendAutomatic("needs_human").ok).toBe(false));
  it("allows open conversations", () => expect(canSendAutomatic("open").ok).toBe(true));
  it("action key ignores key order and case", async () => {
    expect(await actionKey("w", "c", "K08", { a: "X", b: 1 })).toBe(await actionKey("w", "c", "K08", { b: 1, a: "x " }));
    expect(await actionKey("w", "c", "K08", { a: 1 })).not.toBe(await actionKey("w", "c", "K09", { a: 1 }));
  });
  it("skips order history for unknown customers", () => expect(planDataSteps({ hasCustomer: false, productQuery: true, productResolved: false, needsVariant: false }).find((s) => s.code === "G08")?.run).toBe(false));
  it("publish audit flags a missing blocker", () => expect(auditForPublish([{ code: "A02" }], []).length).toBeGreaterThan(0));
});

describe("intent", () => {
  it("unknown intent falls back to other", () => expect(parseIntent({ intent: "hack", confidence: 2 })).toEqual({ intent: "other", confidence: 1, product: null }));
});
