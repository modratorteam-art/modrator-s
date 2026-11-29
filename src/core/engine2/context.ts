import { parseAttachments, type Attachment } from '@/core/media';

type Source = { message: string; context: string; attachments: Attachment[]; context_attachments: Attachment[] };
export type SourceProjection = 'full' | 'routing';
/**
 * Meaning projection of the conversation for AI stages (file paths never leave the engine here).
 * - 'full' (stages 1, 8, 11): lossless — every distinct image meaning/audio transcript stays; only exact duplicates become references.
 * - 'routing' (stages 6, 9): same, except pictures the STORE itself sent in turns older than its latest reply become a short
 *   marker. Their facts already live in the catalog/cards the stage reads; customer media and the store's latest turn always keep
 *   their full meaning, because the customer may be pointing at them. No relevance guessing on customer content.
 */
export function compactSource(source: Source, projection: SourceProjection = 'full') {
  const seen = new Map<string, string>();
  let briefed = 0;
  const brief = new Set<string>();
  const media = (attachments: Attachment[], storeOlder = false) => attachments.map(a => {
    const understood = a.understood?.trim() || 'غير مفهوم';
    // Deduplicate only identical file + kind + meaning, never different images with a similar description.
    const key = JSON.stringify([a.path, a.kind, a.mime, understood]);
    const prior = seen.get(key);
    if (prior) return { media_ref: prior };
    if (storeOlder || brief.has(a.path)) { briefed++; brief.add(a.path); return { kind: a.kind, sent_by: 'store', note: 'مرفق أرسله المتجر في رد أقدم؛ محتواه من الكتالوج أو البطاقات' }; }
    const id = `media_${seen.size + 1}`;
    seen.set(key, id);
    return { media_id: id, kind: a.kind, mime: a.mime, understood };
  });
  const prepared = new Map(source.context_attachments.map(a => [a.path, a]));
  let context = source.context;
  let structured = false;
  try {
    const history: unknown = JSON.parse(context);
    if (Array.isArray(history) && history.every(m => m && typeof m === 'object' && !Array.isArray(m) && typeof m['body'] === 'string')) {
      const rows = history as Record<string, unknown>[];
      // The store's latest turn = the trailing run of outbound messages after the last customer message in history.
      let lastInbound = -1;
      rows.forEach((m, i) => { if (m['direction'] !== 'outbound') lastInbound = i; });
      const hasLatestTurn = lastInbound < rows.length - 1;
      // If history ends with a customer message, the store turn right before it is the latest one.
      let turnStart = lastInbound + 1;
      if (!hasLatestTurn) { let i = lastInbound; while (i >= 0 && rows[i]!['direction'] !== 'outbound') i--; let j = i; while (j >= 0 && rows[j]!['direction'] === 'outbound') j--; turnStart = j + 1; }
      // A file the customer sent, or the store re-sent in its latest turn, is never hidden behind a marker.
      const older = (m: Record<string, unknown>, i: number) => projection === 'routing' && m['direction'] === 'outbound' && i < turnStart;
      const keepFull = new Set([...source.attachments.map(a => a.path), ...rows.filter((m, i) => !older(m, i)).flatMap(m => parseAttachments(m['attachments']).map(a => a.path))]);
      context = JSON.stringify(rows.map((m, i) => ({
        id: m['id'], direction: m['direction'], body: m['body'],
        attachments: parseAttachments(m['attachments']).map(a => prepared.get(a.path) ?? a).flatMap(a => media([a], older(m, i) && !keepFull.has(a.path))),
      })));
      structured = true;
    }
  } catch { /* Non-JSON context is preserved verbatim; its relevance cannot be decided in code. */ }
  const current = media(source.attachments);
  const contextAttachments = media(source.context_attachments);
  return {
    message: source.message, context, attachments: current,
    context_attachments: contextAttachments,
    context_projection: { lossless: briefed === 0, structured_history: structured, ...(briefed ? { store_media_briefed: briefed } : {}) },
  };
}
