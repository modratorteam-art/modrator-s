import { kindOf, parseAttachments, type Attachment } from "@/core/media";

export const MAX_GUIDANCE_MEDIA = 10;
export function validGuidanceMedia(a: Attachment, workspaceId: string, system: string): boolean {
  return a.path.startsWith(`${workspaceId}/guidance/${system}/`) && !a.path.includes("..") && !a.path.includes("\\") && kindOf(a.mime) === a.kind;
}

/** Positive attachments are exact owner-approved reply assets. Negative examples can never be sent. */
export function replyGuidanceMedia(cards: { do_media?: unknown; dont_media?: unknown }[], workspaceId: string, system: string): Attachment[] {
  const forbidden = new Set(cards.flatMap((c) => parseAttachments(c.dont_media).map((a) => a.path)));
  const unique = new Map<string, Attachment>();
  for (const c of cards) for (const a of parseAttachments(c.do_media)) {
    if (validGuidanceMedia(a, workspaceId, system) && !forbidden.has(a.path)) unique.set(a.path, a);
  }
  return [...unique.values()];
}