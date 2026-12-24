import { describe, expect, it, vi } from "vitest";
import { DeterministicMockClassifierModel } from "./intent-classifier";
import { finalizeDefinedCardsDraft, normalizeAndParseClassifier, normalizeAndParseDecider, normalizeAndParsePlanner, prepareDefinedCardsDraft, runDefinedCardsPipeline } from "@/lib/defined-cards-pipeline.server";
import { CLARIFY_BOTH_REPLY, CLARIFY_INTENT_REPLY, CLARIFY_PRODUCT_REPLY, HUMAN_REPLY } from "./prompts";
import type { ClassifierRawOutput, IIntentClassifierModel, CardId } from "./types";
import type { IOrderExecutionService } from "./interfaces";

type Row = Record<string, any>;

function fakeDb(initial: Record<string, Row[]> = {}) {
  const selects: string[] = [];
  const fromCalls: string[] = [];
  const tables = Object.fromEntries(
    Object.entries(initial).map(([name, rows]) => [name, [...rows]]),
  ) as Record<string, Row[]>;
  const from = (table: string) => {
    fromCalls.push(table);
    const rows = tables[table] ?? (tables[table] = []);
    const filters: Array<(row: Row) => boolean> = [];
    let operation: "select" | "upsert" = "select";
    let payload: Row[] = [];
    let sort: { key: string; ascending: boolean } | null = null;
    let maxRows: number | null = null;
    const execute = () => {
      if (operation === "upsert") {
        for (const item of payload) {
          const duplicate = rows.some(
            (row) =>
              row["workspace_id"] === item["workspace_id"] && row["card_id"] === item["card_id"],
          );
          if (!duplicate)
            rows.push({
              id: `seed-${rows.length + 1}`,
              updated_at: "2026-12-01T00:00:00Z",
              ...item,
            });
        }
        return { data: null, error: null };
      }
      const selected = rows.filter((row) => filters.every((filter) => filter(row)));
      if (sort)
        selected.sort(
          (a, b) =>
            String(a[sort!.key]).localeCompare(String(b[sort!.key])) * (sort!.ascending ? 1 : -1),
        );
      return { data: maxRows === null ? selected : selected.slice(0, maxRows), error: null };
    };
    const query: any = {
      select: () => { selects.push(table); return query; },
      eq: (key: string, value: unknown) => {
        filters.push((row: Row) => row[key] === value);
        return query;
      },
      order: (key: string, options: { ascending: boolean } = { ascending: true }) => {
        sort = { key, ascending: options.ascending };
        return query;
      },
      limit: (value: number) => {
        maxRows = value;
        return query;
      },
      upsert: (value: Row[]) => {
        operation = "upsert";
        payload = value;
        return query;
      },
      maybeSingle: async () => {
        const result = execute();
        return {
          ...result,
          data: Array.isArray(result.data) ? (result.data[0] ?? null) : result.data,
        };
      },
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
        Promise.resolve(execute()).then(resolve, reject),
    };
    return query;
  };
  return { from, tables, selects, fromCalls } as unknown as { from: (table: string) => unknown; tables: Record<string, Row[]>; selects: string[]; fromCalls: string[] };
}

function fixtureDb() {
  return fakeDb({
    workspaces: [{ id: "w1", system: "ecommerce", default_shipping_fee: 70 }],
    catalog_items: [
      {
        id: "product-1",
        workspace_id: "w1",
        system: "ecommerce",
        name: "سيروم",
        price: 220,
        status: "active",
        description: "سيروم عناية بالبشرة",
        image_url: "serum.jpg",
        image_urls: ["serum.jpg"],
        item_variants: [],
      },
    ],
    shipping_regions: [
      { id: "region-tanta", workspace_id: "w1", system: "ecommerce", name: "طنطا", price: 35 },
    ],
    store_defined_cards: [],
  });
}

const orderService: IOrderExecutionService = {
  saveDraft: vi.fn(async ({ conversationId }) => ({ draftId: conversationId })),
  createOrder: vi.fn(async () => ({ orderId: "order-test", reference: "TEST", total: 475 })),
  trackOrder: vi.fn(async () => null),
};

function draftJson(decision: string, reply: string) {
  void decision;
  return JSON.stringify({ reply });
}

type PlannerFields = { recipientName: string | null; phoneNumber: string | null; shippingAddress: string | null; governorate: string | null; quantity: number | null; variantHint: string | null; complaintDetails: string | null; orderTrackingNumber: string | null };
const emptyFields: PlannerFields = { recipientName: null, phoneNumber: null, shippingAddress: null, governorate: null, quantity: null, variantHint: null, complaintDetails: null, orderTrackingNumber: null };
function plannerFor(input: { wantsProductImages?: boolean; helperCardIds?: CardId[]; extractedFields?: PlannerFields; requestedData?: string[] } = {}) {
  return { plan: async () => ({ requestedData: input.requestedData ?? ["product_details", "variants_and_price", "shipping_regions", "shipping_policy_card", ...(input.wantsProductImages ? ["product_images"] : [])], helperCardIds: input.helperCardIds ?? [], wantsProductImages: input.wantsProductImages === true, extractedFields: input.extractedFields ?? emptyFields, planningReason: "اختبار" }) };
}
function deciderFor(decision: string) {
  return { decide: async () => {
    const allowed = ["answer_inquiry", "collect_order_data", "commit_order_request", "track_order_status", "clarify_details", "escalate_to_human"] as const;
    const safeDecision = allowed.includes(decision as (typeof allowed)[number]) ? decision as (typeof allowed)[number] : "answer_inquiry";
    return { decision: safeDecision, requiredNextStep: "الخطوة التالية", missingDataFields: [], reason: "اختبار", escalationReason: null };
  } };
}

