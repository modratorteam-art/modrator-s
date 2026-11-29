import { z } from 'zod';
import { DECISIONS, EXTRACTORS } from './architecture';
import type { Attachment } from '@/core/media';
import { MAX_REPLY_ATTEMPTS, ReplyAttemptsExhausted, attemptKey, classifyFailure, retryNotice, type FailureNote } from './recovery';
import { validateClassification, type ClassificationCondition } from './classification';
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
  index(): Promise<{ id: string; name: string }[]>;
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
export function validateCandidates(raw: unknown, index: { id: string }[]): Candidate[] {
  const parsed = z.object({ candidates: z.array(z.object({ id: z.string(), reason: z.string().min(1) })) }).parse(raw);
  const known = new Set(index.map(x => x.id));
  if (parsed.candidates.some(c => !known.has(c.id))) throw new Error('ترشيح معرف غير موجود في الفهرس');
  return [...new Map(parsed.candidates.map(c => [c.id, c])).values()];
}
export function validateApproval(raw: unknown, infos: Information[]) {
  const schema = z.object({ id: z.string(), reason: z.string(), conditions: z.array(z.object({ id: z.string(), status: z.enum(['matched', 'not_matched', 'unknown']), reason: z.string() })) });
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
    const ids = new Set(ev.conditions.map(c => c.id));
    return info.conditions.length > 0 && ev.conditions.length === info.conditions.length
      && ids.size === info.conditions.length && new Set(info.conditions.map(c => c.id)).size === info.conditions.length
      && info.conditions.every(c => ids.has(c.id));
  };
  const linked = new Map<string, Evaluation[]>();
  const link = (ev: Evaluation, info: Information) => linked.set(info.id, [...(linked.get(info.id) ?? []), { ...ev, id: info.id }]);
  // Reserve direct matches first so a repaired id cannot steal another card's evaluation.
  for (const ev of parsed) {
    const direct = infos.find(info => ev.id === info.id);
    if (direct) link(ev, direct);
  }
  for (const ev of parsed) {
    if (infos.some(info => ev.id === info.id)) continue;
    const single = infos.length === 1 && envelope.data.evaluations.length === 1 ? infos[0] : undefined;
    const candidates = single ? [single] : infos.filter(info => !linked.has(info.id) && matchesConditions(ev, info));
    const match = candidates.length === 1 ? candidates[0] : undefined;
    if (match) link(ev, match);
  }
  const evaluations = infos.flatMap(info => {
    const matches = linked.get(info.id) ?? [];
    const ev = matches.length === 1 ? matches[0] : undefined;
    return ev && matchesConditions(ev, info) ? [ev] : [];
  });
  const approved = infos.filter(info => free.includes(info) || evaluations.some(ev => ev.id === info.id && ev.conditions.every(c => c.status === 'matched')));
  return { evaluations: [...evaluations, ...freeEvaluations], approved };
}
export async function runPipeline(deps: PipelineDeps, input: { message: string; context: string; style: unknown; attachments?: Attachment[]; context_attachments?: Attachment[]; classification_conditions?: ClassificationCondition[] }) {
  const source = { message: input.message, context: input.context, attachments: input.attachments ?? [], context_attachments: input.context_attachments ?? [] };
  const extracted = await deps.trace(1, 'stage', source, () => parallel(EXTRACTORS.map(c => deps.trace(1, c.key, source, async () => {
    const format = Object.fromEntries(c.outputs.map(k => [k, 'string']));
    const conditions = (input.classification_conditions ?? []).filter(x => x.category === c.key);
    const extractorInput = c.key === 'customer' || c.key === 'conversation' ? { ...source, classification_conditions: conditions } : source;
    const raw = await deps.ai(c.key, extractorInput, format);
    const values = z.object(Object.fromEntries(c.outputs.map(k => [k, z.string()]))).parse(raw);
    return { key: c.key, values: validateClassification(c.key, values, conditions) };
  }))));
  const aiTable = await deps.trace(2, 'stage', extracted, () => deps.trace(2, 'merge_ai', extracted, async () => Object.fromEntries(extracted.map(x => [x.key, x.values]))));
  const keys = ['product_records', 'customer_records'];
  const reads = await deps.trace(3, 'stage', aiTable, () => parallel(keys.map(key => deps.trace(3, key, aiTable, async () => ({ key, values: await deps.read(key, aiTable) })))));
  const codeTable = await deps.trace(4, 'stage', reads, () => deps.trace(4, 'merge_code', reads, async () => Object.fromEntries(reads.map(x => [x.key, x.values]))));
  const finalTable = await deps.trace(5, 'stage', { ai_table: aiTable, code_table: codeTable, source }, () => deps.trace(5, 'merge_final', { ai_table: aiTable, code_table: codeTable, source }, async () => ({ ai_table: aiTable, code_table: codeTable, source })));
  const candidates = await deps.trace(6, 'stage', { finalTable }, async () => {
    const index = await deps.trace(6, 'information_index', {}, async () => z.array(z.object({ id: z.string(), name: z.string() })).parse(await deps.index()));
    return deps.trace(6, 'nominate', { finalTable, index }, async () => validateCandidates(await deps.ai('nominate', { finalTable, index }, { candidates: [{ id: '', reason: '' }] }), index));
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
      return await deps.trace(8, 'approve', { finalTable, information: conditioned }, async () => validateApproval(await deps.ai('approve', { finalTable, information: conditioned }, { evaluations: [{ id: '', reason: '', conditions: [{ id: '', status: 'matched | not_matched | unknown', reason: '' }] }] }), information));
    } catch {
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
        const decision = await deps.trace(9, k('stage'), { finalTable, approved: approval.approved, ...extra }, () => deps.trace(9, k('decide'), { finalTable, approved: approval.approved, ...extra }, async () => decisionSchema.parse(await deps.ai('decide', { finalTable, approved: approval.approved, ...extra }, { summary: '', decisions: [{ decision: DECISIONS[0], purpose: '', action: '', inputs: {}, conditions: [], missing_data: [], expected_result: '' }] }, ...(attempt > 1 ? [attempt] : [])))));
        stage = 10;
        const execution = await deps.trace(10, k('stage'), { decision, finalTable }, async () => {
          const results: Execution[] = [];
          for (const [i, d] of decision.decisions.entries()) {
            const result = await deps.trace(10, k(`decision_${i + 1}`), { decision: d, finalTable }, () => deps.execute(d, finalTable));
            results.push(result);
            if (result.execution_status !== 'نجح') break;
          }
          return { results, skipped: decision.decisions.slice(results.length), status: results.every(x => x.execution_status === 'نجح') ? 'نجح' : results.some(x => x.execution_status === 'نجح') ? 'جزئي' : results[0]?.execution_status ?? 'متوقف' };
        });
        if (execution.results.some(x => x.executed_action !== 'لا يوجد')) priorExecution = { decision, execution };
        return { decision, execution };
      })();
      stage = 11;
      const writeInput = { ...source, finalTable, approved: approval.approved, decision, execution, style: input.style, ...extra };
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
