// Pure rules for manual learning: approval activation checks. Conflicts are decided by the AI, never by text matching.
import type { LearnKind, LearnSection } from "./index";

export interface ApprovalCheck { id: string; label: string; ok: boolean }
export interface ApprovalDraft {
  section: LearnSection; kind: LearnKind; body: string; title: string;
  itemId: string | null; variantId: string | null; customerId: string | null; conflictPending: boolean;
}

/** Approval is enabled only when every check passes. */
export function approvalChecks(d: ApprovalDraft): ApprovalCheck[] {
  const c: ApprovalCheck[] = [];
  if (d.section === "guidance") return [{ id: "guidance", label: "سيُنشأ بطاقة توجيه", ok: true }];
  const body = d.body.trim();
  c.push({ id: "body", label: "كتابة الرد الصحيح", ok: body.length >= 2 });
  c.push({ id: "learnable", label: "السؤال قابل للتعلم (ليس تحية أو شكر)", ok: d.kind !== "human_only" });
  if (d.section === "product" || d.section === "variant") c.push({ id: "item", label: "تحديد المنتج", ok: !!d.itemId });
  if (d.section === "variant") c.push({ id: "variant", label: "تحديد المتغير", ok: !!d.variantId });
  if (d.section === "customer") c.push({ id: "customer", label: "وجود عميل مرتبط بالمحادثة", ok: !!d.customerId });
  if (d.section === "general" || d.section === "order") c.push({ id: "title", label: "عنوان المعلومة", ok: d.title.trim().length >= 3 });
  c.push({ id: "conflict", label: "حل التعارض مع المعلومة الحالية", ok: !d.conflictPending });
  return c;
}
export const canApprove = (d: ApprovalDraft) => approvalChecks(d).every((x) => x.ok);

export interface KnowledgeEntry { id: string; title: string; body: string; updatedAt: string }
export interface KnowledgeConflict { a: KnowledgeEntry; b: KnowledgeEntry; reason: string }
