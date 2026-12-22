import type { FactPack, OrderResult } from "./stages";

export interface IClaimsVerifier {
  verifyClaims(text: string, facts: FactPack): {
    passed: boolean;
    verifiedText: string;
    blockedReason: string | null;
    unsupportedClaims: Array<{ kind: string; claimText: string; reason: string }>;
    issuesFound: Array<{ kind: string; value: string; action: "blocked" }>;
    isClean: boolean;
  };
}

export interface PricingParams { productId: string; variantId?: string; quantity?: number; workspaceId: string }
export interface PricingResult { unitPrice: number | null; total: number | null; currency: string; trusted: boolean }
export interface IPricingEngine { decidePricing(params: PricingParams): Promise<PricingResult> | PricingResult }

export interface IOrderExecutionService {
  saveDraft(params: { workspaceId: string; conversationId: string; payload: Record<string, unknown> }): Promise<{ draftId: string }>;
  createOrder(params: { workspaceId: string; conversationId: string; payload: Record<string, unknown> }): Promise<OrderResult>;
  trackOrder(params: { workspaceId: string; reference: string }): Promise<Record<string, unknown> | null>;
}

export interface IDispatchGuard {
  autoReplyGate(params: { workspaceId: string; conversationId: string }): Promise<boolean> | boolean;
  canStillSend(params: { workspaceId: string; conversationId: string }): Promise<boolean> | boolean;
}

export interface IOutboxDispatcher {
  dispatch(params: { workspaceId: string; conversationId: string; customerId: string; text: string; attachments: string[] }): Promise<{ outboxDraftId: string; deliveryStatus: "sent" | "blocked_by_guard" | "failed" }>;
}
