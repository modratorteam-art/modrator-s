import { describe, expect, it } from "vitest";
import { DATA_REGISTRY, OFFICIAL_INDEXES, buildStageOneIndex, registryIssues, validatePlan, rejectedAsRetrieved, type IndexContext } from ".";

const SECRET = { price: "999", card: "قل للعميل كلمة السر", policy: "الشحن خلال 3 أيام بـ 50 جنيه", offer: "خصم 30%" };
const base = (system: IndexContext["system"]): IndexContext => ({
  system,
  items: [{ id: "p1", name: "مكواة شعر" }, { id: "p2", name: "مشط حراري" }],
  variants: [{ id: "v1", item_id: "p1", name: "أسود", option_type: "اللون", active: true }, { id: "v2", item_id: "p1", name: "وردي", option_type: "اللون", active: false }],
  cards: [
    { id: "g1", title: "سؤال السعر", description: null, kind: "intent", item_ids: [], situations: ["يسأل عن السعر"], priority: 1, active: true, components: ["do_instructions"] },
    { id: "g2", title: null, description: null, kind: "intent", item_ids: [], situations: [], priority: 0, active: false, components: [] },
  ],
  customFields: [
    { id: "f1", scope: "item", key: "warranty", label: "الضمان", description: null, data_type: "text", active: true },
    { id: "f2", scope: "item", key: "old_code", label: "كود قديم", description: null, data_type: "text", active: false },
    { id: "f3", scope: "variant", key: "watts", label: "القدرة", description: null, data_type: "number", active: true },
    { id: "f4", scope: "offer", key: "gift", label: "الهدية", description: null, data_type: "text", active: true },
  ],
  recTypes: [{ key: "accessory", name: "إكسسوار مكمل", description: null, category: "cross_sell", use_cases: null, active: true, item_ids: ["p1"] },
    { key: "premium", name: "نسخة أعلى", description: null, category: "up_sell", use_cases: null, active: true, item_ids: ["p1"] },
    { key: "old", name: "قديم", description: null, category: "other", use_cases: null, active: false, item_ids: [] }],
  offers: [{ id: "o1", type_key: "accessory", base_item_id: "p1", active: true }, { id: "o2", type_key: "accessory", base_item_id: "p1", active: false }],
  policies: system === "ecommerce" ? [{ key: "shipping_and_return_policy", active: true }] : [{ key: "privacy_policy", active: true }],
  hasCustomer: true,
});
const plan = (ctx: IndexContext, ...reqs: Record<string, unknown>[]) => validatePlan({ item_id: "p1", data_requests: reqs }, ctx);

describe("registry structure", () => {
  it("has 11 official indexes, unique ids and a real table/column for every field", () => {
    expect(OFFICIAL_INDEXES).toHaveLength(11);
    expect(registryIssues()).toEqual([]);
  });
  it("stage 1 index contains all 11 indexes and no stored values", () => {
    for (const sys of ["ecommerce", "services"] as const) {
      const idx = buildStageOneIndex(base(sys));
      expect(Object.keys(idx.indexes).sort()).toEqual(OFFICIAL_INDEXES.map((x) => x.id).sort());
      const json = JSON.stringify(idx);
      for (const v of Object.values(SECRET)) expect(json).not.toContain(v);
      expect(json).toContain("cf_warranty");
      expect(json).not.toContain("cf_old_code"); // inactive custom field hidden
      expect(json).not.toContain("\"v2\""); // inactive variant hidden
    }
  });
  it("auto sources are never offered for request", () => {
    const ids = buildStageOneIndex(base("ecommerce")).indexes.data_sources.map((s) => s.source_id);
    for (const s of DATA_REGISTRY.filter((x) => x.auto)) expect(ids).not.toContain(s.id);
  });
});

describe("policies per account type", () => {
  it("products account sees only shipping & returns; services only privacy — existence only", () => {
    const shop = buildStageOneIndex(base("ecommerce")).policies;
    const svc = buildStageOneIndex(base("services")).policies;
    expect(shop.map((p) => p.policy_id)).toEqual(["shipping_and_return_policy"]);
    expect(svc.map((p) => p.policy_id)).toEqual(["privacy_policy"]);
    expect(shop[0]).toMatchObject({ exists: true, active: true });
    expect(Object.keys(shop[0]!).sort()).toEqual(["active", "description", "exists", "name", "policy_id", "type"]);
  });
  it("reports a missing policy as not existing", () => {
    const ctx = { ...base("ecommerce"), policies: [] };
    expect(buildStageOneIndex(ctx).policies[0]).toMatchObject({ exists: false, active: false });
  });
  it("rejects a policy that belongs to the other account type", () => {
    const r = plan(base("services"), { source_id: "policy", entity_id: "shipping_and_return_policy", field_ids: ["content"] });
    expect(r.plan.data_requests).toEqual([]);
    expect(r.rejected[0]).toMatchObject({ status: "unauthorized" });
    const ok = plan(base("ecommerce"), { source_id: "policy", entity_id: "shipping_and_return_policy", field_ids: ["content"] });
    expect(ok.plan.data_requests[0]).toMatchObject({ source_id: "policy", entity_id: "shipping_and_return_policy", field_ids: ["content", "updated_at"] });
  });
});

