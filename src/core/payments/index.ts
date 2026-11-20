// Payment gateway contract (type-only until a provider is chosen and credentials exist).
// Rules for the future implementation:
// - Credit the wallet ONLY from a verified server-side webhook/API confirmation, never from a success-page redirect.
// - Call wallet_post with idempotency key `payment:<provider>:<provider_payment_id>` so repeated notifications never double-credit.

export type PaymentStatus = "not_configured" | "pending" | "succeeded" | "failed" | "refunded";

export interface VerifiedPayment {
  provider: string;
  providerPaymentId: string;
  workspaceId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
}

export interface PaymentGateway {
  name: string;
  configured(): boolean;
  /** Create a checkout session; returns a URL to redirect to. */
  createCheckout(input: { workspaceId: string; amount: number; currency: string }): Promise<{ url: string; providerPaymentId: string }>;
  /** Verify a raw webhook (signature + payload) and return the confirmed payment, or null if invalid. */
  verifyWebhook(rawBody: string, headers: Headers): Promise<VerifiedPayment | null>;
}

export const paymentIdempotencyKey = (p: Pick<VerifiedPayment, "provider" | "providerPaymentId">) => `payment:${p.provider}:${p.providerPaymentId}`;
