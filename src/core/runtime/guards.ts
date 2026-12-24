// Pure safety rules shared by the live worker and the sandbox (same code path in both).

export type ConvStatus = "open" | "needs_human" | "closed";

/** Last-moment check before any outbound send: a human-held or closed conversation never gets an automatic reply. */
export function canSendAutomatic(status: ConvStatus | null | undefined): { ok: boolean; reason?: string } {
  if (!status) return { ok: false, reason: "المحادثة غير موجودة" };
  if (status === "needs_human") return { ok: false, reason: "المحادثة محوّلة لموظف" };
  if (status === "closed") return { ok: false, reason: "المحادثة مغلقة" };
  return { ok: true };
}

function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v as object).sort().map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(typeof v === "string" ? v.trim().toLowerCase() : v ?? null);
}

/** Deterministic action key: same workspace + conversation + action + normalized payload ⇒ same key. */
export async function actionKey(workspaceId: string, conversationId: string, actionType: string, payload: unknown): Promise<string> {
  const raw = `${workspaceId}|${conversationId}|${actionType}|${stable(payload)}`;
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Older inbound events (recovered after an outage) are never answered automatically: a late robot reply is worse than none. */
export const AUTO_REPLY_MAX_AGE_MS = 10 * 60_000;

/** Decides, before any AI call, whether an inbound message may get an automatic reply. */
export function autoReplyGate(i: { hasLiveVersion: boolean; status: ConvStatus | null | undefined; text: string; ageMs: number }): { ok: boolean; reason?: string } {
  if (!i.hasLiveVersion) return { ok: false, reason: "لا توجد نسخة معتمدة" };
  const s = canSendAutomatic(i.status);
  if (!s.ok) return s;
  if (!i.text.trim()) return { ok: false, reason: "رسالة بدون نص" };
  if (i.ageMs > AUTO_REPLY_MAX_AGE_MS) return { ok: false, reason: "رسالة قديمة" };
  return { ok: true };
}

/** Last check after the AI answered: a human-held conversation or any newer message cancels the send. */
export function canStillSend(i: { status: ConvStatus | null | undefined; newerMessages: number }): { ok: boolean; reason?: string } {
  const s = canSendAutomatic(i.status);
  if (!s.ok) return s;
  if (i.newerMessages > 0) return { ok: false, reason: "وصلت رسالة أحدث أو رد موظف" };
  return { ok: true };
}

export type PendingReplyDecision = {
  action: "send" | "wait_merge" | "cancel";
  reason?: string;
};

export function evaluatePendingReply(i: {
  autoReplyEnabled: boolean;
  status: ConvStatus | null | undefined;
  newerStaffMessages: number;
  newerCustomerMessages: number;
}): PendingReplyDecision {
  if (!i.autoReplyEnabled) return { action: "cancel", reason: "تم إيقاف الرد الآلي" };
  const status = canSendAutomatic(i.status);
  if (!status.ok) return { action: "cancel", ...(status.reason ? { reason: status.reason } : {}) };
  if (i.newerStaffMessages > 0) return { action: "cancel", reason: "وصل رد موظف أحدث" };
  if (i.newerCustomerMessages > 0) return { action: "wait_merge", reason: "وصلت رسالة عميل أحدث" };
  return { action: "send" };
}
