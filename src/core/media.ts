// Pure helpers for message attachments (images + voice notes). No I/O.
export type MediaKind = "image" | "audio";

export interface Attachment {
  kind: MediaKind;
  /** Path inside the private `chat-media` bucket: `<workspace_id>/<conversation_id>/<file>`. */
  path: string;
  mime: string;
  /** What the system understood: image description or voice transcript. */
  understood?: string | null;
}

export const MAX_MEDIA_BYTES = 16 * 1024 * 1024;

export function kindOf(mime: string): MediaKind | null {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/") || mime.startsWith("video/webm")) return "audio";
  return null;
}

export function parseAttachments(v: unknown): Attachment[] {
  if (!Array.isArray(v)) return [];
  return v.filter((a) => a && typeof a === "object" && typeof a.path === "string" && (a.kind === "image" || a.kind === "audio")) as Attachment[];
}

/** Text the engines read for a message: typed text plus what was understood from each attachment. */
export function mediaText(body: string, atts: Attachment[]): string {
  const parts = [body.trim()];
  for (const a of atts) {
    const u = a.understood?.trim();
    if (a.kind === "audio") parts.push(u ? `[رسالة صوتية من العميل: ${u}]` : "[رسالة صوتية لم يمكن فهمها]");
    else parts.push(u ? `[صورة من العميل: ${u}]` : "[صورة لم يمكن فهمها]");
  }
  return parts.filter(Boolean).join("\n");
}

/** Owner (assistant chat) version: same idea, labelled as the owner's own explanation/data. */
export function ownerMediaText(body: string, atts: Attachment[]): string {
  const parts = [body.trim()];
  for (const a of atts) {
    const u = a.understood?.trim();
    if (a.kind === "audio") parts.push(u ? `[رسالة صوتية من صاحب المتجر: ${u}]` : "[رسالة صوتية لم يمكن فهمها]");
    else parts.push(u ? `[صورة من صاحب المتجر: ${u}]` : "[صورة لم يمكن فهمها]");
  }
  return parts.filter(Boolean).join("\n");
}
