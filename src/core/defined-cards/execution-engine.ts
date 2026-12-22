import type { FactPack, OrderResult, ExecutionOutput } from "./stages";
import type {
  ActionDecision,
  UniversalExtractedEntities,
  ExecutionEngineInput,
  ExecutionServices,
  StorePolicyFacts,
  CatalogProductSnapshot,
} from "./types";

export const DEFAULT_STORE_POLICIES: StorePolicyFacts = {
	storePhones: [],
  defaultDeliveryPromise: "من 2 إلى 4 أيام عمل",
  shippingFeeByGovernorate: {
    القاهرة: 40,
    الجيزة: 40,
    الإسكندرية: 50,
  },
  defaultShippingFee: 60,
  returnWindowDays: 14,
  trustedStatements: [
    "الدفع عند الاستلام متاح بعد المعاينة",
    "الشحن متاح لجميع محافظات مصر",
    "الاستبدال والاسترجاع مجاني خلال 14 يوم ضد عيوب الصناعة",
  ],
};

/**
 * دالة مساعدة نقية لاستخراج أرقام الأيام أو الأعداد من النصوص الموثوقة
 */
function extractNumbersFromText(texts: string[]): number[] {
  const result = new Set<number>();
  for (const t of texts) {
    const matches = t.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) {
        const val = Number(m);
        if (!Number.isNaN(val)) {
          result.add(val);
        }
      }
    }
  }
  return Array.from(result);
}

/**
 * يطابق المحافظة المستخرجة مع جدول الشحن ويعيد قيمة الشحن المعتمدة
 */
export function resolveShippingCost(
  governorate: string | undefined,
  policies: StorePolicyFacts,
): number {
  if (!governorate) return policies.defaultShippingFee;
  const cleanGov = governorate.replace(/^(محافظة|محافظه)\s+/, "").trim();
  for (const [key, fee] of Object.entries(policies.shippingFeeByGovernorate)) {
    if (key.includes(cleanGov) || cleanGov.includes(key)) {
      return fee;
    }
  }
  return policies.defaultShippingFee;
}

/**
 * يبحث في الكتالوج عن المنتج المتطابق ويعيد تفاصيل أسعاره المعتمدة
 */
export function resolveCatalogPricing(
  productHint: string | undefined | null,
  catalog: CatalogProductSnapshot[] | undefined,
): { basePrice: number | null; variantPrices: number[]; matchedProduct: CatalogProductSnapshot | null } {
  if (!productHint || !catalog || catalog.length === 0) {
    return { basePrice: null, variantPrices: [], matchedProduct: null };
  }
  const cleanHint = productHint.trim().toLowerCase();
  const matched =
    catalog.find(
      (p) =>
        p.productName.toLowerCase().includes(cleanHint) ||
        cleanHint.includes(p.productName.toLowerCase()) ||
        p.productId === cleanHint,
    ) ?? null;

  if (!matched) {
    return { basePrice: null, variantPrices: [], matchedProduct: null };
  }

  const variantPrices = matched.variants
    .map((v) => v.price)
    .filter((p): p is number => typeof p === "number" && p > 0);

  return {
    basePrice: matched.basePrice,
    variantPrices,
    matchedProduct: matched,
  };
}

/**
 * المحرك الرئيسي للمرحلة 5: تنفيذ الإجراءات وتوليد حزمة الحقائق (FactPack)
 */
