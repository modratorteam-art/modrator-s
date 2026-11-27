import { INFO_FIELDS, mutableUpdateChanges, resolveEntryReference, validateDecision, type Decision, type ExistingEntry, type InfoItem } from "./pipeline";

export interface ExecutionResult {
  index: number;
  decision: Decision;
  status: "success" | "failed" | "partial" | "stopped";
  action: string;
  result: string;
  data: unknown;
  verified: boolean;
  reason: string | null;
  next_step: string;
}

export interface ExecutionStore {
  read(id: string): Promise<ExistingEntry | null>;
  create(item: InfoItem): Promise<string>;
  update(old: ExistingEntry, changes: Decision["changes"]): Promise<void>;
  issue(kind: "conflict" | "review", item: InfoItem, old: ExistingEntry | null, details: string): Promise<string>;
  readIssue(id: string): Promise<{ kind: string; new_info: unknown; old_entry_id: string | null } | null>;
}

export async function executeDecision(d: Decision, item: InfoItem | undefined, related: ExistingEntry[], store: ExecutionStore): Promise<ExecutionResult> {
  const result: ExecutionResult = { index: d.index, decision: d, status: "stopped", action: "لم ينفذ", result: "", data: null, verified: false, reason: null, next_step: "مراجعة" };
  let wrote = false;
  try {
    const changes = mutableUpdateChanges(d.changes);
    const invalid = validateDecision({ ...d, changes }, item, related);
    if (invalid || !item) { result.reason = invalid ?? "المعلومة غير موجودة"; return result; }
    const old = resolveEntryReference(related, d.target_id);
    if (old) {
      const live = await store.read(old.id);
      if (!live || INFO_FIELDS.some((f) => live[f] !== old[f]) || live.updated_at !== old.updated_at) {
        result.reason = "تغيرت المعلومة القديمة بعد المطابقة؛ أعد المراجعة قبل التنفيذ";
        return result;
      }
    }
    if (d.kind === "conflict" || d.kind === "review") {
      const details = JSON.stringify({ reason: d.reason, match: d.match, old_info: old, proposed_changes: changes });
      const id = await store.issue(d.kind, item, old, details);
      wrote = true;
      result.action = d.kind === "conflict" ? "إنشاء بطاقة تعارض" : "إنشاء طلب مراجعة أو توضيح";
      const issue = await store.readIssue(id);
      result.data = { id, ...issue };
      const savedItem = issue?.new_info && typeof issue.new_info === "object" ? issue.new_info as Record<string, unknown> : null;
      result.verified = issue?.kind === d.kind && issue.old_entry_id === (old?.id ?? null) && !!savedItem && INFO_FIELDS.every((f) => savedItem[f] === item[f]);
      result.next_step = "مراجعة المستخدم";
    } else {
      let id: string;
      let expected: InfoItem;
      if (d.kind === "create") {
        id = await store.create(item); wrote = true; expected = item; result.action = "إنشاء معلومة جديدة";
      } else {
        if (!old) { result.reason = "لم توجد المعلومة القديمة"; return result; }
        id = old.id;
        expected = d.kind === "update" ? { ...old, ...changes } : old;
        if (d.kind === "update") { await store.update(old, changes); wrote = true; }
        result.action = d.kind === "update" ? "تحديث معلومة قديمة" : "تجاهل المعلومة الجديدة والإبقاء على القديمة";
      }
      const saved = await store.read(id);
      result.data = saved;
      result.verified = !!saved && INFO_FIELDS.every((f) => saved[f] === expected[f]);
      result.next_step = result.verified ? "لا يلزم إجراء" : "مراجعة النتيجة قبل إعادة المحاولة";
    }
    result.status = result.verified ? "success" : wrote ? "partial" : "failed";
    result.result = result.verified ? "تم التنفيذ والتحقق من النتيجة المحفوظة" : "لم تتأكد صحة النتيجة المحفوظة";
    if (!result.verified) result.reason = result.result;
  } catch (e) {
    result.status = wrote ? "partial" : "failed";
    result.reason = e instanceof Error ? e.message : String(e);
    result.next_step = wrote ? "مراجعة النتيجة قبل إعادة المحاولة" : "مراجعة أو إعادة المحاولة";
  }
  return result;
}

const resultEntryId = (result: ExecutionResult): string | null => {
  const data = result.data;
  return data && typeof data === "object" && !Array.isArray(data) && typeof (data as { id?: unknown }).id === "string"
    ? (data as { id: string }).id
    : null;
};

/**
 * Reprocessing keeps the origin active only when that same row was updated.
 * A verified replacement (new row or another updated row) deactivates the origin.
 */
export async function reconcileOriginStatus(execution: ExecutionResult[], originEntryId: string | undefined, store: ExecutionStore): Promise<ExistingEntry | null> {
  if (!originEntryId) return null;
  const successful = execution.filter((r) => r.status === "success" && r.verified);
  const updatedOrigin = successful.some((r) => r.decision.kind === "update" && resultEntryId(r) === originEntryId);
  const replacedOrigin = successful.some((r) => r.decision.kind === "create"
    || (r.decision.kind === "update" && resultEntryId(r) !== originEntryId));
  const status = updatedOrigin ? "active" : replacedOrigin ? "inactive" : null;
  if (!status) return null;
  const origin = await store.read(originEntryId);
  if (!origin) throw new Error("تعذر العثور على المعلومة الأصلية لتحديث حالتها");
  if (origin.status !== status) await store.update(origin, { status });
  const saved = await store.read(originEntryId);
  if (!saved || saved.status !== status) throw new Error("تم تنفيذ القرار لكن تعذر تأكيد حالة المعلومة الأصلية");
  for (const result of execution) if (resultEntryId(result) === originEntryId) result.data = saved;
  return saved;
}