import { describe, expect, it, vi } from "vitest";
import { executeStageFive, resolveShippingCost, resolveCatalogPricing } from "./execution-engine";
import { createMockAdapters } from "./adapters";
import type { ActionDecision, ExecutionEngineInput, UniversalExtractedEntities } from "./types";

function createMockEntities(overrides?: Partial<UniversalExtractedEntities>): UniversalExtractedEntities {
  return {
    contact: { recipientName: "أحمد محمود", phoneNumber: "01012345678", normalizedPhone: "01012345678" },
    shipping: { governorate: "القاهرة", city: "مدينة نصر", streetAddress: "شارع عباس العقاد 15" },
    order: { productNameHint: "حذاء كاجوال جلد", quantity: 2, extractedPriceHint: 350 },
    signals: {},
    supersededHistory: [],
    confidenceScore: 0.95,
    ...overrides,
  };
}

function createDecision(
  actionType: ActionDecision["actionType"],
  isOrderDataComplete = false,
  isExplicitConfirmationReceived = false,
  entities = createMockEntities(),
): ActionDecision {
  return {
    actionType,
    requiredNextStep: "اختبار",
    missingDataFields: isOrderDataComplete ? [] : ["address"],
    isOrderDataComplete,
    isExplicitConfirmationReceived,
    entitiesSnapshot: entities,
    decisionReason: "اختبار محرك التنفيذ",
  };
}