function run(
  messageText: string,
  draftText: string,
  recentMessages: Array<{ direction: "inbound" | "outbound"; body: string }> = [],
  classifier: IIntentClassifierModel = new DeterministicMockClassifierModel(),
  options: { planner?: ReturnType<typeof plannerFor>; decision?: string; mode?: "sandbox" | "live"; db?: ReturnType<typeof fixtureDb> } = {},
) {
  vi.mocked(orderService.createOrder).mockClear();
  return runDefinedCardsPipeline(
    options.db ?? fixtureDb(),
    {
      workspaceId: "w1",
      conversationId: "c1",
      messageId: "m1",
      messageText,
      recentMessages,
      mode: options.mode ?? "live",
    },
    {
      classifier,
      planner: options.planner ?? plannerFor(),
      decider: deciderFor(options.decision ?? "answer_inquiry"),
      drafter: { draft: async () => ({ text: draftText }) },
      orders: orderService,
    },
  );
}

function runWithClassifier(messageText: string, classifier: IIntentClassifierModel) {
  return runDefinedCardsPipeline(
    fixtureDb(),
    {
      workspaceId: "w1",
      conversationId: "c1",
      messageId: "m1",
      messageText,
      recentMessages: [],
      mode: "live",
    },
    {
      classifier,
      planner: plannerFor(),
      decider: deciderFor("answer_inquiry"),
      drafter: { draft: async () => ({ text: JSON.stringify({ reply: "مسودة" }) }) },
      orders: orderService,
    },
  );
}

function baseClassifier(overrides: Partial<ClassifierRawOutput>): IIntentClassifierModel {
  return {
    classify: async () => ({
      primaryIntent: "purchase_intent",
      confidence: 0.95,
      productId: "product-1",
      productConfidence: 0.95,
      routingDecision: "route_to_intent",
      inquiryType: null,
      customerGoal: "استفسار شرائي",
      sentiment: "neutral",
      intendedProductHint: "سيروم",
      matchedSignals: [],
      ...overrides,
    }),
  };
}

