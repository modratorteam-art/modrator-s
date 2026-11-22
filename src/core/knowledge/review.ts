// Automatic review of held replies before the owner is disturbed (pure, tested).
// The AI only judges; the server verifies ids/sources and decides what happens. Only "needs_owner" opens a topic.
import { isKnowledgeGap, validateNeeds, heldDraftTopic, type KnowledgeIndex, type Need, type OperationalTopic } from "./index";

export type ReviewDecision = "resolved" | "needs_owner" | "needs_customer" | "needs_human" | "uncertain";
export const REVIEW_DECISIONS: ReviewDecision[] = ["resolved", "needs_owner", "needs_customer", "needs_human", "uncertain"];
export const MAX_REVIEW_ROUNDS = 3;
export const MAX_REVIEW_ATTEMPTS = 3;

export interface ReviewCase {
  draftId: string; reason: string | null; question: string; itemName: string | null;
  /** A reply (manual or automatic) reached the customer after the draft was held. */
  answeredAfter: boolean;
}
export interface ReviewResult {
  decision: ReviewDecision; customer_need: string; why: string; missing: string;
  checked: string[]; evidence: string[]; owner_question: string; by: "rules" | "ai";
}

const s = (v: unknown, n = 400) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const base = (c: ReviewCase, decision: ReviewDecision, why: string): ReviewResult =>
  ({ decision, customer_need: c.question.slice(0, 300), why, missing: "", checked: [], evidence: [], owner_question: "", by: "rules" });

/** Deterministic checks that settle a case without any AI call. */
export function preReview(c: ReviewCase): ReviewResult | null {
  if (!isKnowledgeGap(c.reason)) return base(c, "needs_human", "سبب التعليق تشغيلي أو سلوكي وليس نقص معلومة");
  if (c.answeredAfter) return base(c, "resolved", "تم الرد على العميل بعد التعليق");
  if (!c.question.trim()) return base(c, "uncertain", "لا توجد رسالة عميل واضحة للمراجعة");
  return null;
}

export type ReviewStep = { kind: "needs"; needs: unknown } | { kind: "decision"; raw: Record<string, unknown> } | { kind: "invalid" };
export function parseReviewStep(raw: unknown): ReviewStep {
  const o = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!o) return { kind: "invalid" };
  if (typeof o["decision"] === "string") return { kind: "decision", raw: o };
  if (Array.isArray(o["needed_sources"])) return { kind: "needs", needs: o["needed_sources"] };
  return { kind: "invalid" };
}

/** Validates the AI's verdict against what was actually retrieved. Anything unproven becomes "uncertain". */
export function validateReviewDecision(raw: Record<string, unknown>, retrievedIds: string[]): ReviewResult {
  const d = raw["decision"] as ReviewDecision;
  const r: ReviewResult = {
    decision: REVIEW_DECISIONS.includes(d) ? d : "uncertain",
    customer_need: s(raw["customer_need"], 300), why: s(raw["why"]), missing: s(raw["missing"]),
    checked: ids(raw["checked"]).filter((x) => retrievedIds.includes(x)),
    evidence: ids(raw["evidence"]).filter((x) => retrievedIds.includes(x)),
    owner_question: s(raw["owner_question"], 500), by: "ai",
  };
  if (!REVIEW_DECISIONS.includes(d)) r.why = "قرار غير معروف من المراجعة";
  // "resolved" must cite a real retrieved source; otherwise nothing proves the data exists.
  if (r.decision === "resolved" && !r.evidence.length) return { ...r, decision: "uncertain", why: "المراجعة قالت إن المعلومة موجودة بدون مصدر مثبت" };
  // "needs_owner" must say exactly what is missing and what to ask.
  if (r.decision === "needs_owner" && (!r.missing || !r.owner_question)) return { ...r, decision: "uncertain", why: "المراجعة لم تحدد المعلومة الناقصة بدقة" };
  return r;
}

