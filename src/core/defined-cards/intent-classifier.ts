import {
  INTENT_IDS,
  MIN_ROUTING_CONFIDENCE,
  type ClassifierProductCandidate,
  type IIntentClassifierModel,
  type InquiryType,
  type IntentId,
  type ReceptionOutput,
  type RoutingDecision,
} from "./types";
import { extractConversationalAnchor, normalizeEgyptianArabic, resolveIntendedProductHint } from "./intent-context";

/** نموذج محاكاة حتمي للاختبارات لا يطلب شبكة ولا يختلق حقائق */
export class DeterministicMockClassifierModel implements IIntentClassifierModel {
  async classify(context: {
    text: string;
    normalizedText: string;
    conversationalAnchor?: string;
    recentMessages: Array<{ role: string; text: string }>;
    receptionCardInstructions?: string;
    catalogProducts?: ClassifierProductCandidate[];
  }) {
    const norm = context.normalizedText;
    const anchor = context.conversationalAnchor ?? "";
    const catalogProducts = context.catalogProducts ?? [];
    const recentText = context.recentMessages.map((message) => normalizeEgyptianArabic(message.text)).join(" ");
    const matchedProduct = catalogProducts.find((product) => {
      const productName = normalizeEgyptianArabic(product.name);
      return productName.length > 0 && (norm.includes(productName) || recentText.includes(productName));
    });
    const productId = matchedProduct?.id ?? null;
    const productConfidence = matchedProduct ? 0.9 : 0;
    const result = (primaryIntent: IntentId | "clarification_needed", confidence: number, customerGoal: string, sentiment: "positive" | "neutral" | "frustrated" | "urgent", matchedSignals: string[], clarificationReason?: "ambiguous_intent" | "ambiguous_product" | "conflicting_signals" | "insufficient_context") => {
      const routing = evaluateRoutingGate({
        primaryIntent,
        intentConfidence: confidence,
        productId,
        productConfidence,
        catalogProductIds: catalogProducts.map((product) => product.id),
      });
      return {
      primaryIntent,
      confidence,
      productId,
      productConfidence,
      ...routing,
      customerGoal,
      sentiment,
      intendedProductHint: matchedProduct?.name ?? null,
      matchedSignals,
      ...(clarificationReason ? { clarificationReason } : {}),
      helperCardIds: [],
      wantsProductImages: false,
      extractedFields: {},
      };
    };

    if (["شكوي", "مكسور", "بايظ", "اتأخر", "زعلان", "نصابين"].some((signal) => norm.includes(signal))) {
      return result("complaints", 0.95, "تقديم شكوى أو الاعتراض على الخدمة أو الشحنة", "frustrated", ["شكوى / استياء"]);
    }
    if (["فين طلبي", "رقم الشحنه", "الاوردر وصل فين", "تتبع"].some((signal) => norm.includes(signal))) {
      return result("order_tracking", 0.92, "متابعة مسار أو حالة طلب قائم", "neutral", ["استعلام تتبع طلب"]);
    }
    if (["ضمان", "استرجاع", "استبدال", "عيوب صناعه"].some((signal) => norm.includes(signal))) {
      return result("warranty_policy", 0.92, "الاستفسار عن سياسة الضمان والاسترجاع", "neutral", ["سياسة الضمان"]);
    }

    if (["تمام ابعت", "ابعت", "ماشي ابعت", "ابعتهم"].includes(norm)) {
      if (anchor === "send_images") return result("product_inquiry", 0.9, "طلب الاطلاع على صور المنتج وتفاصيله", "neutral", ["مرساة إرسال الصور"]);
      if (anchor === "confirm_order" || anchor === "shipping_address") return result("order_creation", 0.92, "تفويض شحن واعتماد الطلب", "positive", ["مرساة تأكيد الطلب الصريح"]);
      return result("clarification_needed", 0.4, "الرد بكلمة ابعت دون سياق واضح للمقصود بإرساله", "neutral", ["غموض دلالة كلمة ابعت"], "insufficient_context");
    }

    if (["عايز اطلب دلوقتي", "احجزلي", "سجل الطلب", "ابعتلي اتنين", "ده عنواني ورقمي", "ابعتلي", "احجز", "سجللي الطلب"].some((signal) => norm.includes(signal))) {
      return result("order_creation", 0.95, "تأكيد وبدء إجراءات تسجيل الطلب الفعلي", "positive", ["أمر شراء وتنفيذ صريح"]);
    }

    const purchaseSignals = ["بكام", "السعر", "متوفر", "متاح", "عاجبني", "ناوي اشتريه", "خصم", "بتشحنوا", "مصاريف الشحن", "اطلب ازاي", "عايز اشتري بس", "ممكن اخده", "اشتري", "اشتريه", "اشتريها", "محتاجه", "محتاج", "عرض"];
    if (purchaseSignals.some((signal) => norm.includes(signal))) {
      return result("purchase_intent", 0.92, "الاستفسار بدافع الرغبة الشرائية والتعرف على السعر والتوفر", "positive", ["مؤشرات الاهتمام التجاري والرغبة الشرائية"]);
    }

    if ((norm.includes("الشحن بياخد وقت اد ايه") || norm.includes("مصاريف الشحن العامه") || norm.includes("مناطق التوصيل")) && !norm.includes("اشتري")) {
      return result("shipping_policy", 0.9, "الاستفسار عن سياسة ومواعيد الشحن العامة", "neutral", ["سياسة الشحن"]);
    }
    if ((norm.includes("سلام عليكم") || norm.includes("مرحبا") || norm.includes("صباح الخير") || norm.includes("مساء الخير") || norm.includes("ازيك")) && norm.length < 30) {
      return result("greeting", 0.95, "بدء المحادثة والتحية والترحيب", "positive", ["تحية افتتاحية"]);
    }
    if (["طريقه الاستخدام", "طريقه تنظيف", "الخامه", "الخامات", "خامات", "المقاسات المتاحه", "المواصفات", "بيشتغل ازاي", "صناعه ايه", "الابعاد"].some((signal) => norm.includes(signal))) {
      return result("product_inquiry", 0.9, "معرفة تفاصيل ومواصفات المنتج واستخداماته", "neutral", ["استفسار مواصفات مجردة"]);
    }
    if (norm.length < 4 || ["تمام", "ماشي", "ايوه"].includes(norm)) {
      return result("clarification_needed", 0.35, "رد مقتضب غير كافٍ لتحديد نية محددة", "neutral", ["نقص السياق الدلالي"], "insufficient_context");
    }
    return result("clarification_needed", 0.35, "رسالة خارج النوايا المحددة وتحتاج توضيحًا", "neutral", ["خارج النوايا المحددة"], "insufficient_context");
  }
}