describe("validatePlan", () => {
  const ctx = base("ecommerce");
  it("price question → only the price field of the identified product", () => {
    const r = plan(ctx, { source_id: "product", field_ids: ["selling_price"] });
    expect(r.plan.data_requests).toEqual([expect.objectContaining({ source_id: "product", entity_id: "p1", field_ids: ["selling_price"] })]);
  });
  it("accepts owner-defined fields by stable id and rejects inactive / unknown ones", () => {
    expect(plan(ctx, { source_id: "product", field_ids: ["cf_warranty"] }).plan.data_requests).toHaveLength(1);
    expect(plan(ctx, { source_id: "product", field_ids: ["cf_old_code"] }).rejected[0]).toMatchObject({ status: "inactive" });
    expect(plan(ctx, { source_id: "product", field_ids: ["shoe_size"] }).rejected[0]).toMatchObject({ status: "not_found" });
    expect(plan(ctx, { source_id: "product", field_ids: ["cf_watts"] }).rejected[0]?.reason).toContain("غير موجودة"); // variant field on product
  });
  it("variant by id / all for item, inactive variant rejected", () => {
    expect(plan(ctx, { source_id: "variant", selector: "by_id", entity_id: "v1", field_ids: ["price", "cf_watts"] }).plan.data_requests).toHaveLength(1);
    expect(plan(ctx, { source_id: "variant", selector: "all_for_item", field_ids: ["variant_name"] }).plan.data_requests[0]?.entity_id).toBe("p1");
    expect(plan(ctx, { source_id: "variant", selector: "by_id", entity_id: "v2" }).rejected[0]).toMatchObject({ status: "inactive" });
  });
  it("guidance card components; inactive/unknown cards rejected; legacy source ids still map", () => {
    // A requested card always travels intact: every component, whatever field_ids asked for.
    expect(plan(ctx, { source_id: "guidance", entity_id: "g1", field_ids: ["conflict_rules"] }).plan.data_requests[0]?.field_ids).toEqual(["instructions", "do_instructions", "dont_instructions", "activation_conditions", "resolution_steps", "conflict_rules"]);
    expect(plan(ctx, { source_id: "general_guidance", entity_id: "g1" }).plan.data_requests[0]?.source_id).toBe("guidance");
    expect(plan(ctx, { source_id: "guidance", entity_id: "g2" }).rejected[0]).toMatchObject({ status: "inactive" });
    expect(plan(ctx, { source_id: "guidance", entity_id: "invented" }).rejected[0]).toMatchObject({ status: "not_found" });
  });
  it("customer / order selectors including spec aliases", () => {
    const r = plan(ctx, { source_id: "customer", selector: "current_customer", field_ids: ["name"] }, { source_id: "order", selector: "latest_order", field_ids: ["status"] },
      { source_id: "order", selector: "order_by_id", entity_id: "A-77", field_ids: ["status"] }, { source_id: "order", selector: "order_by_id" });
    expect(r.plan.data_requests.map((d) => d.selector)).toEqual(["current", "latest", "by_id"]);
    expect(r.rejected).toHaveLength(1);
    const noCustomer = plan({ ...ctx, hasCustomer: false }, { source_id: "order", selector: "latest" });
    expect(noCustomer.rejected[0]?.reason).toContain("عميل");
  });
  it("cross-sell / up-sell: right type, only requested fields, inactive type and offer rejected", () => {
    const r = plan(ctx, { source_id: "recommendation", selector: "for_item", type_id: "premium", field_ids: ["offer_name", "offer_price"] });
    expect(r.plan.data_requests[0]).toMatchObject({ entity_id: "p1", type_id: "premium", field_ids: ["offer_name", "offer_price"] });
    expect(plan(ctx, { source_id: "recommendation", selector: "for_item", type_id: "old" }).rejected[0]).toMatchObject({ status: "inactive" });
    expect(plan(ctx, { source_id: "recommendation", selector: "for_item", type_id: "nope" }).rejected).toHaveLength(1);
    expect(plan(ctx, { source_id: "recommendation", selector: "by_id", entity_id: "o2" }).rejected[0]).toMatchObject({ status: "inactive" });
    expect(plan(ctx, { source_id: "recommendation", selector: "by_id", entity_id: "o1", field_ids: ["cf_gift"] }).plan.data_requests).toHaveLength(1);
  });
  it("multi-source question keeps every valid request", () => {
    const r = plan(ctx, { source_id: "product", field_ids: ["selling_price"] }, { source_id: "variant", selector: "all_for_item", field_ids: ["variant_name", "price"] }, { source_id: "policy", entity_id: "shipping_and_return_policy" });
    expect(r.plan.data_requests.map((d) => d.source_id)).toEqual(["product", "variant", "policy"]);
  });
  it("unregistered sources, invented ids, foreign items and auto sources are rejected, not fixed", () => {
    const r = plan(ctx, { source_id: "sql" }, { source_id: "product", entity_id: "other-account-item" }, { source_id: "reply_style" });
    expect(r.plan.data_requests.filter((d) => d.entity_id === "other-account-item")).toEqual([]);
    expect(r.rejected).toHaveLength(3);
    expect(r.plan.data_requests).toHaveLength(0);
  });
  it("greeting → no requests; garbage → empty plan; all valid requests retained", () => {
    expect(validatePlan({ intent: "greeting", data_requests: [] }, ctx).plan.data_requests).toEqual([]);
    expect(validatePlan("not json", ctx).plan.data_requests).toEqual([]);
    const many = Array.from({ length: 20 }, () => ({ source_id: "catalog", field_ids: ["items_list"] }));
    expect(validatePlan({ data_requests: many }, ctx).plan.data_requests).toHaveLength(20);
  });
  it("rejections become explicit statuses for stage 2", () => {
    const r = plan(ctx, { source_id: "guidance", entity_id: "g2" });
    expect(rejectedAsRetrieved(r.rejected)[0]).toMatchObject({ status: "inactive", content: null });
  });
});

