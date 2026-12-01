// Pure picture rules for the runtime: when the customer asks for pictures, which pictures go out, and
// cleaning any link the AI writes, because pictures are sent as real attachments, never as URLs.
import type { Attachment } from "@/core/media";

export const MAX_REPLY_IMAGES = 10;

const IMAGE_RE = /(صور|صوره|صورة|الصوره|الصورة|فوتو|photo|pic|image|ورين[يى]|وريني|اشوف\s*شكل|شكلها|شكله|ابعت\s*شكل)/i;

/** True when the customer's current message asks to see the product. */
export const wantsImages = (message: string) => IMAGE_RE.test(message);

/**
 * Variant pictures when a variant was asked about and has one; otherwise the product's own pictures
 * (also when the chosen variant has no picture). Order kept, duplicates and blanks dropped, capped.
 */
export function pickImages(product: { images: string[] }, variant: { image: string | null } | null): string[] {
  const own = variant?.image?.trim() ? [variant.image.trim()] : [];
  const list = own.length ? own : product.images;
  return [...new Set(list.map((s) => s.trim()).filter(Boolean))].slice(0, MAX_REPLY_IMAGES);
}

export const imageAttachments = (paths: string[]): Attachment[] =>
  paths.map((path) => ({ kind: "image", path, mime: "image/jpeg" }));

/** Removes markdown images/links and bare URLs from customer-facing text. */
export function stripLinks(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\((?:https?:)?[^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/^\s*\d+[.)-]\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}
