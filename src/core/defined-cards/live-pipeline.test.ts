import { describe, expect, it, vi } from "vitest";
import { DeterministicMockClassifierModel } from "./intent-classifier";
import { runDefinedCardsPipeline } from "@/lib/defined-cards-pipeline.server";
import { CLARIFY_BOTH_REPLY, CLARIFY_INTENT_REPLY, CLARIFY_PRODUCT_REPLY, HUMAN_REPLY } from "./prompts";
import type { ClassifierRawOutput, IIntentClassifierModel } from "./types";
import type { IOrderExecutionService } from "./interfaces";

type Row = Record<string, any>;

function fakeDb(initial: Record<string, Row[]> = {}) {
  const tables = Object.fromEntries(
    Object.entries(initial).map(([name, rows]) => [name, [...rows]]),
  ) as Record<string, Row[]>;
  const from = (table: string) => {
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
      select: () => query,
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
  return { from, tables } as any;
}

function fixtureDb() {
  return fakeDb({
    workspaces: [{ id: "w1", system: "ecommerce" }],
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
    store_policies: [],
    store_defined_cards: [],
  });
}

const orderService: IOrderExecutionService = {
  saveDraft: vi.fn(async ({ conversationId }) => ({ draftId: conversationId })),
  createOrder: vi.fn(async () => ({ orderId: "order-test", reference: "TEST", total: 475 })),
  trackOrder: vi.fn(async () => null),
};

function draftJson(decision: string, reply: string) {
  return JSON.stringify({ decision, reply, escalationReason: null });
}

function run(
  messageText: string,
  draftText: string,
  recentMessages: Array<{ direction: "inbound" | "outbound"; body: string }> = [],
  classifier: IIntentClassifierModel = new DeterministicMockClassifierModel(),
) {
  vi.mocked(orderService.createOrder).mockClear();
  return runDefinedCardsPipeline(
    fixtureDb(),
    {
      workspaceId: "w1",
      conversationId: "c1",
      messageId: "m1",
      messageText,
      recentMessages,
      mode: "live",
    },
    {
      classifier,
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
      drafter: { draft: async () => ({ text: draftJson("answer_inquiry", "مسودة") }) },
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
      helperCardIds: [],
      wantsProductImages: false,
      extractedFields: {},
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
    );
    expect(result.decision).toBe("commit_order_request");
    expect(result.orderCommitted).toBe(true);
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
  });

  it("does not save an incomplete order even when R02 decides to commit", async () => {
    const result = await run(
      "احجزلي سيروم",
      draftJson("commit_order_request", "تم تسجيل طلبك."),
    );
    expect(orderService.createOrder).not.toHaveBeenCalled();
    expect(result.orderCommitted).toBe(false);
  });

  it("passes helperCardIds from I01 through the planner guard to activated helpers", async () => {
    const classifier = baseClassifier({ helperCardIds: ["card_shipping_policy"] });
    const result = await run(
      "السيروم ده بكام وبتشحنوا لطنطا؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه، والشحن لطنطا 35 جنيه."),
      [],
      classifier,
    );
    expect(result.helperCards).toContain("card_shipping_policy");
    expect(result.helperCards.length).toBeLessThanOrEqual(3);
  });

  it("rejects helper ids that are not available or duplicated", async () => {
    const classifier = baseClassifier({
      helperCardIds: ["card_shipping_policy", "card_shipping_policy", "card_purchase_intent"],
    });
    const result = await run(
      "السيروم ده بكام؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه."),
      [],
      classifier,
    );
    expect(result.helperCards).toEqual(["card_shipping_policy"]);
  });

  it("attaches product images only when I01 requests them", async () => {
    const withImages = await run(
      "وريني صور السيروم",
      draftJson("answer_inquiry", "دي صور السيروم."),
      [],
      baseClassifier({ wantsProductImages: true }),
    );
    expect(withImages.attachments.length).toBeGreaterThan(0);

    const withoutImages = await run(
      "السيروم ده بكام؟",
      draftJson("answer_inquiry", "سعر السيروم 220 جنيه."),
      [],
      baseClassifier({ wantsProductImages: false }),
    );
    expect(withoutImages.attachments).toEqual([]);
  });

  it("merges I01 extractedFields with prior history without overwriting valid values with null", async () => {
    const classifier = baseClassifier({
      primaryIntent: "order_creation",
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
    });
    const result = await run(
      "احجزلي سيروم",
      draftJson("commit_order_request", "تم تسجيل طلبك رقم TEST والإجمالي 475 جنيه."),
      [],
      classifier,
    );
    expect(result.decision).toBe("commit_order_request");
    expect(result.orderCommitted).toBe(true);
    expect(orderService.createOrder).toHaveBeenCalledTimes(1);
  });

  it("routes a complaint to a human immediately without drafting a delivery promise", async () => {
    const result = await run(
      "السيروم جالي مكسور وعايز اشتكيكم",
      draftJson("answer_inquiry", "سيتم حل المشكلة خلال يومين."),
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
      JSON.stringify({
        decision: "escalate_to_human",
        reply: "هحولك لفريق خدمة العملاء.",
        escalationReason: "يحتاج مراجعة بشرية",
      }),
    );
    expect(result.outcome).toBe("human");
    expect(result.decision).toBe("escalate_to_human");
  });

  it("falls back safely when R02 output is not valid structured JSON", async () => {
    const result = await run("السيروم ده بكام؟", "نص حر بلا JSON");
    expect(result.outcome).toBe("fallback");
    expect(result.reply).not.toContain("نص حر");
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
        primaryIntent: "general_topics",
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
});
