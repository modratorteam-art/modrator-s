import { z } from 'zod';
import { DECISIONS, EXTRACTORS } from './architecture';
import type { Attachment } from '@/core/media';
import { validateClassification, type ClassificationCondition } from './classification';
export type ObjectData = Record<string, unknown>;
export interface Candidate { id: string; reason: string }
export interface Information { id: string; customer_trigger: string; reply_text: string; action_text?: string; trigger_attachments?: Attachment[]; reply_attachments?: Attachment[]; action_attachments?: Attachment[]; conditions: { id: string; category: string; label: string; criterion?: string; attachments?: Attachment[] }[] }
export const decisionSchema = z.object({ summary: z.string(), decisions: z.array(z.object({
  decision: z.enum(DECISIONS), purpose: z.string(), action: z.string(), inputs: z.record(z.string(), z.unknown()),
  conditions: z.array(z.string()), missing_data: z.array(z.string()), expected_result: z.string(),
})).min(1) });
export type DecisionResult = z.infer<typeof decisionSchema>;
export type ActionDecision = DecisionResult['decisions'][number];
export interface Execution { executed_decision: string; execution_status: string; executed_action: string; execution_result: string; resulting_data: unknown; confirmed: boolean; failure_reason: string; next_step: string }
export interface PipelineDeps {
  trace<T>(stage: number, component: string, inputs: unknown, work: () => Promise<T>): Promise<T>;
  ai(component: string, input: unknown, format: unknown): Promise<ObjectData>;
  read(component: string, aiTable: ObjectData): Promise<ObjectData>;
  index(): Promise<{ id: string; name: string }[]>;
  fetch(ids: string[]): Promise<Information[]>;
  execute(decision: ActionDecision, finalTable: ObjectData): Promise<Execution>;
  write(input: unknown): Promise<string>;
}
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
  const parsed = z.object({ evaluations: z.array(z.object({ id: z.string(), reason: z.string(), conditions: z.array(z.object({ id: z.string(), status: z.enum(['matched', 'not_matched', 'unknown']), reason: z.string() })) })) }).parse(raw);
  if (parsed.evaluations.length !== infos.length || new Set(parsed.evaluations.map(x => x.id)).size !== infos.length) throw new Error('تقييم البطاقات ناقص أو مكرر');
  const approved = infos.filter(info => {
    const ev = parsed.evaluations.find(x => x.id === info.id);
    if (!ev || !info.conditions.length || ev.conditions.length !== info.conditions.length || new Set(ev.conditions.map(x => x.id)).size !== info.conditions.length || ev.conditions.some(x => !info.conditions.some(c => c.id === x.id))) throw new Error('تقييم شروط البطاقة ناقص أو غير صالح');
    return ev.conditions.every(x => x.status === 'matched');
  });
  return { evaluations: parsed.evaluations, approved };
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
  const approval = await deps.trace(8, 'stage', { finalTable, information }, () => deps.trace(8, 'approve', { finalTable, information }, async () => validateApproval(await deps.ai('approve', { finalTable, information }, { evaluations: [{ id: '', reason: '', conditions: [{ id: '', status: 'matched | not_matched | unknown', reason: '' }] }] }), information)));
  const decision = await deps.trace(9, 'stage', { finalTable, approved: approval.approved }, () => deps.trace(9, 'decide', { finalTable, approved: approval.approved }, async () => decisionSchema.parse(await deps.ai('decide', { finalTable, approved: approval.approved }, { summary: '', decisions: [{ decision: DECISIONS[0], purpose: '', action: '', inputs: {}, conditions: [], missing_data: [], expected_result: '' }] }))));
  const execution = await deps.trace(10, 'stage', { decision, finalTable }, async () => {
    const results: Execution[] = [];
    for (const [i, d] of decision.decisions.entries()) {
      const result = await deps.trace(10, `decision_${i + 1}`, { decision: d, finalTable }, () => deps.execute(d, finalTable));
      results.push(result);
      if (result.execution_status !== 'نجح') break;
    }
    return { results, skipped: decision.decisions.slice(results.length), status: results.every(x => x.execution_status === 'نجح') ? 'نجح' : results.some(x => x.execution_status === 'نجح') ? 'جزئي' : results[0]?.execution_status ?? 'متوقف' };
  });
  const finalReply = await deps.trace(11, 'stage', { finalTable, approved: approval.approved, decision, execution, style: input.style }, async () => {
    const text = await deps.trace(11, 'write', { ...source, finalTable, approved: approval.approved, decision, execution, style: input.style }, () => deps.write({ ...source, finalTable, approved: approval.approved, decision, execution, style: input.style }));
    if (!text.trim()) throw new Error('لم تصل صياغة الرد النهائي');
    return text.trim();
  });
  return { finalReply, finalTable, approval, decision, execution };
}
