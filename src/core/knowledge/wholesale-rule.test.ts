import { describe, it, expect } from "vitest";
import { buildKnowledgeIndex, validateProposal } from "./index";

const index = buildKnowledgeIndex([]);
const facts = [{ text: "الجملة تتحول لخدمة العملاء", nature: "confirmed" }];
describe("wholesale handling is a guidance card, not a policy", () => {
  it("rejects a new 'wholesale policy' for a shop", () =>
    expect(validateProposal({ action_type: "create", source_type: "policy", payload: { policy_key: "wholesale_policy", title: "سياسة الجملة", content: "..." }, facts }, index, "ecommerce").ok).toBe(false));
  it("accepts the same rule as a guidance card", () =>
    expect(validateProposal({ action_type: "create", source_type: "guidance", payload: { title: "طلب شراء بالجملة", description: "نعرض الأسعار والصور ثم نحوّل لخدمة العملاء" }, facts }, index, "ecommerce").ok).toBe(true));
});
