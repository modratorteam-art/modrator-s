import { parseAttachments, type Attachment } from '@/core/media';

type Source = { message: string; context: string; attachments: Attachment[]; context_attachments: Attachment[] };
/** Lossless meaning projection. No relevance heuristic: every distinct image meaning/audio transcript stays. */
export function compactSource(source: Source) {
  const seen = new Map<string, string>();
  const media = (attachments: Attachment[]) => attachments.map(a => {
    const understood = a.understood?.trim() || 'غير مفهوم';
    // Deduplicate only identical file + kind + meaning, never different images with a similar description.
    const key = JSON.stringify([a.path, a.kind, a.mime, understood]);
    const prior = seen.get(key);
    if (prior) return { media_ref: prior };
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
      context = JSON.stringify(history.map((m: Record<string, unknown>) => ({
        id: m['id'], direction: m['direction'], body: m['body'],
        attachments: media(parseAttachments(m['attachments']).map(a => prepared.get(a.path) ?? a)),
      })));
      structured = true;
    }
  } catch { /* Non-JSON context is preserved verbatim; its relevance cannot be decided in code. */ }
  return {
    message: source.message, context, attachments: media(source.attachments),
    context_attachments: media(source.context_attachments),
    context_projection: { lossless: true, structured_history: structured },
  };
}