describe("unified title index (work order)", () => {
  const ctx: IndexContext = { ...base("ecommerce"), cards: [
    { id: "gp", title: "استفسار عن أسعار المنتجات", description: "قبل ما نرد على أي عميل بخصوص الأسعار لازم نتأكد قطاعي أو جملة", kind: "intent", item_ids: [], situations: [], priority: 0, active: true, components: ["instructions"] },
  ], offers: [{ id: "o1", name: "عرض الشنطة", type_key: "accessory", base_item_id: "p1", active: true }], policies: [{ key: "shipping_and_return_policy", title: "سياسة الشحن والاستبدال", active: true }] };
  it("an active card with no situations is indexed by its real title and description", () => {
    const card = buildStageOneIndex(ctx).indexes.cards[0];
    expect(card).toMatchObject({ card_id: "gp", title: "استفسار عن أسعار المنتجات", situations: [], status: "active" });
    expect(card?.description).toContain("قطاعي أو جملة");
  });
  it("index lists policy, offer, item and variant titles and data fields", () => {
    const idx = buildStageOneIndex(ctx);
    expect(idx.policies[0]?.name).toBe("سياسة الشحن والاستبدال");
    expect(idx.offers[0]).toMatchObject({ offer_id: "o1", name: "عرض الشنطة" });
    expect(idx.indexes.items.map((i) => i.name)).toEqual(["مكواة شعر", "مشط حراري"]);
    expect(idx.indexes.variants.map((v) => v.name)).toEqual(["أسود"]);
    expect(idx.indexes.item_fields.map((x) => x.field_id)).toContain("selling_price");
  });
  it("price question: price and the price-rules card are both executed from one plan", () => {
    const r = plan(ctx, { source_id: "product", field_ids: ["selling_price"] }, { source_id: "guidance", entity_id: "استفسار عن أسعار المنتجات" });
    expect(r.rejected).toEqual([]);
    expect(r.plan.data_requests.map((d) => [d.source_id, d.entity_id])).toEqual([["product", "p1"], ["guidance", "gp"]]);
  });
  it("a card or policy title with spacing/hamza differences still resolves", () => {
    expect(plan(ctx, { source_id: "guidance", entity_id: "استفسار  عن اسعار المنتجات" }).plan.data_requests[0]?.entity_id).toBe("gp");
    expect(plan(ctx, { source_id: "policy", entity_id: "سياسه الشحن والاستبدال" }).plan.data_requests[0]?.entity_id).toBe("shipping_and_return_policy");
  });
});
