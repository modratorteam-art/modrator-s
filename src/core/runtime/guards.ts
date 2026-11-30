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

/** Status of the one version that answers real customers (the DB allows draft | active | archived). */
export const LIVE_STATUS = "active";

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

/** Blocker nodes stop the path on failure (→ safe fallback / human); others only log a warning. */
export const BLOCKER_NODES = new Set(["A02", "G07", "K08", "K17"]);
export const isBlocker = (code: string) => BLOCKER_NODES.has(code);

export interface StepPlan { level: number; code: string; run: boolean; why: string }

/** G-stage dependency DAG: level 1 always, level 2 conditional on level-1 findings, level 3 needs a resolved product. */
export function planDataSteps(i: { hasCustomer: boolean; productQuery: boolean; productResolved: boolean; needsVariant: boolean }): StepPlan[] {
  return [
    { level: 1, code: "G01", run: true, why: "سياق آخر الرسائل" },
    { level: 1, code: "G02", run: true, why: "هوية العميل" },
    { level: 2, code: "G08", run: i.hasCustomer, why: i.hasCustomer ? "عميل معروف: طلباته" : "لا يوجد عميل مسجل" },
    { level: 2, code: "G07", run: i.productQuery, why: i.productQuery ? "الرسالة تذكر منتجًا" : "لا يوجد منتج في الرسالة" },
    { level: 3, code: "G05", run: i.productResolved && i.needsVariant, why: i.productResolved && i.needsVariant ? "مخزون المقاس/اللون" : "غير مطلوب" },
  ];
}

/** Publish gate: a version may go live only when every blocker node exists and none of them is unreachable. */
export function auditForPublish(nodes: { code: string }[], conns: { from: string; to: string }[]): string[] {
  const codes = new Set(nodes.map((n) => n.code));
  const problems: string[] = [];
  for (const b of BLOCKER_NODES) if (!codes.has(b)) problems.push(`النقطة الحرجة ${b} غير موجودة`);
  const targets = new Set(conns.map((c) => c.to));
  for (const b of BLOCKER_NODES) if (codes.has(b) && b !== "A02" && !targets.has(b)) problems.push(`النقطة الحرجة ${b} لا يصل إليها أي مسار`);
  for (const c of conns) if (!codes.has(c.from) || !codes.has(c.to)) problems.push(`رابط معطّل ${c.from} → ${c.to}`);
  return problems;
}
