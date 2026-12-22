import { verifyClaims } from "@/core/runtime/claims";
import { decidePricing } from "@/core/runtime/catalog";
import { autoReplyGate, canStillSend } from "@/core/runtime/guards";
import type { FactPack } from "./stages";
import type {
  IClaimsVerifier,
  IDispatchGuard,
  IPricingEngine,
  IOrderExecutionService,
  IOutboxDispatcher,
} from "./interfaces";

/** Thin runtime adapters; preserve each stable service's native input and output contract. */
export function verifyClaimsAdapter(text: string, facts: FactPack): ReturnType<typeof verifyClaims> {
  return verifyClaims(text, facts);
}

export function pricingAdapter(
  product: Parameters<typeof decidePricing>[0],
  chosen: Parameters<typeof decidePricing>[1],
): ReturnType<typeof decidePricing> {
  return decidePricing(product, chosen);
}

export const dispatchGuardsAdapter = {
  autoReplyGate: (params: Parameters<typeof autoReplyGate>[0]) => autoReplyGate(params),
  canStillSend: (params: Parameters<typeof canStillSend>[0]) => canStillSend(params),
};

export interface MockAdapters {
  claims: IClaimsVerifier;
  pricing: IPricingEngine;
  orders: IOrderExecutionService;
  dispatchGuards: IDispatchGuard;
  outbox: IOutboxDispatcher;
}

/**
 * Deterministic mocks only; never reaches a real database or messaging provider.
 * التحقق الصارم في المرحلة السابعة: يمنع الإرسال عند وجود أي ادعاء غير موثق دون استبدال أو تعديل النص.
 */
export function createMockAdapters(): MockAdapters {
  return {
    claims: {
      verifyClaims(text, facts) {
        const issuesFound: Array<{ kind: string; value: string; action: "blocked" }> = [];
        const unsupportedClaims: Array<{ kind: string; claimText: string; reason: string }> = [];
        const prices = new Set(facts.prices);
        const priceMatches = text.match(/(\d+(?:\.\d+)?)\s*(?:ج\.م|جنيه|EGP)/g) ?? [];

        for (const match of priceMatches) {
          const rawNum = Number(match.replace(/[^\d.]/g, ""));
          if (!prices.has(rawNum)) {
            issuesFound.push({ kind: "unverified_price", value: match, action: "blocked" });
            unsupportedClaims.push({ kind: "unverified_price", claimText: match, reason: "السعر غير موجود ضمن حقائق FactPack الموثوقة." });
          }
        }

        const normalizedText = text.replace(/[٠-٩]/g, (digit) => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit)));
        const phoneMatches = normalizedText.match(/(?:\+?20|0020|0)?1[0125]\d{8}/g) ?? [];
        for (const match of phoneMatches) {
          const localNumber = match.startsWith("+20") ? `0${match.slice(3)}` : match.startsWith("20") ? `0${match.slice(2)}` : match.startsWith("0020") ? `0${match.slice(4)}` : match.startsWith("1") ? `0${match}` : match;
          if (!facts.phones.includes(match) && !facts.phones.includes(localNumber)) {
            issuesFound.push({ kind: "unverified_phone", value: match, action: "blocked" });
            unsupportedClaims.push({ kind: "unverified_phone", claimText: match, reason: "رقم الهاتف غير موجود ضمن حقائق FactPack الموثوقة." });
          }
        }

        const deliveryPromises = normalizedText.match(/(?:خلال|في خلال)\s*(?:يومين|\d+\s*(?:يوم|أيام|اسبوع|أسبوع))/g) ?? [];
        for (const promise of deliveryPromises) {
          const isTrusted = facts.deliveryPromise?.includes(promise) === true || facts.trustedStatements.some((statement) => statement.includes(promise));
          if (!isTrusted) {
            issuesFound.push({ kind: "unverified_delivery_promise", value: promise, action: "blocked" });
            unsupportedClaims.push({ kind: "unverified_delivery_promise", claimText: promise, reason: "وعد موعد التسليم غير مثبت في FactPack." });
          }
        }

        const isClean = issuesFound.length === 0;
        return {
          passed: isClean,
          verifiedText: text,
          blockedReason: isClean ? null : "توجد ادعاءات غير مدعومة؛ تم حظر الإرسال دون تعديل النص.",
          unsupportedClaims,
          issuesFound,
          isClean,
        };
      },
    },
    pricing: {
      decidePricing: () => ({ unitPrice: null, total: null, currency: "EGP", trusted: false }),
    },
    orders: {
      saveDraft: async () => ({ draftId: "draft_mock_1" }),
      createOrder: async ({ payload }) => ({
        orderId: "ord_mock_1",
        reference: "REF-100001",
        total: typeof payload["total"] === "number" ? payload["total"] : 449,
      }),
      trackOrder: async ({ reference }) => ({
        status: "قيد التوصيل مع مندوب الشحن",
        reference,
        courier: "أكسبريس للشحن",
        estimatedDelivery: "خلال 48 ساعة",
      }),
    },
    dispatchGuards: { autoReplyGate: () => true, canStillSend: () => true },
    outbox: {
      dispatch: async () => ({ outboxDraftId: "mock-outbox-1", deliveryStatus: "sent" }),
    },
  };
}
