// Pure rules for manual learning: approval activation checks and conflicts among already-approved answers.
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

const norm = (s: string) => s.toLowerCase().replace(/[؟?!.،,]/g, " ").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/\s+/g, " ").trim();
const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) ?? []).sort().join("|");

/** Approved answers to the same question that say different things. */
export function findKnowledgeConflicts(list: KnowledgeEntry[]): KnowledgeConflict[] {
  const out: KnowledgeConflict[] = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i]!, b = list[j]!;
    const ta = norm(a.title), tb = norm(b.title);
    if (ta.length < 3 || tb.length < 3) continue;
    const same = ta === tb || ta.includes(tb) || tb.includes(ta);
    if (!same || norm(a.body) === norm(b.body)) continue;
    const reason = nums(a.body) !== nums(b.body) ? "أرقام مختلفة لنفس السؤال" : "ردان مختلفان لنفس السؤال";
    out.push({ a, b, reason });
  }
  return out;
}
