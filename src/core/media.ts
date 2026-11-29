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

/**
 * Stored MIME for an inbound channel attachment. Meta labels voice notes with container types like
 * "video/mp4"; the channel's own type (audio) decides the kind, the container only maps to its audio twin.
 * Returns null for files that are neither an image nor a supported audio container (never accepted blindly).
 */
export function inboundMime(kind: MediaKind, mime: string | null | undefined): string | null {
  const m = (mime ?? "").split(";")[0]!.trim().toLowerCase();
  if (kind === "image") return !m || m === "application/octet-stream" ? "image/jpeg" : m.startsWith("image/") ? m : null;
  if (!m || m === "application/octet-stream") return "audio/mpeg";
  if (m.startsWith("audio/")) return m;
  const twin: Record<string, string> = { "video/mp4": "audio/mp4", "video/webm": "audio/webm", "video/ogg": "audio/ogg", "video/3gpp": "audio/3gpp", "video/quicktime": "audio/mp4" };
  return twin[m] ?? null;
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

