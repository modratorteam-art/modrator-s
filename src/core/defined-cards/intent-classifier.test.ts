import { describe, expect, it } from "vitest";
import { classifyCustomerIntent, DeterministicMockClassifierModel, evaluateRoutingGate } from "./intent-classifier";
import { extractConversationalAnchor, normalizeEgyptianArabic, resolveIntendedProductHint } from "./intent-context";
import type { CardId } from "./types";

describe("intent context & dialect normalization", () => {
  it("normalizes Egyptian dialect variations, prolonged characters and hamzas", () => {
    expect(normalizeEgyptianArabic("عااااايز أطلب المنتج ده لو سمحت")).toBe("عايز اطلب المنتج ده لو سمحت");
    expect(normalizeEgyptianArabic("إسترجاع البضاعة")).toBe("استرجاع البضاعه");
  });
  it("extracts send_images anchor from assistant question", () => {
    expect(extractConversationalAnchor([{ role: "user", text: "المنتج ده شكله إيه؟" }, { role: "assistant", text: "أهلاً بحضرتك، تحب أبعت لحضرتك صور المنتج التانية تشوفها؟" }]).questionType).toBe("send_images");
  });
  it("extracts confirm_order anchor from assistant question", () => {
    expect(extractConversationalAnchor([{ role: "user", text: "سعره مناسب" }, { role: "assistant", text: "تمام يا فندم، تحب نسجل الطلب ونأكده لحضرتك دلوقتي؟" }]).questionType).toBe("confirm_order");
  });
  it("resolves ordinal product references", () => {
    const ref = resolveIntendedProductHint({ text: "عايز العرض الأول لو سمحت", recentMessages: [] });
    expect(ref.resolution).toBe("resolved");
    expect(ref.rawMention).toBe("المنتج الأول");
  });
  it("resolves a deictic reference from assistant context", () => {
    const ref = resolveIntendedProductHint({ text: "عايز تفاصيل ده", recentMessages: [{ role: "assistant", text: "ساعة ذكية بمواصفات كذا" }] });
    expect(ref.resolution).toBe("resolved");
    expect(ref.rawMention).toBe("هذا المنتج");
  });
});