export const PRODUCT_REQUIRED_INTENTS = new Set<IntentId>([
  "product_inquiry",
  "purchase_intent",
  "order_creation",
]);

export function evaluateRoutingGate(input: {
  primaryIntent: IntentId | "clarification_needed";
  intentConfidence: number;
  productId: string | null;
  productConfidence: number;
  catalogProductIds?: string[];
}): { routingDecision: RoutingDecision; inquiryType: InquiryType | null } {
  const validProductId =
    input.productId !== null &&
    (!input.catalogProductIds || input.catalogProductIds.includes(input.productId));
  const intentOk =
    input.primaryIntent !== "clarification_needed" &&
    input.intentConfidence >= MIN_ROUTING_CONFIDENCE;
  const productOk = validProductId && input.productConfidence >= MIN_ROUTING_CONFIDENCE;

  if (intentOk && !PRODUCT_REQUIRED_INTENTS.has(input.primaryIntent as IntentId)) return { routingDecision: "route_to_intent", inquiryType: null };
  if (intentOk && productOk) return { routingDecision: "route_to_intent", inquiryType: null };
  if (!intentOk && !productOk) {
    return { routingDecision: "route_to_inquiry", inquiryType: "clarify_both" };
  }
  if (!productOk) return { routingDecision: "route_to_inquiry", inquiryType: "clarify_product" };
  return { routingDecision: "route_to_inquiry", inquiryType: "clarify_intent" };
}