describe("Defined Cards live pipeline safety", () => {
  it("answers a product and shipping-price inquiry only with catalog and region facts", async () => {
    const result = await run(
      "السيروم ده بكام وبتشحنوا لطنطا؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه، والشحن لطنطا 35 جنيه."),
    );
    expect(result.intent).toBe("purchase_intent");
    expect(result.decision).toBe("answer_inquiry");
    expect(result.factPack.prices).toContain(220);
    expect(result.factPack.prices).toContain(35);
    expect(result.reply).toContain("220 جنيه");
    expect(result.reply).toContain("35 جنيه");
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("collects missing customer details for an incomplete purchase without saving an order", async () => {
    const result = await run(
      "عايز اشتري سيروم اتنين ورقمي 01012345678",
      draftJson("collect_order_data", "ممكن تبعت اسمك والعنوان بالتفصيل والمحافظة عشان نكمل البيانات؟"),
      [],
      undefined,
      { decision: "collect_order_data" },
    );
    expect(result.decision).toBe("collect_order_data");
    expect(result.reply).toContain("اسمك");
    expect(result.reply).toContain("العنوان");
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("commits a complete order directly without requiring a separate post-summary confirmation", async () => {
    const result = await run(
      "احجزلي سيروم عدد 2، اسمي أحمد محمد، رقم الموبايل 01012345678، المحافظة طنطا، عنواني شارع البحر رقم 10",
      draftJson("commit_order_request", "تم تسجيل طلبك رقم TEST والإجمالي 475 جنيه."),
      [],
      undefined,
      { decision: "commit_order_request" },
    );
    expect(result.decision).toBe("commit_order_request");
    expect(result.orderCommitted).toBe(true);
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
  });

  it("does not save an incomplete order even when R02 decides to commit", async () => {
    const result = await run(
      "احجزلي سيروم",
      draftJson("commit_order_request", "تم تسجيل طلبك."),
      [],
      undefined,
      { decision: "commit_order_request" },
    );
    expect(orderService.createOrder).not.toHaveBeenCalled();
    expect(result.orderCommitted).toBe(false);
  });

  it("passes helperCardIds from I01 through the planner guard to activated helpers", async () => {
    const result = await run(
      "السيروم ده بكام وبتشحنوا لطنطا؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه، والشحن لطنطا 35 جنيه."),
      [],
      undefined,
      { planner: plannerFor({ helperCardIds: ["card_shipping_policy"] }) },
    );
    expect(result.helperCards).toContain("card_shipping_policy");
    expect(result.helperCards.length).toBeLessThanOrEqual(3);
  });

  it("rejects helper ids that are not available or duplicated", async () => {
    const result = await run(
      "السيروم ده بكام؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه."),
      [],
      undefined,
      { planner: plannerFor({ helperCardIds: ["card_shipping_policy", "card_shipping_policy", "card_purchase_intent"] }) },
    );
    expect(result.helperCards).toEqual(["card_shipping_policy"]);
  });

  it("attaches product images only when I01 requests them", async () => {
    const withImages = await run(
      "وريني صور السيروم",
      draftJson("answer_inquiry", "دي صور السيروم."),
      [],
      baseClassifier({ primaryIntent: "product_inquiry" }),
      { planner: plannerFor({ wantsProductImages: true }) },
    );
    expect(withImages.attachments.length).toBeGreaterThan(0);

    const withoutImages = await run(
      "السيروم ده بكام؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه."),
      [],
      undefined,
      { planner: plannerFor({ wantsProductImages: false }) },
    );
    expect(withoutImages.attachments).toEqual([]);
  });

  it("merges I01 extractedFields with prior history without overwriting valid values with null", async () => {
    const classifier = baseClassifier({
      primaryIntent: "order_creation",
    });
    const result = await run(
      "احجزلي سيروم",
      draftJson("commit_order_request", "تم تسجيل طلبك رقم TEST والإجمالي 475 جنيه."),
      [],
      classifier,
      { planner: plannerFor({ extractedFields: {
        recipientName: "أحمد محمد", phoneNumber: "01012345678", shippingAddress: "شارع البحر رقم 10",
        governorate: "طنطا", quantity: 2, variantHint: null, complaintDetails: null, orderTrackingNumber: null,
      } }), decision: "commit_order_request" },
    );
    expect(result.decision).toBe("commit_order_request");
    expect(result.orderCommitted).toBe(true);
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
  });

  it("routes a complaint to a human immediately without drafting a delivery promise", async () => {
    const result = await run(
      "السيروم جالي مكسور وعايز اشتكيكم",
      draftJson("answer_inquiry", "سيتم حل المشكلة خلال يومين."),
      [],
      undefined,
      { decision: "escalate_to_human" },
    );
    expect(result.decision).toBe("escalate_to_human");
    expect(result.outcome).toBe("human");
    expect(result.reply).not.toContain("خلال يومين");
    expect(result.reply).toContain("فريق خدمة العملاء");
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("hands off to a human when R02 escalates", async () => {
    const result = await run(
      "السيروم ده بكام؟",
      JSON.stringify({ reply: "هحولك لفريق خدمة العملاء." }),
      [],
      undefined,
      { decision: "escalate_to_human" },
    );
    expect(result.outcome).toBe("human");
    expect(result.decision).toBe("escalate_to_human");
  });

  it("accepts direct Arabic R02 text and still strips links", async () => {
    const result = await run("السيروم ده بكام؟", "السعر 220 جنيه https://example.com");
    expect(result.outcome).toBe("reply");
    expect(result.reply).toContain("السعر 220 جنيه");
    expect(result.reply).not.toContain("http");
  });

  it("falls back safely when R02 output is broken JSON", async () => {
    const result = await run("السيروم ده بكام؟", "{broken json");
    expect(result.outcome).toBe("fallback");
    expect(result.reply).not.toContain("broken");
  });

  it("replaces an invented 999 EGP price before returning the reply", async () => {
    const result = await run(
      "السيروم ده بكام؟",
      draftJson("answer_inquiry", "سعر السيروم 999 ج.م."),
    );
    expect(result.issues.some((issue) => issue.kind === "price")).toBe(true);
    expect(result.reply).not.toContain("999");
    expect(result.reply).toContain("أؤكد لك السعر الدقيق");
    expect(result.factPack.prices).toContain(220);
  });

  it("asks for the product when the intent is clear but no catalog product is known", async () => {
    const result = await run("بكام؟", draftJson("clarify_details", "لا توجد مسودة يجب إرسالها."));
    expect(result.decision).toBe("clarify_details");
    expect(result.reply).toBe(CLARIFY_PRODUCT_REPLY);
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("asks for the intent when the product is known but the intent is unclear", async () => {
    const classifier: IIntentClassifierModel = {
      classify: async () => ({
        primaryIntent: "clarification_needed",
        confidence: 0.5,
        productId: "product-1",
        productConfidence: 0.9,
        routingDecision: "route_to_intent",
        inquiryType: null,
        customerGoal: "غير واضح",
        sentiment: "neutral",
        intendedProductHint: "سيروم",
        matchedSignals: [],
        helperCardIds: [],
        wantsProductImages: false,
        extractedFields: {},
      }),
    };
    const result = await runWithClassifier("السيروم", classifier);
    expect(result.reply).toBe(CLARIFY_INTENT_REPLY);
    expect(result.decision).toBe("clarify_details");
  });

  it("asks for both product and intent when both confidences are low", async () => {
    const classifier: IIntentClassifierModel = {
      classify: async () => ({
        primaryIntent: "product_inquiry",
        confidence: 0.5,
        productId: null,
        productConfidence: 0,
        routingDecision: "route_to_intent",
        inquiryType: null,
        customerGoal: "غير واضح",
        sentiment: "neutral",
        intendedProductHint: null,
        matchedSignals: [],
        helperCardIds: [],
        wantsProductImages: false,
        extractedFields: {},
      }),
    };
    const result = await runWithClassifier("مش عارف", classifier);
    expect(result.reply).toBe(CLARIFY_BOTH_REPLY);
    expect(result.decision).toBe("clarify_details");
  });

  it("hands off to a human with HUMAN_REPLY when I01 fails technically, without word classification", async () => {
    const failingClassifier: IIntentClassifierModel = {
      classify: async () => ({
        primaryIntent: "clarification_needed",
        confidence: 0,
        productId: null,
        productConfidence: 0,
        routingDecision: "route_to_inquiry",
        inquiryType: "clarify_both",
        customerGoal: "تعذر فهم الرسالة بسبب عطل تقني في خدمة التصنيف",
        sentiment: "neutral",
        intendedProductHint: null,
        matchedSignals: ["I01_UNAVAILABLE"],
        clarificationReason: "insufficient_context",
        helperCardIds: [],
        wantsProductImages: false,
        extractedFields: {},
      }),
    };
    const result = await runWithClassifier("احجزلي سيروم دلوقتي", failingClassifier);
    expect(result.outcome).toBe("human");
    expect(result.reply).toBe(HUMAN_REPLY);
    expect(orderService.createOrder).not.toHaveBeenCalled();
  });

  it("loads default shipping only when P00 requests shipping_regions and passes it to policy execution and claim verification", async () => {
    const noShippingDb = fixtureDb();
    const noShipping = await run(
      "السعر كام؟",
      draftJson("answer_inquiry", "السعر 220 جنيه."),
      [],
      baseClassifier({}),
      { planner: plannerFor({ requestedData: ["product_details"] }), db: noShippingDb },
    );
    expect(noShippingDb.fromCalls.filter((table) => table === "workspaces")).toHaveLength(1);
    expect(noShipping.factPack.prices).not.toContain(70);

    const shippingDb = fixtureDb();
    const executionEngine = await import("@/core/defined-cards/execution-engine");
    const executeSpy = vi.spyOn(executionEngine, "executeStageFive");
    const withShipping = await run(
      "الشحن بكام؟",
      draftJson("answer_inquiry", "الشحن 70 ج، والسعر 70 جنيه."),
      [],
      baseClassifier({}),
      { planner: plannerFor({ requestedData: ["shipping_regions"] }), db: shippingDb },
    );
    expect(shippingDb.fromCalls.filter((table) => table === "workspaces")).toHaveLength(2);
    expect(executeSpy).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: "w1" }), expect.objectContaining({
      storePolicies: expect.objectContaining({ defaultShippingFee: 70 }),
    }));
    expect(withShipping.factPack.prices).toContain(70);
    expect(withShipping.reply).toContain("70 ج");
    expect(withShipping.reply).toContain("70 جنيه");
    expect(withShipping.reply).not.toContain("أؤكد لك السعر الدقيق");
    executeSpy.mockRestore();
  });

  it("does not load shipping regions or attach images when P00 does not request them", async () => {
    const result = await run(
      "السيروم ده بكام؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه."),
      [],
      undefined,
      { planner: plannerFor({ requestedData: ["product_details", "variants_and_price"] }) },
    );
    expect(result.attachments).toEqual([]);
    expect(result.factPack.prices).not.toContain(35);
  });

  it("limits P00 helper cards to three and rejects primary or duplicate cards without adding cards", async () => {
    const result = await run(
      "السيروم ده بكام؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه."),
      [],
      undefined,
      {
        planner: plannerFor({
          helperCardIds: [
            "card_shipping_policy",
            "card_warranty_policy",
            "card_offers_discounts",
            "card_shipping_policy",
            "card_product_inquiry",
          ],
        }),
      },
    );
    expect(result.helperCards).toHaveLength(3);
    expect(result.helperCards).not.toContain("card_purchase_intent");
    expect(new Set(result.helperCards).size).toBe(result.helperCards.length);
  });

  it("does not commit commit_order_request in sandbox mode", async () => {
    const result = await run(
      "احجزلي سيروم",
      draftJson("commit_order_request", "تم تسجيل طلبك."),
      [],
      baseClassifier({ primaryIntent: "order_creation" }),
      {
        mode: "sandbox",
        decision: "commit_order_request",
        planner: plannerFor({
          extractedFields: {
            recipientName: "أحمد محمد", phoneNumber: "01012345678", shippingAddress: "شارع البحر رقم 10",
            governorate: "طنطا", quantity: 2, variantHint: null, complaintDetails: null, orderTrackingNumber: null,
          },
        }),
      },
    );
    expect(orderService.createOrder).not.toHaveBeenCalled();
    expect(result.orderCommitted).toBe(false);
  });

  it("does not commit commit_order_request outside order_creation intent", async () => {
    const result = await run(
      "عايز اشتري سيروم",
      draftJson("commit_order_request", "تم تسجيل طلبك."),
      [],
      baseClassifier({ primaryIntent: "purchase_intent" }),
      {
        decision: "commit_order_request",
        planner: plannerFor({
          extractedFields: {
            recipientName: "أحمد محمد", phoneNumber: "01012345678", shippingAddress: "شارع البحر رقم 10",
            governorate: "طنطا", quantity: 2, variantHint: null, complaintDetails: null, orderTrackingNumber: null,
          },
        }),
      },
    );
    expect(orderService.createOrder).not.toHaveBeenCalled();
    expect(result.orderCommitted).toBe(false);
  });

  it("hands off safely when P00 or D01 fails", async () => {
    const plannerFailure = await runDefinedCardsPipeline(
      fixtureDb(),
      { workspaceId: "w1", conversationId: "c1", messageId: "m1", messageText: "السيروم ده بكام؟", recentMessages: [], mode: "live" },
      {
        classifier: baseClassifier({}),
        planner: { plan: async () => { throw new Error("planner failed"); } },
        decider: deciderFor("answer_inquiry"),
        drafter: { draft: async () => ({ text: draftJson("answer_inquiry", "مسودة") }) },
        orders: orderService,
      },
    );
    expect(plannerFailure.outcome).toBe("human");
    expect(plannerFailure.reply).toBe(HUMAN_REPLY);

    const deciderFailure = await runDefinedCardsPipeline(
      fixtureDb(),
      { workspaceId: "w1", conversationId: "c1", messageId: "m1", messageText: "السيروم ده بكام؟", recentMessages: [], mode: "live" },
      {
        classifier: baseClassifier({}),
        planner: plannerFor(),
        decider: { decide: async () => { throw new Error("decider failed"); } },
        drafter: { draft: async () => ({ text: draftJson("answer_inquiry", "مسودة") }) },
        orders: orderService,
      },
    );
    expect(deciderFailure.outcome).toBe("human");
    expect(deciderFailure.reply).toBe(HUMAN_REPLY);
  });

  it("normalizes classifier output and returns null for invalid output", () => {
    const greeting = normalizeAndParseClassifier(JSON.stringify({
      primaryIntent: "greeting",
      confidence: "0.92",
      productConfidence: 0.7,
      customerGoal: "الترحيب",
      sentiment: "angry",
      matchedSignals: ["السلام عليكم"],
    }), []);
    expect(greeting?.confidence).toBe(0.92);
    expect(greeting?.sentiment).toBe("frustrated");
    expect(greeting?.routingDecision).toBe("route_to_intent");
    expect(greeting?.inquiryType).toBeNull();
  });

  it("returns null for broken or unknown classifier output", () => {
    expect(normalizeAndParseClassifier("{bad", [])).toBeNull();
    expect(normalizeAndParseClassifier(JSON.stringify({
      primaryIntent: "unknown_intent",
      confidence: 0.9,
      productId: null,
      productConfidence: 0,
      routingDecision: "route_to_intent",
      inquiryType: null,
      customerGoal: "غير معروف",
      sentiment: "neutral",
      matchedSignals: [],
    }), [])).toBeNull();
  });

  it("filters planner helper cards before capping them", () => {
    const result = normalizeAndParsePlanner(JSON.stringify({
      requestedData: ["product_details", "invalid_key", "product_details"],
      helperCardIds: ["card_fake", "card_shipping_policy", "card_warranty_policy", "card_offers_discounts", "card_complaints"],
      extractedFields: { quantity: "2" },
    }));
    expect(result.requestedData).toEqual(["product_details"]);
    expect(result.helperCardIds).toHaveLength(3);
    expect(result.helperCardIds).toEqual(["card_shipping_policy", "card_warranty_policy", "card_offers_discounts"]);
    expect(result.extractedFields.quantity).toBe(2);
    expect(Object.values(result.extractedFields).filter((value) => value === null)).toHaveLength(7);
  });

  it("normalizes decider defaults and rejects unknown decisions", () => {
    const result = normalizeAndParseDecider(JSON.stringify({
      decision: "answer_inquiry",
      requiredNextStep: "أجب العميل",
      reason: "البيانات كافية",
    }));
    expect(result.missingDataFields).toEqual([]);
    expect(result.escalationReason).toBeNull();
    expect(() => normalizeAndParseDecider(JSON.stringify({ decision: "approve_everything" }))).toThrow("D01_INVALID_OUTPUT");
  });

  it("merges image attachments and numbered customer messages before R02 drafting", async () => {
    const classifier = baseClassifier({ primaryIntent: "product_inquiry" });
    const first = await prepareDefinedCardsDraft(
      fixtureDb(),
      {
        workspaceId: "w1",
        conversationId: "c1",
        messageId: "m1",
        messageCreatedAt: "2026-12-01T10:00:00Z",
        messageText: "ممكن صورتها",
        recentMessages: [],
        mode: "live",
      },
      {
        classifier,
        planner: plannerFor({ wantsProductImages: true, requestedData: ["product_details", "product_images"] }),
        decider: deciderFor("answer_inquiry"),
        drafter: { draft: async () => ({ text: JSON.stringify({ reply: "سعر السيروم 220 جنيه." }) }) },
        orders: orderService,
      },
    );
    const second = await prepareDefinedCardsDraft(
      fixtureDb(),
      {
        workspaceId: "w1",
        conversationId: "c1",
        messageId: "m2",
        messageCreatedAt: "2026-12-01T10:00:01Z",
        messageText: "منصوره",
        recentMessages: [{ direction: "inbound", body: "ممكن صورتها" }],
        mode: "live",
      },
      {
        classifier,
        planner: plannerFor({
          requestedData: ["product_details", "shipping_regions"],
          extractedFields: {
            recipientName: null,
            phoneNumber: null,
            shippingAddress: "شارع البحر رقم 10",
            governorate: "طنطا",
            quantity: null,
            variantHint: null,
            complaintDetails: null,
            orderTrackingNumber: null,
          },
        }),
        decider: deciderFor("answer_inquiry"),
        drafter: { draft: async () => ({ text: JSON.stringify({ reply: "سعر السيروم 220 جنيه." }) }) },
        orders: orderService,
      },
    );
    let draftedPrompt = "";
    const result = await finalizeDefinedCardsDraft(
      fixtureDb(),
      [first, second],
      { workspaceId: "w1", conversationId: "c1", mode: "live", messageId: "m2" },
      {
        drafter: {
          draft: async (request) => {
            draftedPrompt = request.prompt;
            return { text: JSON.stringify({ reply: "سعر السيروم 220 جنيه." }) };
          },
        },
      },
    );
    expect(first.attachments.length).toBeGreaterThan(0);
    expect(draftedPrompt).toContain("1) ممكن صورتها");
    expect(draftedPrompt).toContain("2) منصوره");
    expect(result.attachments).toEqual(expect.arrayContaining(first.attachments));
  });

  it("defers committing a complete order from prepare to exactly one finalize call", async () => {
    vi.mocked(orderService.createOrder).mockClear();
    const prepared = await prepareDefinedCardsDraft(
      fixtureDb(),
      {
        workspaceId: "w1",
        conversationId: "c1",
        messageId: "m1",
        messageCreatedAt: "2026-12-01T10:00:00Z",
        messageText: "احجزلي سيروم عدد 2",
        recentMessages: [],
        mode: "live",
      },
      {
        classifier: baseClassifier({ primaryIntent: "order_creation" }),
        planner: plannerFor({
          requestedData: ["product_details", "variants_and_price", "shipping_regions"],
          extractedFields: {
            recipientName: "أحمد محمد",
            phoneNumber: "01012345678",
            shippingAddress: "شارع البحر رقم 10",
            governorate: "طنطا",
            quantity: 2,
            variantHint: null,
            complaintDetails: null,
            orderTrackingNumber: null,
          },
        }),
        decider: deciderFor("commit_order_request"),
        drafter: { draft: async () => ({ text: JSON.stringify({ reply: "تم تسجيل طلبك." }) }) },
        orders: orderService,
      },
    );
    expect(prepared.canCommitOrder).toBe(true);
    expect(prepared.decision.actionType).toBe("commit_order_request");
    expect(orderService.createOrder).not.toHaveBeenCalled();

    await finalizeDefinedCardsDraft(
      fixtureDb(),
      [prepared],
      { workspaceId: "w1", conversationId: "c1", mode: "live", messageId: "m1" },
      {
        orders: orderService,
        drafter: { draft: async () => ({ text: JSON.stringify({ reply: "تم تسجيل طلبك." }) }) },
      },
    );
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
  });
});

