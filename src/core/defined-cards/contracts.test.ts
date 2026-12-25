import { describe, expect, it } from "vitest";
import { DEFINED_CARD_IDS, INTENT_IDS } from "./types";
import { DEFINED_CARDS_REGISTRY, getAllowedHelperCards, getCardDefinition, isCardAllowedAsHelper, isValidCardId } from "./registry";
import { getPrimaryCardForIntent, INTENT_TO_PRIMARY_CARD, resolveHelperCards, resolveInstructionConflict } from "./intents";
import { ReceptionInputSchema, ReceptionOutputSchema, PlanningInputSchema, PlanningOutputSchema, ExtractionInputSchema, ExtractionOutputSchema, DecisionInputSchema, DecisionOutputSchema, ExecutionInputSchema, ExecutionOutputSchema, DraftingInputSchema, DraftingOutputSchema, VerificationInputSchema, VerificationOutputSchema, DispatchInputSchema, DispatchOutputSchema } from "./stages";

describe("defined card contracts", () => {
  it("registers exactly the 10 canonical cards with purified names and descriptions", () => {
    expect(DEFINED_CARD_IDS).toHaveLength(10);
    expect(DEFINED_CARDS_REGISTRY).toHaveLength(10);
    const canonicalDetails = {
      card_product_inquiry: ["الاستفسار عن المنتجات", "الأسئلة عن مواصفات المنتجات ومميزاتها وتوافرها وأسعارها المعلنة في الكتالوج."],
      card_purchase_intent: ["الرغبة في الشراء", "استفسارات إبداء الرغبة الشرائية والاستفسار عن الشراء دون طلب تنفيذ طلب فعلي."],
      card_order_creation: ["إنشاء الطلب", "رسائل طلب الشراء الصريح وتقديم تفاصيل الشحن واعتماد الطلب بعد اكتمال البيانات."],
      card_order_tracking: ["متابعة الطلب وإدارته", "الاستعلام عن حالة شحنة سابقة، مواعيد التسليم، أو التعديل على طلب قائم."],
      card_complaints: ["الشكاوى والاعتراضات", "رسائل استياء العميل، مشاكل الشحنات والمنتجات، والاعتراض على الخدمة."],
      card_shipping_policy: ["سياسة الشحن والتوصيل", "استفسارات مناطق التوصيل، التكاليف المعتمدة، مواعيد الشحن العامة."],
      card_warranty_policy: ["سياسة الضمان والاستبدال", "استفسارات شروط الاسترجاع والاستبدال وسياسات عيوب التصنيع المعتمدة."],
      card_customer_reception: ["استقبال العميل وتحليل السياق الأولي", "رسائل التحية والترحيب وبدء المحادثة، وإرشادات الاستقبال وتحديد السياق الأولي للعميل عند مدخل خط المعالجة."],
      card_response_voice: ["طريقة وصوت الرد", "إرشادات النبرة والأسلوب المعتمد واللغة التعبيرية لصياغة الرد النهائي."],
      card_offers_discounts: ["العروض والخصومات", "مرجع سياقي لإرشادات الخصومات والعروض يرافق بطاقة النية الملائمة."],
    } as const;
    for (const id of DEFINED_CARD_IDS) {
      const card = getCardDefinition(id);
      const expected = canonicalDetails[id];
      expect(card.nameAr).toBe(expected[0]);
      expect(card.description).toBe(expected[1]);
      expect(isCardAllowedAsHelper(id)).toBe(true);
    }
    expect(getCardDefinition("card_product_inquiry").category).toBe("intent");
    expect(getCardDefinition("card_customer_reception").category).toBe("phase");
    expect(getCardDefinition("card_offers_discounts").category).toBe("flexible");
    expect(isValidCardId("card_offers_discounts")).toBe(true);
    expect(isValidCardId("card_unknown")).toBe(false);
    expect(getAllowedHelperCards()).toHaveLength(10);
  });

  it("maps all eight intents to their primary cards", () => {
    expect(INTENT_IDS).toHaveLength(8);
    expect(Object.keys(INTENT_TO_PRIMARY_CARD)).toHaveLength(8);
    expect(getPrimaryCardForIntent("greeting")).toBe("card_customer_reception");
    expect(getPrimaryCardForIntent("product_inquiry")).toBe("card_product_inquiry");
    expect(getPrimaryCardForIntent("purchase_intent")).toBe("card_purchase_intent");
    expect(getPrimaryCardForIntent("order_creation")).toBe("card_order_creation");
    expect(getPrimaryCardForIntent("order_tracking")).toBe("card_order_tracking");
    expect(getPrimaryCardForIntent("complaints")).toBe("card_complaints");
    expect(getPrimaryCardForIntent("shipping_policy")).toBe("card_shipping_policy");
    expect(getPrimaryCardForIntent("warranty_policy")).toBe("card_warranty_policy");
  });

  it("allows any defined card as a helper, removes self and limits to three", () => {
    expect(resolveHelperCards({ intent: "purchase_intent", requestedHelpers: ["card_product_inquiry", "card_shipping_policy"] })).toEqual(["card_product_inquiry", "card_shipping_policy"]);
    expect(resolveHelperCards({ intent: "order_creation", requestedHelpers: ["card_order_creation", "card_shipping_policy"] })).toEqual(["card_shipping_policy"]);
    expect(resolveHelperCards({ intent: "greeting", requestedHelpers: ["card_product_inquiry", "card_shipping_policy", "card_warranty_policy", "card_offers_discounts"] })).toHaveLength(3);
  });

  it("gives primary directive dominance and protects hard facts", () => {
    const result = resolveInstructionConflict({ primaryCard: "card_order_creation", helperCards: ["card_shipping_policy"], primaryDirective: "create only after confirmation; catalog price is protected", helperDirectives: ["create immediately"] });
    expect(result.conflictDetected).toBe(true);
    expect(result.resolvedDirective).toContain("catalog price");
    expect(result.resolutionReason).toContain("الحقائق الصلبة");
  });

  it("validates representative data for every stage schema", () => {
    expect(ReceptionInputSchema.safeParse({ workspaceId: "w", conversationId: "c", messageId: "m", text: "مرحبا", channel: "whatsapp", customerId: "u", recentMessages: [] }).success).toBe(true);
    const reception = {
      status: "resolved" as const,
      primaryIntent: "greeting" as const,
      routeId: "route_greeting" as const,
      intendedProduct: { resolution: "unspecified" as const, rawMention: null, normalizedHint: null },
      customerGoal: "تحية وترحيب",
      confidence: 0.9,
      evidence: { matchedSignals: ["مرحبا"], sentiment: "positive" as const },
    };
    expect(ReceptionOutputSchema.safeParse(reception).success).toBe(true);
    expect(PlanningInputSchema.safeParse({ reception, availableCards: ["card_customer_reception"] }).success).toBe(true);
    expect(PlanningOutputSchema.safeParse({ primaryCard: "card_customer_reception", helperCards: [], requiredEntities: [], extractionDirectives: [] }).success).toBe(true);
    const planning = { primaryCard: "card_customer_reception" as const, helperCards: [], requiredEntities: [], extractionDirectives: [] };
    const extraction = {
      contact: {},
      shipping: {},
      order: {},
      signals: {},
      supersededHistory: [],
      confidenceScore: 0.9,
    };
    expect(ExtractionInputSchema.safeParse({ reception, planning, text: "مرحبا" }).success).toBe(true);
    expect(ExtractionOutputSchema.safeParse(extraction).success).toBe(true);
    expect(DecisionInputSchema.safeParse({ planning, extraction, cardContents: [] }).success).toBe(true);
    const decision = {
      actionType: "answer_inquiry" as const,
      requiredNextStep: "رد",
      missingDataFields: [],
      isOrderDataComplete: false,
      isExplicitConfirmationReceived: false,
      entitiesSnapshot: extraction,
      decisionReason: "رد",
    };
    expect(DecisionOutputSchema.safeParse(decision).success).toBe(true);
    const execution = { executionStatus: "skipped" as const, orderResult: null, trackingResult: null, factPack: { prices: [], numbers: [], phones: [], trustedStatements: [], deliveryPromise: null } };
    expect(ExecutionInputSchema.safeParse({ decision, extraction, workspaceId: "w", conversationId: "c" }).success).toBe(true);
    expect(ExecutionOutputSchema.safeParse({ executionStatus: "skipped", orderResult: null, trackingResult: null, factPack: { prices: [], numbers: [], phones: [], trustedStatements: [], deliveryPromise: null } }).success).toBe(true);
    expect(DraftingInputSchema.safeParse({ reception, decision, execution, responseVoice: {}, primaryCard: {}, helperCards: [] }).success).toBe(true);
    const factPack = { prices: [], numbers: [], phones: [], trustedStatements: [], deliveryPromise: null };
    expect(VerificationInputSchema.safeParse({ draftText: "مرحبا", factPack }).success).toBe(true);
    expect(DraftingOutputSchema.safeParse({ rawDraftText: "مرحباً", intentAddressed: true }).success).toBe(true);
    expect(VerificationOutputSchema.safeParse({ passed: true, verifiedText: "مرحباً", blockedReason: null, unsupportedClaims: [], issuesFound: [], isClean: true }).success).toBe(true);
    expect(DispatchInputSchema.safeParse({ workspaceId: "w", conversationId: "c", customerId: "u", verifiedText: "مرحباً", attachments: [] }).success).toBe(true);
    expect(DispatchOutputSchema.safeParse({ dispatched: false, outboxDraftId: null, deliveryStatus: "blocked_by_guard", reason: "handover" }).success).toBe(true);
  });
});