/** وظيفة مصنف النوايا المعتمد على السياق */
export async function classifyCustomerIntent(params: {
  text: string;
  recentMessages: Array<{ role: string; text: string }>;
  model?: IIntentClassifierModel;
  receptionCardInstructions?: string;
  catalogProducts?: ClassifierProductCandidate[];
}): Promise<ReceptionOutput> {
  const model = params.model ?? new DeterministicMockClassifierModel();
  const normalizedText = normalizeEgyptianArabic(params.text);
  const anchor = extractConversationalAnchor(params.recentMessages);
  const intendedProduct = resolveIntendedProductHint({ text: params.text, recentMessages: params.recentMessages });
  const raw = await model.classify({
    text: params.text,
    normalizedText,
    conversationalAnchor: anchor.questionType,
    recentMessages: params.recentMessages,
    ...(params.receptionCardInstructions !== undefined
      ? { receptionCardInstructions: params.receptionCardInstructions }
      : {}),
    ...(params.catalogProducts !== undefined ? { catalogProducts: params.catalogProducts } : {}),
  });

  const routing = evaluateRoutingGate({
    primaryIntent: raw.primaryIntent,
    intentConfidence: raw.confidence,
    productId: raw.productId,
    productConfidence: raw.productConfidence,
    ...(params.catalogProducts
      ? { catalogProductIds: params.catalogProducts.map((product) => product.id) }
      : {}),
  });
  const gateActive = params.catalogProducts !== undefined;

  const evidence = {
    matchedSignals: raw.matchedSignals,
    ...(anchor.questionType !== "none" ? { conversationalAnchor: anchor.questionType } : {}),
    sentiment: raw.sentiment,
  };
  const helperCardIds = raw.helperCardIds ?? [];
  const wantsProductImages = raw.wantsProductImages === true;
  const extractedFields = raw.extractedFields ?? {};
  if ((gateActive && routing.routingDecision === "route_to_inquiry") || raw.primaryIntent === "clarification_needed" || raw.confidence < 0.6) {
    const clarificationReason =
      routing.inquiryType === "clarify_product"
        ? "ambiguous_product"
        : routing.inquiryType === "clarify_intent"
          ? "ambiguous_intent"
          : "insufficient_context";
    return {
      status: "clarification_needed",
      clarificationReason: raw.clarificationReason ?? clarificationReason,
      intendedProduct,
      clarificationPromptGoal: "طلب توضيح من العميل لفهم ما يقصده تحديداً دون تخمين",
      confidence: raw.confidence,
      evidence,
      matchedProductId: raw.productId,
      productConfidence: raw.productConfidence,
      routingDecision: gateActive ? routing.routingDecision : "route_to_inquiry",
      inquiryType: gateActive ? routing.inquiryType : "clarify_intent",
      helperCardIds,
      wantsProductImages,
      extractedFields,
    };
  }
  return {
    status: "resolved",
    primaryIntent: raw.primaryIntent,
    routeId: `route_${raw.primaryIntent}`,
    intendedProduct,
    customerGoal: raw.customerGoal,
    confidence: raw.confidence,
    evidence,
    matchedProductId: raw.productId,
    productConfidence: raw.productConfidence,
    routingDecision: gateActive ? routing.routingDecision : "route_to_intent",
    inquiryType: gateActive ? routing.inquiryType : null,
    helperCardIds,
    wantsProductImages,
    extractedFields,
  };
}