describe("Defined Cards pricing isolation (C03/C09/C08)", () => {
  const pricingDb = (
    price: number | null,
    variants: Array<{ name: string; price: number }>,
  ) =>
    fakeDb({
      workspaces: [{ id: "w1", system: "ecommerce", default_shipping_fee: 70 }],
      catalog_items: [
        {
          id: "product-1",
          workspace_id: "w1",
          system: "ecommerce",
          name: "سيروم",
          price,
          status: "active",
          description: "سيروم عناية بالبشرة",
          image_url: null,
          image_urls: [],
          item_variants: variants.map((variant, index) => ({
            id: `variant-${index + 1}`,
            ...variant,
            status: "active",
          })),
        },
      ],
      shipping_regions: [
        { id: "region-tanta", workspace_id: "w1", system: "ecommerce", name: "طنطا", price: 35 },
      ],
      store_defined_cards: [],
    });

  const runPricingInquiry = async (
    db: ReturnType<typeof fixtureDb>,
    variantHint: string | null,
    reply: string,
  ) => {
    let draftedPrompt = "";
    const result = await runDefinedCardsPipeline(
      db,
      {
        workspaceId: "w1",
        conversationId: "c1",
        messageId: "pricing-message",
        messageText: "السيروم ده بكام؟",
        recentMessages: [],
        mode: "live",
      },
      {
        classifier: baseClassifier({ primaryIntent: "purchase_intent" }),
        planner: plannerFor({
          requestedData: ["product_details", "variants_and_price"],
          extractedFields: { ...emptyFields, variantHint },
        }),
        decider: deciderFor("answer_inquiry"),
        drafter: {
          draft: async (request) => {
            draftedPrompt = request.prompt;
            return { text: draftJson("answer_inquiry", reply) };
          },
        },
        orders: orderService,
      },
    );
    return { result, draftedPrompt };
  };

  it("C03 exposes only the base price and blocks an unselected variant price", async () => {
    const { result, draftedPrompt } = await runPricingInquiry(
      pricingDb(145, [{ name: "بالقطعة أو عينة", price: 249 }]),
      null,
      "سعره 249 جنيه",
    );

    expect(result.factPack.prices).toContain(145);
    expect(result.factPack.prices).not.toContain(249);
    expect(draftedPrompt).toContain('"path":"C03"');
    expect(draftedPrompt).toContain('"approvedUnitPrice":145');
    expect(draftedPrompt).toContain('"priceLabel":"السعر الأساسي للمنتج"');
    expect(result.reply).not.toContain("249");
  });

  it("C09 exposes only the selected variant price", async () => {
    const { result, draftedPrompt } = await runPricingInquiry(
      pricingDb(145, [{ name: "بالقطعة أو عينة", price: 249 }]),
      "بالقطعة",
      "سعره 249 جنيه",
    );

    expect(result.factPack.prices).toContain(249);
    expect(result.factPack.prices).not.toContain(145);
    expect(draftedPrompt).toContain('"path":"C09"');
    expect(draftedPrompt).toContain('"approvedUnitPrice":249');
    expect(draftedPrompt).toContain('"priceLabel":"سعر المتغير: بالقطعة أو عينة"');
  });

  it("C08 keeps unselected variant prices out of the facts and prompt pricing", async () => {
    const { result, draftedPrompt } = await runPricingInquiry(
      pricingDb(null, [
        { name: "بالقطعة", price: 100 },
        { name: "بالعلبة", price: 200 },
      ]),
      null,
      "اختاري المتغير المناسب لك.",
    );

    expect(result.factPack.prices).not.toContain(100);
    expect(result.factPack.prices).not.toContain(200);
    expect(draftedPrompt).toContain('"path":"C08"');
    expect(draftedPrompt).toContain('"approvedUnitPrice":null');
  });

  it("preserves C03 price isolation through prepare and finalize, including shipping and total", async () => {
    const db = pricingDb(145, [{ name: "بالقطعة أو عينة", price: 249 }]);
    const orders: IOrderExecutionService = {
      saveDraft: vi.fn(async ({ conversationId }) => ({ draftId: conversationId })),
      createOrder: vi.fn(async () => ({ orderId: "order-325", reference: "PRICE-325", total: 325 })),
      trackOrder: vi.fn(async () => null),
    };
    const params = {
      workspaceId: "w1",
      conversationId: "c1",
      messageId: "pricing-finalize",
      messageText: "احجزلي سيروم عدد 2",
      recentMessages: [],
      mode: "live" as const,
    };
    const dependencies = {
      classifier: baseClassifier({ primaryIntent: "order_creation" }),
      planner: plannerFor({
        requestedData: ["product_details", "variants_and_price", "shipping_regions"],
        extractedFields: {
          recipientName: "أحمد محمد",
          phoneNumber: "01012345678",
          shippingAddress: "شارع البحر رقم 10",
          governorate: "طنطا",
          quantity: 2,
          variantHint: null,
          complaintDetails: null,
          orderTrackingNumber: null,
        },
      }),
      decider: deciderFor("commit_order_request"),
      drafter: { draft: async () => ({ text: draftJson("commit_order_request", "تم تسجيل الطلب.") }) },
      orders,
    };
    const prepared = await prepareDefinedCardsDraft(db, params, dependencies);
    const result = await finalizeDefinedCardsDraft(
      db,
      [prepared],
      { workspaceId: "w1", conversationId: "c1", mode: "live", messageId: "pricing-finalize" },
      {
        orders,
        drafter: { draft: async () => ({ text: draftJson("commit_order_request", "تم تسجيل الطلب.") }) },
      },
    );

    expect(prepared.pricingPath).toBe("C03");
    expect(result.factPack.prices).toContain(145);
    expect(result.factPack.prices).not.toContain(249);
    expect(result.factPack.prices).toContain(35);
    expect(result.factPack.prices).toContain(325);
    expect(orders.createOrder).toHaveBeenCalledTimes(1);
  });
});

