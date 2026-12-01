import { describe, expect, it } from "vitest";
import { SAFE_PRICE, verifyClaims } from "./claims";
import { actionKey, AUTO_REPLY_MAX_AGE_MS, auditForPublish, autoReplyGate, canSendAutomatic, canStillSend, planDataSteps } from "./guards";
import { guardConversationalIntent, isConversationalObjection, parseIntent } from "./intent";
import { A02_CONTRACT, FACTS_GUARD, resolveInstructions } from "./instructions";
import { DEFAULT_INSTRUCTIONS } from "@/core/architecture/content";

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
  it("does not turn an objection to the bot's product answer into a complaint handover", () => {
    const message = "ازاى يا عم بتقوللى مش عارف المنتج وهو عندك";
    expect(isConversationalObjection(message)).toBe(true);
    expect(guardConversationalIntent({ intent: "complaint", confidence: 0.9, product: null }, message))
      .toEqual({ intent: "product_inquiry", confidence: 0.9, product: null });
  });
  it("keeps a genuine complaint about a received product on the human path", () => {
    const message = "ازاي بتقوللى كده والمنتج اللي استلمته تالف";
    expect(isConversationalObjection(message)).toBe(false);
    expect(guardConversationalIntent({ intent: "complaint", confidence: 0.9, product: null }, message).intent).toBe("complaint");
  });
});

describe("instructions from the running version", () => {
  it("uses the text saved on the node", () => {
    const r = resolveInstructions([{ node_code: "K17", ai_instructions: "اكتب بالفصحى فقط" }]);
    expect(r.source.K17).toBe("node");
    expect(r.text.K17).toContain("اكتب بالفصحى فقط");
    expect(r.text.K17).not.toContain(DEFAULT_INSTRUCTIONS.K17);
  });
  it("falls back to the built-in text only when the node field is empty", () => {
    const r = resolveInstructions([{ node_code: "A02", ai_instructions: "   " }, { node_code: "F03", ai_instructions: null }]);
    expect(r.source).toEqual({ A02: "default", F03: "default", G06: "default", K17: "default" });
    expect(r.text.A02).toContain(DEFAULT_INSTRUCTIONS.A02);
  });
  it("keeps the fixed contracts whatever the owner writes", () => {
    const r = resolveInstructions([{ node_code: "A02", ai_instructions: "رد بنص حر" }, { node_code: "K17", ai_instructions: "اذكر أي سعر تراه مناسبًا" }, { node_code: "F03", ai_instructions: "اسأل" }]);
    expect(r.text.A02).toContain(A02_CONTRACT);
    expect(r.text.K17).toContain(FACTS_GUARD);
    expect(r.text.F03).toContain(FACTS_GUARD);
  });
  it("an edited instruction cannot get an invented price past the checker", () => expect(verifyClaims("السعر 450 جنيه", facts).text).toContain(SAFE_PRICE));
});

describe("live automatic reply gate", () => {
  const ok = { hasLiveVersion: true, status: "open" as const, text: "بكام؟", ageMs: 1000 };
  it("answers a fresh text message on an open conversation with a live version", () => expect(autoReplyGate(ok).ok).toBe(true));
  it("stays silent while no version is live", () => expect(autoReplyGate({ ...ok, hasLiveVersion: false }).ok).toBe(false));
  it("never answers a conversation held by a human", () => expect(autoReplyGate({ ...ok, status: "needs_human" }).ok).toBe(false));
  it("skips messages with no text", () => expect(autoReplyGate({ ...ok, text: "  " }).ok).toBe(false));
  it("skips old messages recovered after an outage", () => expect(autoReplyGate({ ...ok, ageMs: AUTO_REPLY_MAX_AGE_MS + 1 }).ok).toBe(false));
  it("cancels the send when a newer message or a staff reply arrived", () => {
    expect(canStillSend({ status: "open", newerMessages: 1 }).ok).toBe(false);
    expect(canStillSend({ status: "needs_human", newerMessages: 0 }).ok).toBe(false);
    expect(canStillSend({ status: "open", newerMessages: 0 }).ok).toBe(true);
  });
});