describe("Execution Engine & FactPack Generator (Phase 6 / Stage 5)", () => {
  const mockCatalog = [
    {
      productId: "prod_1",
      productName: "حذاء كاجوال جلد",
      basePrice: 350,
      variants: [
        { id: "var_black", name: "أسود مقاس 42", price: 350 },
        { id: "var_brown", name: "بني مقاس 43", price: 370 },
      ],
    },
  ];

  it("resolves governorate shipping fee correctly", () => {
    const policies = {
      storePhones: ["01000000000"],
      defaultDeliveryPromise: "من 2 إلى 4 أيام",
      shippingFeeByGovernorate: { القاهرة: 40, الإسكندرية: 50 },
      defaultShippingFee: 60,
      returnWindowDays: 14,
      trustedStatements: [],
    };
    expect(resolveShippingCost("محافظة القاهرة", policies)).toBe(40);
    expect(resolveShippingCost("الإسكندرية", policies)).toBe(50);
    expect(resolveShippingCost("أسوان", policies)).toBe(60);
    expect(resolveShippingCost(undefined, policies)).toBe(60);
  });

  it("resolves catalog product pricing and variants", () => {
    const res = resolveCatalogPricing("حذاء كاجوال", mockCatalog);
    expect(res.matchedProduct?.productId).toBe("prod_1");
    expect(res.basePrice).toBe(350);
    expect(res.variantPrices).toEqual([350, 370]);
  });

  it("strictly skips order creation if confirmation is missing even if data is complete", async () => {
    const adapters = createMockAdapters();
    const createOrderSpy = vi.spyOn(adapters.orders, "createOrder");

    const decision = createDecision("commit_order_request", true, false); // لم يتم التأكيد الصريح
    const input: ExecutionEngineInput = {
      decision,
      workspaceId: "ws_1",
      conversationId: "conv_1",
    };

    const output = await executeStageFive(input, { orders: adapters.orders });

    expect(output.executionStatus).toBe("skipped");
    expect(output.orderResult).toBeNull();
    expect(createOrderSpy).not.toHaveBeenCalled();
  });

  it("strictly skips order creation if data is incomplete even if confirmation is true", async () => {
    const adapters = createMockAdapters();
    const createOrderSpy = vi.spyOn(adapters.orders, "createOrder");

    const decision = createDecision("commit_order_request", false, true); // بيانات ناقصة
    const input: ExecutionEngineInput = {
      decision,
      workspaceId: "ws_1",
      conversationId: "conv_1",
    };

    const output = await executeStageFive(input, { orders: adapters.orders });

    expect(output.executionStatus).toBe("skipped");
    expect(output.orderResult).toBeNull();
    expect(createOrderSpy).not.toHaveBeenCalled();
  });

  it("creates order and populates FactPack with reference and prices when all guards pass", async () => {
    const adapters = createMockAdapters();
    const decision = createDecision("commit_order_request", true, true);
    const input: ExecutionEngineInput = {
      decision,
      workspaceId: "ws_1",
      conversationId: "conv_1",
    };

    const output = await executeStageFive(input, {
      orders: adapters.orders,
      catalogProducts: mockCatalog,
    });

    expect(output.executionStatus).toBe("success");
    expect(output.orderResult).not.toBeNull();
    expect(output.orderResult?.reference).toContain("REF-");
    expect(output.factPack.prices).toContain(output.orderResult?.total);
    expect(output.factPack.phones).toContain("01012345678");
  });

  it("executes order tracking when tracking number is present", async () => {
    const adapters = createMockAdapters();
    const entities = createMockEntities({
      signals: { orderTrackingNumber: "REF-998877" },
    });
    const decision = createDecision("track_order_status", false, false, entities);
    const input: ExecutionEngineInput = {
      decision,
      workspaceId: "ws_1",
      conversationId: "conv_1",
    };

    const output = await executeStageFive(input, { orders: adapters.orders });

    expect(output.executionStatus).toBe("success");
    expect(output.trackingResult).not.toBeNull();
    expect(output.trackingResult?.["reference"]).toBe("REF-998877");
    expect(output.factPack.deliveryPromise).toBeTruthy();
  });

  it("summarizes order without DB mutation for summarize_order_for_confirmation", async () => {
    const adapters = createMockAdapters();
    const createOrderSpy = vi.spyOn(adapters.orders, "createOrder");
    const decision = createDecision("summarize_order_for_confirmation", true, false);
    const input: ExecutionEngineInput = {
      decision,
      workspaceId: "ws_1",
      conversationId: "conv_1",
    };

    const output = await executeStageFive(input, {
      orders: adapters.orders,
      catalogProducts: mockCatalog,
    });

    expect(output.executionStatus).toBe("success");
    expect(output.orderResult).toBeNull();
    expect(createOrderSpy).not.toHaveBeenCalled();
    // يجب أن يحتوي FactPack على سعر الوحدة وسعر الشحن والإجمالي المحسوب
    expect(output.factPack.prices).toContain(350);
    expect(output.factPack.prices).toContain(40); // شحن القاهرة
    expect(output.factPack.prices).toContain(350 * 2 + 40); // 740
  });

  it("produces clean FactPack for general inquiries with zero hallucination", async () => {
    const decision = createDecision("answer_inquiry", false, false);
    const input: ExecutionEngineInput = {
      decision,
      workspaceId: "ws_1",
      conversationId: "conv_1",
      intendedProductHint: "حذاء كاجوال جلد",
    };

    const output = await executeStageFive(input, { catalogProducts: mockCatalog });

    expect(output.executionStatus).toBe("success");
    expect(output.orderResult).toBeNull();
    expect(output.factPack.prices).toContain(350);
    expect(output.factPack.prices).toContain(370);
    expect(output.factPack.numbers).toContain(14); // سياسة الاسترجاع 14 يوم
    expect(output.factPack.deliveryPromise).toBe("من 2 إلى 4 أيام عمل");
  });

  it("does not fabricate an order when no order service is available", async () => {
    const decision = createDecision("commit_order_request", true, true);
    const output = await executeStageFive({ decision, workspaceId: "ws_1", conversationId: "conv_1" });
    expect(output.executionStatus).toBe("skipped");
    expect(output.orderResult).toBeNull();
  });

  it("does not trust a customer-provided price hint without a catalog match", async () => {
    const decision = createDecision("answer_inquiry", false, false);
    const output = await executeStageFive({ decision, workspaceId: "ws_1", conversationId: "conv_1" });
    expect(output.factPack.prices).not.toContain(350);
  });

  it.each(["collect_order_data", "clarify_details", "escalate_to_human"] as const)(
    "does not persist an order for the %s decision",
    async (actionType) => {
      const adapters = createMockAdapters();
      const createOrderSpy = vi.spyOn(adapters.orders, "createOrder");
      const output = await executeStageFive(
        { decision: createDecision(actionType), workspaceId: "ws_1", conversationId: "conv_1" },
        { orders: adapters.orders },
      );
      expect(output.orderResult).toBeNull();
      expect(createOrderSpy).not.toHaveBeenCalled();
    },
  );
});