export async function executeStageFive(
  input: ExecutionEngineInput,
  services?: ExecutionServices,
): Promise<ExecutionOutput> {
  const { decision, workspaceId, conversationId } = input;
  const entities: UniversalExtractedEntities = decision.entitiesSnapshot;
  const policies: StorePolicyFacts = {
    ...DEFAULT_STORE_POLICIES,
    ...(services?.storePolicies ?? {}),
  };

  const pricesSet = new Set<number>();
  const numbersSet = new Set<number>();
  const phonesSet = new Set<string>();
  const trustedStatementsSet = new Set<string>(policies.trustedStatements);

  // 1. إضافة أرقام الهواتف الموثقة
  for (const phone of policies.storePhones) {
    if (phone) phonesSet.add(phone);
  }
  if (entities.contact.normalizedPhone) {
    phonesSet.add(entities.contact.normalizedPhone);
  } else if (entities.contact.phoneNumber) {
    phonesSet.add(entities.contact.phoneNumber);
  }

  // 2. معالجة بيانات الشحن المعتمدة
  const shippingFee = resolveShippingCost(entities.shipping.governorate, policies);
  pricesSet.add(shippingFee);

  // 3. مطابقة الكتالوج والأسعار
  const productTarget = entities.order.productNameHint ?? input.intendedProductHint;
  const catalogPricing = resolveCatalogPricing(productTarget, services?.catalogProducts);

  if (catalogPricing.basePrice !== null && catalogPricing.basePrice > 0) {
    pricesSet.add(catalogPricing.basePrice);
  }
  for (const vp of catalogPricing.variantPrices) {
    pricesSet.add(vp);
  }

  // إضافة الكمية إن وجدت
  const quantity = entities.order.quantity && entities.order.quantity > 0 ? entities.order.quantity : 1;
  if (entities.order.quantity !== undefined && entities.order.quantity > 0) {
    numbersSet.add(entities.order.quantity);
  }
  numbersSet.add(policies.returnWindowDays);

  let executionStatus: "success" | "failed" | "skipped" = "success";
  let orderResult: OrderResult | null = null;
  let trackingResult: Record<string, unknown> | null = null;
  let deliveryPromise: string | null = policies.defaultDeliveryPromise;

  // 4. تنفيذ العمليات حسب نوع القرار الصادر من المرحلة 4
  switch (decision.actionType) {
    case "commit_order_request": {
      // حارس أمان مطلق: لا يجوز الحفظ أو إنشاء طلب إذا لم تكتمل البيانات أو لم يحصل تأكيد صريح
      if (!decision.isOrderDataComplete || !decision.isExplicitConfirmationReceived) {
        executionStatus = "skipped";
        trustedStatementsSet.add("تم تعليق إنشاء الطلب لعدم اكتمال البيانات أو غياب التأكيد الصريح من العميل");
        break;
      }

      if (!services?.orders) {
        executionStatus = "skipped";
        trustedStatementsSet.add("تعذر إنشاء الطلب لعدم توفر خدمة تنفيذ موثوقة");
        break;
      }
      try {
        const calculatedTotal = (catalogPricing.basePrice ?? 0) * quantity + shippingFee;
        const payload: Record<string, unknown> = {
          name: entities.contact.recipientName ?? "عميل",
          address: entities.shipping.streetAddress ?? entities.shipping.rawAddressText ?? "",
          governorate: entities.shipping.governorate ?? "",
          city: entities.shipping.city ?? "",
          quantity,
          productHint: productTarget ?? "منتج",
        };
        const phone = entities.contact.normalizedPhone ?? entities.contact.phoneNumber;
        if (phone !== undefined) payload["phone"] = phone;
        if (catalogPricing.basePrice !== null) payload["total"] = calculatedTotal;
        orderResult = await services.orders.createOrder({ workspaceId, conversationId, payload });
      } catch {
        executionStatus = "failed";
        trustedStatementsSet.add("تعذر تسجيل الطلب في النظام حالياً، يرجى المحاولة لاحقاً");
        break;
      }

      if (orderResult) {
        pricesSet.add(orderResult.total);
        trustedStatementsSet.add(`تم تسجيل طلبك بنجاح برقم مرجعي ${orderResult.reference}`);
        // استخراج أرقام المرجع إذا كانت رقمية
        const refDigits = orderResult.reference.match(/\d+/g);
        if (refDigits) {
          for (const d of refDigits) numbersSet.add(Number(d));
        }
      }
      break;
    }

    case "track_order_status": {
      const trackRef =
        entities.signals.orderTrackingNumber ??
        entities.contact.normalizedPhone ??
        entities.contact.phoneNumber ??
        "";

      if (!trackRef) {
        executionStatus = "skipped";
        trustedStatementsSet.add("لا يوجد رقم شحنة أو رقم هاتف صالح للاستعلام عن الطلب");
        break;
      }

      if (services?.orders?.trackOrder) {
        try {
          trackingResult = await services.orders.trackOrder({ workspaceId, reference: trackRef });
        } catch {
          executionStatus = "failed";
        }
      } else {
        executionStatus = "skipped";
        trustedStatementsSet.add("تعذر الاستعلام عن حالة الطلب لعدم توفر خدمة تتبع موثوقة");
        break;
      }

      if (trackingResult) {
        trustedStatementsSet.add(`حالة الشحنة: ${String(trackingResult["status"] ?? "قيد المعالجة")}`);
        if (typeof trackingResult["estimatedDelivery"] === "string") {
          deliveryPromise = trackingResult["estimatedDelivery"];
        }
      }
      break;
    }

    case "summarize_order_for_confirmation": {
      // حساب الإجمالي التقريبي دون كتابة على قاعدة البيانات لتمكين الصياغة من التلخيص
      const unitPrice = catalogPricing.basePrice ?? 0;
      const expectedTotal = unitPrice * quantity + shippingFee;
      if (unitPrice > 0) pricesSet.add(unitPrice);
      if (expectedTotal > 0) pricesSet.add(expectedTotal);
      trustedStatementsSet.add("ملخص الطلب جاهز للمراجعة والتأكيد النهائي من العميل");
      break;
    }

    case "collect_order_data":
    case "answer_inquiry":
    case "clarify_details":
    case "escalate_to_human":
    default: {
      // مسارات المحادثة والاستفسار: لا تنفذ أي طلبات وتكتفي بالحقائق
      break;
    }
  }

  // استخراج الأرقام الإضافية من العبارات الموثقة
  for (const num of extractNumbersFromText(Array.from(trustedStatementsSet))) {
    numbersSet.add(num);
  }

  const factPack: FactPack = {
    prices: Array.from(pricesSet).sort((a, b) => a - b),
    numbers: Array.from(numbersSet).sort((a, b) => a - b),
    phones: Array.from(phonesSet),
    trustedStatements: Array.from(trustedStatementsSet),
    deliveryPromise,
  };

  return {
    executionStatus,
    orderResult,
    trackingResult,
    factPack,
  };
}

/** الاسم البديل المتوافق مع عقود المعمارية */
export const executeActionAndBuildFactPack = executeStageFive;
