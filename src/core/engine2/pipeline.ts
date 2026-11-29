import { z } from 'zod';
import { describeAttachments } from './media';
import { DECISIONS, EXTRACTORS } from './architecture';
import type { Attachment } from '@/core/media';
import { MAX_REPLY_ATTEMPTS, ReplyAttemptsExhausted, attemptKey, classifyFailure, retryNotice, type FailureNote } from './recovery';
import { normalizeClassification, type ClassificationCondition } from './classification';
import { UNKNOWN, UnreadableOutput, canonical, normalizeFields, statusOf, type ExtractionStatus, type NormalizationReport } from './normalization';
import { customerRequest, informationIndexSchema, type InformationIndex } from './nomination';
import { enforceOrderDecision, orderFacts } from './order-readiness';
import { normalizeDecisionOutput } from './decision-normalization';
import { compactSource } from './context';
import { executionFacts, verifyExecution } from './execution';
export type ObjectData = Record<string, unknown>;
export interface Candidate { id: string; reason: string }
export interface Information { id: string; customer_trigger: string; reply_text: string; action_text?: string; trigger_attachments?: Attachment[]; reply_attachments?: Attachment[]; action_attachments?: Attachment[]; product?: { id: string; name: string } | null; conditions: { id: string; category: string; label: string; criterion?: string; attachments?: Attachment[] }[] }
export const decisionSchema = z.object({ summary: z.string(), decisions: z.array(z.object({
  decision: z.enum(DECISIONS), purpose: z.string(), action: z.string(), inputs: z.record(z.string(), z.unknown()),
  conditions: z.array(z.string()), missing_data: z.array(z.string()), expected_result: z.string(),
})).min(1) });
export type DecisionResult = z.infer<typeof decisionSchema>;
export type ActionDecision = DecisionResult['decisions'][number];
export interface Execution { executed_decision: string; execution_status: string; executed_action: string; execution_result: string; resulting_data: unknown; confirmed: boolean; failure_reason: string; next_step: string }
export interface PipelineDeps {
  trace<T>(stage: number, component: string, inputs: unknown, work: () => Promise<T>): Promise<T>;
  ai(component: string, input: unknown, format: unknown, attempt?: number): Promise<ObjectData>;
  read(component: string, aiTable: ObjectData): Promise<ObjectData>;
  index(): Promise<InformationIndex>;
  fetch(ids: string[]): Promise<Information[]>;
  execute(decision: ActionDecision, finalTable: ObjectData): Promise<Execution>;
  write(input: unknown, attempt?: number): Promise<string>;
  /** Validates the written reply (e.g. attachments); a throw triggers a retry from the decision stage. */
  compose?(text: string, approved: Information[]): Promise<{ text: string; attachments: Attachment[] }>;
  /** Errors that must stop immediately (e.g. engine switched off) return false. */
  retryable?(e: unknown): boolean;
}
type ExecutionSummary = { results: Execution[]; skipped: ActionDecision[]; status: string };
async function parallel<T>(jobs: Promise<T>[]): Promise<T[]> {
  const settled = await Promise.allSettled(jobs);
  const failed = settled.find(x => x.status === 'rejected');
  if (failed?.status === 'rejected') throw failed.reason;
  return settled.flatMap(x => x.status === 'fulfilled' ? [x.value] : []);
}
export interface Extraction { key: string; values: Record<string, string>; status: ExtractionStatus; attempts: number; raw?: unknown; report: NormalizationReport; reason?: string }
type Extractor = { key: string; outputs: string[] };
const emptyReport = (): NormalizationReport => ({ corrections: [], unknown_keys: [], missing: [], conflicts: [], rejected_values: [] });
/** Unreadable output (bad JSON / wrong shape) gets exactly one extra AI attempt; other errors propagate. */
const unreadable = (e: unknown) => e instanceof UnreadableOutput || (e instanceof Error && /رد غير صالح من مزود الذكاء الاصطناعي|JSON/i.test(e.message));
async function runExtractor(deps: PipelineDeps, c: Extractor, source: object, all: ClassificationCondition[]): Promise<Extraction> {
  const format = Object.fromEntries(c.outputs.map(k => [k, 'string']));
  const conditions = all.filter(x => x.category === c.key);
  const extractorInput = c.key === 'customer' || c.key === 'conversation' ? { ...source, classification_conditions: conditions } : source;
  for (let attempt = 1; ; attempt++) {
    try {
      const raw = await deps.ai(c.key, extractorInput, format, ...(attempt > 1 ? [attempt] : []));
      const { values, report } = normalizeFields(raw, c.outputs);
      const cls = normalizeClassification(c.key, values, conditions);
      report.rejected_values.push(...cls.rejected);
      return { key: c.key, values: cls.values, status: statusOf(report, c.outputs.length), attempts: attempt, raw, report };
    } catch (e) {
      if (attempt >= 2 || !unreadable(e)) throw e;
    }
  }
}
function failedExtraction(c: Extractor, e: unknown): Extraction {
  return { key: c.key, values: Object.fromEntries(c.outputs.map(k => [k, UNKNOWN])), status: 'failed', attempts: 0, report: { ...emptyReport(), missing: [...c.outputs] }, reason: e instanceof Error ? e.message : String(e) };
}
/** Identifiers are exact values: only surrounding spaces/quotes and letter case (UUIDs) are formatting. */
const idForm = (v: unknown) => typeof v === 'string' || typeof v === 'number' ? String(v).trim().replace(/^["'`«]+|["'`»]+$/g, '').trim().toLowerCase() : '';
export function validateCandidates(raw: unknown, index: { id: string; name?: string }[]): Candidate[] {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? (raw as Record<string, unknown>)['candidates'] : undefined;
  // No readable list at all is a real failure (cards cannot be known); one malformed entry is not.
  if (!Array.isArray(list)) throw new UnreadableOutput('مخرجات الترشيح لا تحتوي قائمة candidates');
  const byId = new Map(index.map(x => [idForm(x.id), x.id]));
  const byName = new Map<string, string[]>();
  for (const x of index) if (x.name) byName.set(canonical(x.name), [...(byName.get(canonical(x.name)) ?? []), x.id]);
  const out = new Map<string, Candidate>();
  for (const entry of list) {
    const o = typeof entry === 'string' ? { id: entry } : entry && typeof entry === 'object' && !Array.isArray(entry) ? entry as Record<string, unknown> : null;
    if (!o) continue;
    // Exact id first; else the card's own trigger name written whole (spacing/hamza differences only) and owned by one card.
    const named = typeof o['id'] === 'string' ? byName.get(canonical(o['id'])) : undefined;
    const id = byId.get(idForm(o['id'])) ?? (named?.length === 1 ? named[0] : undefined);
    // Product ids, invented ids and partial matches are dropped; [] is a valid answer.
    if (!id || out.has(id)) continue;
    const reason = typeof o['reason'] === 'string' && o['reason'].trim() ? o['reason'].trim() : 'لم يذكر AI سبب الترشيح';
    out.set(id, { id, reason });
  }
  return [...out.values()];
}
export function validateApproval(raw: unknown, infos: Information[]) {
  const status = z.preprocess(v => typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : v, z.enum(['matched', 'not_matched', 'unknown']));
  const text = z.preprocess(v => v == null ? '' : v, z.string());
  const schema = z.object({ id: z.string(), reason: text, conditions: z.array(z.object({ id: z.string(), status, reason: text })) });
  type Evaluation = z.infer<typeof schema>;
  const envelope = z.object({ evaluations: z.array(z.unknown()) }).safeParse(raw);
  // A card without conditions has nothing to check: nomination alone approves it.
  const free = infos.filter(info => info.conditions.length === 0);
  const freeEvaluations: Evaluation[] = free.map(info => ({ id: info.id, reason: 'بطاقة بدون ضوابط؛ معتمدة تلقائيًا', conditions: [] }));
  if (!envelope.success) return { evaluations: freeEvaluations, approved: free };
  const parsed = envelope.data.evaluations.flatMap(value => {
    const result = schema.safeParse(value);
    return result.success ? [result.data] : [];
  });
  const matchesConditions = (ev: Evaluation, info: Information) => {
    const ids = new Set(ev.conditions.map(c => c.id.trim()));
    return info.conditions.length > 0 && ev.conditions.length === info.conditions.length
      && ids.size === info.conditions.length && new Set(info.conditions.map(c => c.id)).size === info.conditions.length
      && info.conditions.every(c => ids.has(c.id));
  };
  const linked = new Map<string, Evaluation[]>();
  const link = (ev: Evaluation, info: Information) => linked.set(info.id, [...(linked.get(info.id) ?? []), { ...ev, id: info.id }]);
  // Identifiers are exact: condition matches never authorize repairing a foreign card id.
  for (const ev of parsed) {
    const direct = infos.find(info => idForm(ev.id) === idForm(info.id));
    if (direct) link(ev, direct);
  }
  const evaluations = infos.flatMap(info => {
    const matches = linked.get(info.id) ?? [];
    const ev = matches.length === 1 ? matches[0] : undefined;
    return ev && matchesConditions(ev, info) ? [ev] : [];
  });
  const approved = infos.filter(info => free.includes(info) || evaluations.some(ev => ev.id === info.id && ev.conditions.every(c => c.status === 'matched')));
  return { evaluations: [...evaluations, ...freeEvaluations], approved };
}
export async function runPipeline(deps: PipelineDeps, input: { system?: string; message: string; context: string; style: unknown; attachments?: Attachment[]; context_attachments?: Attachment[]; classification_conditions?: ClassificationCondition[] }) {
  const source = { message: input.message, context: input.context, attachments: input.attachments ?? [], context_attachments: input.context_attachments ?? [] };
  // AI transport: meanings only (no file paths, no duplicated envelopes); the authoritative source stays untouched.
  const fullSource = compactSource(source);
  const extracted = await deps.trace(1, 'stage', source, async () => {
    // Each extractor is isolated: one failure marks only its own fields unavailable; the others keep their results.
    const settled = await Promise.allSettled(EXTRACTORS.map(c => deps.trace(1, c.key, { source: 'stage input' }, () => runExtractor(deps, c, fullSource, input.classification_conditions ?? []))));
    const results = settled.map((x, i) => x.status === 'fulfilled' ? x.value : failedExtraction(EXTRACTORS[i]!, x.reason));
    const fatal = settled.find((x): x is PromiseRejectedResult => x.status === 'rejected' && !!deps.retryable && !deps.retryable(x.reason));
    if (fatal) throw fatal.reason;
    // Every extractor failing is a real technical failure, never a silent empty success.
    if (settled.every(x => x.status === 'rejected')) throw (settled[0] as PromiseRejectedResult).reason;
    return results;
  });
  const issues = extracted.filter(x => x.status !== 'ok').map(x => ({ extractor: x.key, status: x.status, reason: x.reason ?? null, missing: x.report.missing, conflicts: x.report.conflicts, rejected_values: x.report.rejected_values }));
  const aiTable = await deps.trace(2, 'stage', extracted, () => deps.trace(2, 'merge_ai', extracted, async () => Object.fromEntries(extracted.map(x => [x.key, x.values]))));
  const keys = ['product_records', 'customer_records'];
  const reads = await deps.trace(3, 'stage', aiTable, () => parallel(keys.map(key => deps.trace(3, key, aiTable, async () => ({ key, values: await deps.read(key, aiTable) })))));
  const codeTable = await deps.trace(4, 'stage', reads, () => deps.trace(4, 'merge_code', reads, async () => Object.fromEntries(reads.map(x => [x.key, x.values]))));
  const merged = { ai_table: aiTable, code_table: codeTable, source, ...(issues.some(x => x.status === 'failed' || x.status === 'partial') ? { extraction_issues: issues.filter(x => x.status === 'failed' || x.status === 'partial') } : {}) };
  const finalTable = await deps.trace(5, 'stage', merged, () => deps.trace(5, 'merge_final', merged, async () => merged));
  // Preserve the authoritative table; only AI transport removes duplicated envelopes and file paths.
  // The sendable picture list is handed to stage 11 only; products keep their own «الصور» for every stage.
  const codeForAi = Object.fromEntries(Object.entries(codeTable).map(([k, v]) => {
    if (k !== 'product_records' || !v || typeof v !== 'object' || Array.isArray(v)) return [k, v];
    const { eligible_product_attachments: _sendable, ...rest } = v as ObjectData;
    return [k, rest];
  }));
  const aiFinalTable = { ...finalTable, code_table: codeForAi, source: fullSource };
  // Stages 6 and 9 route and decide: older store-sent pictures become a marker, customer media stay complete.
  const routingTable = { ...aiFinalTable, source: compactSource(source, 'routing') };
  const candidates = await deps.trace(6, 'stage', { finalTable }, async () => {
    const index = await deps.trace(6, 'information_index', {}, async () => informationIndexSchema.parse(await deps.index()));
    const nominationInput = { finalTable: routingTable, customer_request: customerRequest(routingTable), index };
    return deps.trace(6, 'nominate', nominationInput, async () => {
      // An unreadable answer gets exactly one more attempt; malformed single entries are isolated in validateCandidates.
      for (let attempt = 1; ; attempt++) {
        try { return validateCandidates(await deps.ai('nominate', nominationInput, { candidates: [{ id: '', reason: '' }] }, ...(attempt > 1 ? [attempt] : [])), index); }
        catch (e) { if (attempt >= 2 || !unreadable(e)) throw e; }
      }
    });
  });
  const information = await deps.trace(7, 'stage', { candidates }, async () => {
    const rows = await deps.trace(7, 'fetch_candidates', { candidates }, () => deps.fetch(candidates.map(x => x.id)));
    if (rows.length !== candidates.length || rows.some(x => !candidates.some(c => c.id === x.id))) throw new Error('بطاقة مرشحة لم تعد متاحة');
    return rows;
  });
  const approval = await deps.trace(8, 'stage', { finalTable, information }, async () => {
    // Cards without conditions are approved by code; only cards with their own conditions go to AI, each judged on its own list.
    const conditioned = information.filter(info => info.conditions.length > 0);
    if (!conditioned.length) return validateApproval(null, information);
    try {
      return await deps.trace(8, 'approve', { finalTable: aiFinalTable, information: conditioned }, async () => validateApproval(await deps.ai('approve', { finalTable: aiFinalTable, information: conditioned }, { evaluations: [{ id: '', reason: '', conditions: [{ id: '', status: 'matched | not_matched | unknown', reason: '' }] }] }), information));
    } catch (e) {
      if (deps.retryable && !deps.retryable(e)) throw e;
      // Only approval is optional; later stage guards still enforce engine revision and permissions.
      return validateApproval(null, information);
    }
  });
  const notes: FailureNote[] = [];
  let priorExecution: { decision: DecisionResult; execution: ExecutionSummary } | null = null;
  for (let attempt = 1; ; attempt++) {
    const k = (c: string) => attemptKey(c, attempt);
    const retry = retryNotice(notes);
    const extra = retry ? { retry } : {};
    let stage = 9;
    try {
      // An action that already ran is never repeated; a retry then only rewrites the reply.
      const { decision, execution } = priorExecution ?? await (async () => {
        const needsClarification = candidates.length > 0 && approval.approved.length === 0;
        const selection = { candidates, evaluations: approval.evaluations, needs_clarification: needsClarification, unevaluated_card_ids: information.filter(c => c.conditions.length && !approval.evaluations.some(e => e.id === c.id)).map(c => c.id) };
        const decisionInput = { finalTable: routingTable, approved: approval.approved, selection, ...extra };
        const decision = await deps.trace(9, k('stage'), decisionInput, () => deps.trace(9, k('decide'), decisionInput, async () => {
          const raw = await deps.ai('decide', decisionInput, { summary: '', decisions: [{ decision: DECISIONS[0], purpose: '', action: '', inputs: {}, conditions: [], missing_data: [], expected_result: '' }] }, ...(attempt > 1 ? [attempt] : []));
          const normalized = await deps.trace(9, k('normalize_decision'), raw, async () => normalizeDecisionOutput(raw));
          const parsed = enforceOrderDecision(decisionSchema.parse(normalized.value), orderFacts(finalTable), input.system ?? '');
          // All nominations rejected: no answer/action may be inferred from a rejected card.
          const decisionIssues = normalized.issues.filter(x => x.kind !== 'corrected');
          if (!needsClarification) return { ...parsed, ...(decisionIssues.length ? { issues: decisionIssues } : {}) };
          return { summary: 'لم تنطبق ضوابط المعلومات المرشحة؛ يلزم توضيح طلب العميل', decisions: [{ decision: 'طلب توضيح' as const, purpose: 'تحديد المطلوب أو بيانات انطباق الضوابط قبل الإجابة', action: '', inputs: {}, conditions: [], missing_data: ['توضيح طلب العميل أو البيانات اللازمة لانطباق ضوابط المعلومة'], expected_result: 'سؤال توضيحي للعميل دون استخدام المعلومات المرفوضة أو تنفيذ إجراء' }] };
        }));
        stage = 10;
        const execution = await deps.trace(10, k('stage'), { decision, finalTable }, async () => {
          const results: Execution[] = [];
          for (const [i, d] of decision.decisions.entries()) {
            const result = await deps.trace(10, k(`decision_${i + 1}`), { decision: d, finalTable }, async () => {
              try { return verifyExecution(await deps.execute(d, finalTable)); }
              catch (e) {
                if (deps.retryable && !deps.retryable(e)) throw e;
                // An exception may follow a committed write. Never automatically replay that action.
                return { executed_decision: d.decision, executed_action: d.action || 'لا يوجد', execution_status: 'فشل', execution_result: 'لم يتأكد اكتمال التنفيذ؛ لا إعادة تلقائية للإجراء', resulting_data: {}, confirmed: false, failure_reason: e instanceof Error ? e.message : String(e), next_step: 'تصعيد' };
              }
            });
            results.push(result);
            if (result.execution_status !== 'نجح') break;
          }
          return { results, skipped: decision.decisions.slice(results.length), status: results.every(x => x.execution_status === 'نجح') ? 'نجح' : results.some(x => x.execution_status === 'نجح') ? 'جزئي' : results[0]?.execution_status ?? 'متوقف' };
        });
        if (execution.results.some(x => x.executed_action !== 'لا يوجد')) priorExecution = { decision, execution };
        return { decision, execution };
      })();
      stage = 11;
      // Stage 11 gets attachment meanings only; sendable paths are limited to approved reply_attachments and catalog pictures.
      const safeSource = fullSource;
      const safeApproved = approval.approved.map(({ trigger_attachments, action_attachments, conditions, ...info }) => ({ ...info, trigger_attachments: describeAttachments(trigger_attachments), action_attachments: describeAttachments(action_attachments), conditions: conditions.map(c => ({ ...c, attachments: describeAttachments(c.attachments) })) }));
      // The conversation is passed once (top level); execution_facts is the code-built receipt of what really happened.
      const writeInput = { ...safeSource, finalTable: { ai_table: aiTable, code_table: codeForAi, ...('extraction_issues' in finalTable ? { extraction_issues: finalTable.extraction_issues } : {}) }, approved: safeApproved, decision, execution, execution_facts: executionFacts(execution), style: input.style, ...extra };
      const finalReply = await deps.trace(11, k('stage'), writeInput, async () => {
        const text = await deps.trace(11, k('write'), writeInput, () => deps.write(writeInput, ...(attempt > 1 ? [attempt] : [])));
        if (!text.trim()) throw new Error('لم تصل صياغة الرد النهائي');
        return text.trim();
      });
      const reply = deps.compose ? await deps.trace(11, k('compose_media'), { reply: finalReply }, () => deps.compose!(finalReply, approval.approved)) : null;
      return { finalReply, reply, finalTable, approval, decision, execution, attempts: notes };
    } catch (e) {
      if (deps.retryable && !deps.retryable(e)) throw e;
      const message = e instanceof Error ? e.message : String(e);
      notes.push({ attempt, stage, component: k('stage'), ...classifyFailure(message) });
      if (attempt >= MAX_REPLY_ATTEMPTS) throw new ReplyAttemptsExhausted(notes);
    }
  }
}