export interface StepIO { step: (input: unknown) => Promise<unknown>; fetch: (n: Need) => Promise<Record<string, unknown> | null> }
/** Two-stage loop: index → requested ids only → verified decision. Final round must decide. */
export async function runReview(c: ReviewCase, context: Record<string, unknown>, index: KnowledgeIndex, io: StepIO): Promise<ReviewResult> {
  const pre = preReview(c);
  if (pre) return pre;
  const retrieved: { source_type: string; source_id: string; data: Record<string, unknown> }[] = [];
  const rejected: string[] = [];
  for (let round = 1; round <= MAX_REVIEW_ROUNDS; round++) {
    const st = parseReviewStep(await io.step({ ...context, customer_question: c.question, hold_reason: c.reason, item: c.itemName, index, retrieved, rejected, round, final_round: round === MAX_REVIEW_ROUNDS }));
    if (st.kind === "decision") return validateReviewDecision(st.raw, retrieved.map((x) => x.source_id));
    if (st.kind === "invalid") break;
    const v = validateNeeds(st.needs, index);
    rejected.push(...v.rejected);
    for (const n of v.accepted) {
      if (retrieved.some((x) => x.source_id === n.source_id)) continue;
      const row = await io.fetch(n);
      if (!row) continue;
      const data: Record<string, unknown> = Object.fromEntries(n.fields.filter((f) => f in row).map((f) => [f, row[f]]));
      // Prices often live on the item's options (retail/wholesale): always carry them with the item.
      if (row["price_options"]) { data["price"] = row["price"]; data["price_options"] = row["price_options"]; }
      retrieved.push({ source_type: n.source_type, source_id: n.source_id, data });
    }
  }
  return { ...base(c, "uncertain", "المراجعة لم تصل لقرار واضح"), by: "ai" };
}

/** What the server does for each verdict. Only needs_owner reaches the owner. */
export function reviewAction(d: ReviewDecision): { openTopic: boolean; label: string } {
  switch (d) {
    case "needs_owner": return { openTopic: true, label: "يحتاج معلومة من صاحب المتجر" };
    case "resolved": return { openTopic: false, label: "المعلومة موجودة أو تم الرد" };
    case "needs_customer": return { openTopic: false, label: "يحتاج توضيح من العميل" };
    case "needs_human": return { openTopic: false, label: "يحتاج تدخل موظف" };
    default: return { openTopic: false, label: "غير مؤكد — المسودة تبقى معلقة" };
  }
}

/** Claim rule for idempotency: a draft is reviewed once; only failed attempts below the cap are retried. */
export function shouldReview(existing: { status: string; attempts: number } | null): boolean {
  if (!existing) return true;
  return existing.status === "retry" && existing.attempts < MAX_REVIEW_ATTEMPTS;
}
export function afterFailure(attempts: number): { status: "retry" | "closed"; decision: ReviewDecision | null } {
  return attempts >= MAX_REVIEW_ATTEMPTS ? { status: "closed", decision: "uncertain" } : { status: "retry", decision: null };
}

/** Owner topic with a diagnostic report instead of a fixed template. */
export function reviewTopic(c: ReviewCase, r: ReviewResult): OperationalTopic {
  const t = heldDraftTopic({ id: c.draftId, question: c.question, reason: c.reason, itemName: c.itemName });
  const need = r.customer_need || c.question.slice(0, 300);
  return {
    ...t,
    title: `معلومة ناقصة: ${(r.missing || need).slice(0, 60)}`,
    question: [
      `العميل كان عايز: «${need}»${c.itemName ? ` (المنتج: «${c.itemName}»)` : ""}.`,
      `الرد اتوقف لأن: ${r.why || c.reason || "مفيش معلومة مؤكدة"}.`,
      `راجعت ${r.checked.length ? `${r.checked.length} من بيانات المتجر` : "بيانات المتجر"} وما لقيتش: ${r.missing}.`,
      r.owner_question,
    ].join("\n"),
    context: { ...t.context, review: r },
  };
}
