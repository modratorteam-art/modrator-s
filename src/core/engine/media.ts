// Pure: approved attachments of the merge info the engine actually used. Workspace/system-scoped paths only.
import { parseAttachments, type Attachment } from "@/core/media";
import { validGuidanceMedia } from "@/core/guidance/media";

export function infoAttachments(entries: { attachments?: unknown }[], workspaceId: string, system: string, max = 4): Attachment[] {
  const out = new Map<string, Attachment>();
  for (const e of entries) for (const a of parseAttachments(e.attachments)) {
    if (validGuidanceMedia(a, workspaceId, system) && !out.has(a.path)) out.set(a.path, { kind: a.kind, path: a.path, mime: a.mime });
  }
  return [...out.values()].slice(0, max);
}

/** What the AI may read about an entry's attachments: kind + understood content, never storage paths. */
export function attachmentNotes(v: unknown): string[] {
  return parseAttachments(v).map((a) => `${a.kind === "audio" ? "تسجيل صوتي" : "صورة"} مرفقة سترسل للعميل${a.understood?.trim() ? `: ${a.understood.trim()}` : ""}`);
}

/** Keep every existing attachment and add new ones, deduplicated by storage path (old first). */
export function mergeAttachments(existing: unknown, added: unknown): Attachment[] {
  const out = new Map<string, Attachment>();
  for (const a of [...parseAttachments(existing), ...parseAttachments(added)]) if (!out.has(a.path)) out.set(a.path, a);
  return [...out.values()];
}