describe("intent classification rules", () => {
  it("routes only when intent and catalog product confidence meet the gate", () => {
    expect(evaluateRoutingGate({ primaryIntent: "product_inquiry", intentConfidence: 0.9, productId: "p1", productConfidence: 0.85, catalogProductIds: ["p1"] })).toEqual({ routingDecision: "route_to_intent", inquiryType: null });
    expect(evaluateRoutingGate({ primaryIntent: "product_inquiry", intentConfidence: 0.9, productId: "p1", productConfidence: 0.79, catalogProductIds: ["p1"] })).toEqual({ routingDecision: "route_to_inquiry", inquiryType: "clarify_product" });
    expect(evaluateRoutingGate({ primaryIntent: "product_inquiry", intentConfidence: 0.79, productId: "p1", productConfidence: 0.9, catalogProductIds: ["p1"] })).toEqual({ routingDecision: "route_to_inquiry", inquiryType: "clarify_intent" });
    expect(evaluateRoutingGate({ primaryIntent: "product_inquiry", intentConfidence: 0.5, productId: null, productConfidence: 0, catalogProductIds: ["p1"] })).toEqual({ routingDecision: "route_to_inquiry", inquiryType: "clarify_both" });
    expect(evaluateRoutingGate({ primaryIntent: "product_inquiry", intentConfidence: 0.9, productId: "fake", productConfidence: 0.9, catalogProductIds: ["p1"] })).toEqual({ routingDecision: "route_to_inquiry", inquiryType: "clarify_product" });
  });

  it("routes non-product intents without requiring a product", () => {
    for (const primaryIntent of ["greeting", "general_topics", "shipping_policy", "warranty_policy", "complaints", "order_tracking"] as const) {
      expect(evaluateRoutingGate({ primaryIntent, intentConfidence: 0.8, productId: null, productConfidence: 0 })).toEqual({ routingDecision: "route_to_intent", inquiryType: null });
    }
  });

  it("still requires products for product-dependent intents", () => {
    for (const primaryIntent of ["product_inquiry", "purchase_intent", "order_creation"] as const) {
      expect(evaluateRoutingGate({ primaryIntent, intentConfidence: 0.9, productId: null, productConfidence: 0 })).toEqual({ routingDecision: "route_to_inquiry", inquiryType: "clarify_product" });
    }
  });

  it("classifies pure physical specifications as product_inquiry", async () => {
    const result = await classifyCustomerIntent({ text: "هو الكوتشي ده خاماته إيه وطريقة تنظيفه إزاي؟", recentMessages: [] });
    expect(result.status).toBe("resolved");
    if (result.status === "resolved") expect(result.primaryIntent).toBe("product_inquiry");
  });
  it("classifies price, availability, shipping and discounts as purchase_intent", async () => {
    for (const text of ["الكوتشي ده بكام وفيه منه مقاس 42؟", "عاجبني المنتج ده، بتشحنوا للمنصورة ومصاريفه كام؟", "هل فيه خصم؟"]) {
      const result = await classifyCustomerIntent({ text, recentMessages: [] });
      expect(result.status).toBe("resolved");
      if (result.status === "resolved") expect(result.primaryIntent).toBe("purchase_intent");
    }
  });
  it("classifies an explicit unconditional mandate as order_creation", async () => {
    const result = await classifyCustomerIntent({ text: "عايز أطلب دلوقتي، احجزلي قطعة وده عنواني ورقمي", recentMessages: [] });
    expect(result.status).toBe("resolved");
    if (result.status === "resolved") expect(result.primaryIntent).toBe("order_creation");
  });
  it("resolves short send response as product inquiry when the anchor is images", async () => {
    const result = await classifyCustomerIntent({ text: "تمام ابعت", recentMessages: [{ role: "assistant", text: "تحب أبعت لحضرتك الصور وتفاصيل الألوان المتاحة؟" }] });
    expect(result.status).toBe("resolved");
    if (result.status === "resolved") expect(result.primaryIntent).toBe("product_inquiry");
  });
  it("resolves short send response as order creation when the anchor confirms an order", async () => {
    const result = await classifyCustomerIntent({ text: "تمام ابعت", recentMessages: [{ role: "assistant", text: "كده إجمالي حسابك 449 ج.م، نأكد الطلب ونشحنه؟" }] });
    expect(result.status).toBe("resolved");
    if (result.status === "resolved") expect(result.primaryIntent).toBe("order_creation");
  });
  it("requires clarification when short response has no anchor", async () => {
    const result = await classifyCustomerIntent({ text: "تمام ابعت", recentMessages: [] });
    expect(result.status).toBe("clarification_needed");
    if (result.status === "clarification_needed") expect(result.clarificationReason).toBe("insufficient_context");
    expect(result).not.toHaveProperty("routeId");
  });
  it("classifies complaints with frustration sentiment", async () => {
    const result = await classifyCustomerIntent({ text: "المنتج جالي مكسور وبايظ ودي خدمة سيئة جداً", recentMessages: [] });
    expect(result.status).toBe("resolved");
    if (result.status === "resolved") {
      expect(result.primaryIntent).toBe("complaints");
      expect(result.evidence.sentiment).toBe("frustrated");
    }
  });
  it("supports an injected abstract classification model", async () => {
    const model = new DeterministicMockClassifierModel();
    const result = await classifyCustomerIntent({ text: "مرحبا", recentMessages: [], model });
    expect(result.status).toBe("resolved");
  });
  it("exposes I01 helper, image and extracted-field outputs with safe defaults", async () => {
    const model = {
      classify: async () => ({
        primaryIntent: "order_creation" as const,
        confidence: 0.95,
        productId: "p1",
        productConfidence: 0.95,
        routingDecision: "route_to_intent" as const,
        inquiryType: null,
        customerGoal: "إنشاء طلب",
        sentiment: "positive" as const,
        intendedProductHint: "منتج",
        matchedSignals: [],
        helperCardIds: ["card_shipping_policy"] as CardId[],
        wantsProductImages: true,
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
    };
    const result = await classifyCustomerIntent({
      text: "احجزلي",
      recentMessages: [],
      model,
      catalogProducts: [{ id: "p1", name: "منتج" }],
    });
    expect(result.status).toBe("resolved");
    if (result.status === "resolved") {
      expect(result.helperCardIds).toEqual(["card_shipping_policy"]);
      expect(result.wantsProductImages).toBe(true);
      expect(result.extractedFields?.recipientName).toBe("أحمد محمد");
      expect(result.extractedFields?.quantity).toBe(2);
    }
    const mockResult = await classifyCustomerIntent({ text: "مرحبا", recentMessages: [] });
    expect(mockResult.helperCardIds).toEqual([]);
    expect(mockResult.wantsProductImages).toBe(false);
    expect(mockResult.extractedFields).toEqual({});
  });
});
