export type ReplyEngine = 'legacy' | 'engine2';
export type ActiveReplyEngine = ReplyEngine | 'off';
export interface EngineSelection { active_reply_engine: string; reply_engine_revision: string }
export class EngineChangedError extends Error {
  constructor() { super('توقف التشغيل لأن المحرك أغلق أو تغيّر أثناء المعالجة'); this.name = 'EngineChangedError'; }
}
export function selectedEngine(value: string | null | undefined): ActiveReplyEngine {
  if (value === null || value === undefined) return 'legacy';
  return value === 'legacy' || value === 'engine2' ? value : 'off';
}
export function nextEngine(current: ActiveReplyEngine, engine: ReplyEngine, enabled: boolean): ActiveReplyEngine {
  return enabled ? engine : current === engine ? 'off' : current;
}
export function selectionMatches(current: EngineSelection | null, engine: ReplyEngine, revision: string | null): boolean {
  return selectedEngine(current?.active_reply_engine) === engine && (revision === null ? current === null : current?.reply_engine_revision === revision);
}
export function draftSelectionMatches(origin: string, nodeId: string | null, sources: unknown, current: EngineSelection | null): boolean {
  if (origin !== 'engine') return true;
  const source = sources && typeof sources === 'object' && !Array.isArray(sources) ? sources as Record<string, unknown> : {};
  const engine = source['engine'] === 'engine2' || nodeId?.startsWith('engine2:') ? 'engine2' : source['engine'] === 'legacy' || nodeId?.startsWith('reply_engine') ? 'legacy' : null;
  if (!engine) return true;
  if (selectedEngine(current?.active_reply_engine) !== engine) return false;
  const revision = source['revision'];
  if (typeof revision === 'string') return current?.reply_engine_revision === revision;
  return engine === 'legacy';
}