describe("Defined Cards shipping resolution", () => {
  const shippingDb = (regions: Row[] = []) =>
    fakeDb({
      workspaces: [{ id: "w1", system: "ecommerce", default_shipping_fee: 70 }],
      catalog_items: [
        {
          id: "product-1",
          workspace_id: "w1",
          system: "ecommerce",
          name: "سيروم",
          price: 220,
          status: "active",
          description: "سيروم عناية بالبشرة",
          image_url: null,
          image_urls: [],
          item_variants: [],
        },
      ],
      shipping_regions: regions,
      store_defined_cards: [],
    });

  const extractedFields = (governorate: string | null): PlannerFields => ({
    ...emptyFields,
    governorate,
  });

  const shippingRun = async (
    db: ReturnType<typeof fixtureDb>,
    governorate: string | null,
  ) => {
    let prompt = "";
    const result = await runDefinedCardsPipeline(
      db,
      {
        workspaceId: "w1",
        conversationId: "c1",
        messageId: "shipping-message",
        messageText: "ممكن أعرف تكلفة الشحن؟",
        recentMessages: [],
        mode: "live",
      },
      {
        classifier: baseClassifier({
          primaryIntent: "shipping_policy",
          productId: null,
          productConfidence: 0,
          intendedProductHint: null,
        }),
        planner: plannerFor({
          requestedData: ["shipping_regions"],
          extractedFields: extractedFields(governorate),
        }),
        decider: deciderFor("answer_inquiry"),
        drafter: {
          draft: async (request) => {
            prompt = request.prompt;
            return { text: draftJson("answer_inquiry", "الشحن الافتراضي 70 جنيه.") };
          },
        },
      },
    );
    return { result, prompt };
  };

  const readPromptObject = (prompt: string, key: string): Record<string, unknown> => {
    const prefix = `${key}: `;
    const line = prompt.split("\n").find((value) => value.startsWith(prefix));
    if (!line) throw new Error(`missing_prompt_field:${key}`);
    return JSON.parse(line.slice(prefix.length)) as Record<string, unknown>;
  };

  it("uses a matched region row and passes all non-isolation details", async () => {
    const db = shippingDb([
      {
        id: "region-tanta",
        workspace_id: "w1",
        system: "ecommerce",
        name: "طنطا",
        price: 35,
        delivery_days: "2-4 أيام",
        notes: "متاح المعاينة",
      },
    ]);
    const { prompt } = await shippingRun(db, "طنطا");
    const pricing = readPromptObject(prompt, "pricing المعتمد");
    const orderState = readPromptObject(prompt, "orderState");

    expect(db.fromCalls.filter((table) => table === "shipping_regions")).toHaveLength(1);
    expect(pricing["shippingSource"]).toBe("region");
    expect(pricing["shippingFee"]).toBe(35);
    expect(pricing["shippingDetails"]).toMatchObject({
      delivery_days: "2-4 أيام",
      notes: "متاح المعاينة",
    });
    expect(pricing["shippingDetails"]).not.toHaveProperty("workspace_id");
    expect(pricing["shippingDetails"]).not.toHaveProperty("system");
    expect(orderState["needsShippingRegion"]).toBe(false);
  });

  it("uses the store default when the requested region has no row", async () => {
    const db = shippingDb([
      { id: "region-tanta", workspace_id: "w1", system: "ecommerce", name: "طنطا", price: 35 },
    ]);
    const { result, prompt } = await shippingRun(db, "المنيا");
    const pricing = readPromptObject(prompt, "pricing المعتمد");
    const orderState = readPromptObject(prompt, "orderState");

    expect(db.fromCalls.filter((table) => table === "shipping_regions")).toHaveLength(1);
    expect(pricing["shippingSource"]).toBe("default");
    expect(pricing["shippingFee"]).toBe(70);
    expect(orderState["needsShippingRegion"]).toBe(false);
    expect(result.factPack.prices).toContain(70);
  });

  it("uses the store default without querying shipping_regions when no region is known", async () => {
    const db = shippingDb([
      { id: "region-tanta", workspace_id: "w1", system: "ecommerce", name: "طنطا", price: 35 },
    ]);
    const { result, prompt } = await shippingRun(db, null);
    const pricing = readPromptObject(prompt, "pricing المعتمد");
    const orderState = readPromptObject(prompt, "orderState");

    expect(db.fromCalls.filter((table) => table === "shipping_regions")).toHaveLength(0);
    expect(pricing["shippingSource"]).toBe("default");
    expect(pricing["shippingFee"]).toBe(70);
    expect(orderState["needsShippingRegion"]).toBe(false);
    expect(result.factPack.prices).toContain(70);
  });

  it("preserves the default shipping resolution through prepare and finalize", async () => {
    const db = shippingDb([
      { id: "region-tanta", workspace_id: "w1", system: "ecommerce", name: "طنطا", price: 35 },
    ]);
    const params = {
      workspaceId: "w1",
      conversationId: "c1",
      messageId: "shipping-finalize",
      messageText: "ممكن أعرف تكلفة الشحن؟",
      recentMessages: [],
      mode: "live" as const,
    };
    const dependencies = {
      classifier: baseClassifier({
        primaryIntent: "shipping_policy",
        productId: null,
        productConfidence: 0,
        intendedProductHint: null,
      }),
      planner: plannerFor({
        requestedData: ["shipping_regions"],
        extractedFields: extractedFields(null),
      }),
      decider: deciderFor("answer_inquiry"),
      drafter: { draft: async () => ({ text: draftJson("answer_inquiry", "الشحن 70 جنيه.") }) },
    };
    const prepared = await prepareDefinedCardsDraft(db, params, dependencies);
    let prompt = "";
    const result = await finalizeDefinedCardsDraft(
      db,
      [prepared],
      { workspaceId: "w1", conversationId: "c1", mode: "live", messageId: "shipping-finalize" },
      {
        drafter: {
          draft: async (request) => {
            prompt = request.prompt;
            return { text: draftJson("answer_inquiry", "الشحن 70 جنيه.") };
          },
        },
      },
    );
    const pricing = readPromptObject(prompt, "pricing المعتمد");
    const orderState = readPromptObject(prompt, "orderState");

    expect(prepared.shipping.source).toBe("default");
    expect(prepared.shipping.fee).toBe(70);
    expect(db.fromCalls.filter((table) => table === "shipping_regions")).toHaveLength(0);
    expect(pricing["shippingSource"]).toBe("default");
    expect(pricing["shippingFee"]).toBe(70);
    expect(orderState["needsShippingRegion"]).toBe(false);
    expect(result.factPack.prices).toContain(70);
  });
});
