import { verifyClaims } from "@/core/runtime/claims";
import { decidePricing } from "@/core/runtime/catalog";
import { autoReplyGate, canStillSend } from "@/core/runtime/guards";
import type { FactPack } from "./stages";
import type { IClaimsVerifier, IDispatchGuard, IPricingEngine, IOrderExecutionService, IOutboxDispatcher, PricingParams } from "./interfaces";

/** Thin runtime adapters; preserve each stable service's native input and output contract. */
export function verifyClaimsAdapter(text: string, facts: FactPack): ReturnType<typeof verifyClaims> {
  return verifyClaims(text, facts);
}

export function pricingAdapter(product: Parameters<typeof decidePricing>[0], chosen: Parameters<typeof decidePricing>[1]): ReturnType<typeof decidePricing> {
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

/** Deterministic mocks only; never reaches a real database or messaging provider. */
export function createMockAdapters(): MockAdapters {
  return {
    claims: {
      verifyClaims(text, facts) {
        const issuesFound: Array<{ kind: string; value: string; action: "replaced" | "removed" }> = [];
        const prices = new Set(facts.prices);
        const verifiedText = text.replace(/(\d+(?:\.\d+)?)\s*(?:ج\.م|جنيه|EGP)/g, (match, raw: string) => {
          if (prices.has(Number(raw))) return match;
          issuesFound.push({ kind: "unverified_price", value: match, action: "replaced" });
          return "سأؤكد لك السعر الدقيق حالًا";
        });
        return { verifiedText, issuesFound, isClean: issuesFound.length === 0 };
      },
    },
    pricing: {
      decidePricing: () => ({ unitPrice: null, total: null, currency: "EGP", trusted: false }),
    },
    orders: {
      saveDraft: async () => ({ draftId: "mock-draft-1" }),
      createOrder: async () => ({ orderId: "mock-order-1", reference: "MOCK-1001", total: 449 }),
      trackOrder: async () => ({ status: "in_transit", reference: "MOCK-1001" }),
    },
    dispatchGuards: { autoReplyGate: () => true, canStillSend: () => true },
    outbox: {
      dispatch: async () => ({ outboxDraftId: "mock-outbox-1", deliveryStatus: "sent" }),
    },
  };
}
