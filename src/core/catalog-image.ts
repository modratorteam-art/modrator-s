// Pure rules for product pictures. Stored values are host-agnostic: a relative storage path
// (`<workspace_id>/catalog/<uuid>.<ext>`) — never an absolute URL — so pictures survive domain/host moves.
// Legacy rows may still hold an external http(s) URL; those are shown as-is.
export const CATALOG_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_CATALOG_IMAGE_BYTES = 5 * 1024 * 1024;

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Arabic error for an unacceptable file, or null when it may be uploaded. */
export function validateCatalogImage(file: { type: string; size: number }): string | null {
  const mime = (file.type || "").split(";")[0]!.trim().toLowerCase();
  if (!(CATALOG_IMAGE_MIMES as readonly string[]).includes(mime)) return "نوع الملف غير مدعوم. اختر صورة بصيغة JPG أو PNG أو WEBP.";
  if (!file.size) return "الملف فارغ، اختر صورة أخرى.";
  if (file.size > MAX_CATALOG_IMAGE_BYTES) return "حجم الصورة أكبر من 5 ميجابايت. اختر صورة أصغر.";
  return null;
}

/** Legacy external URL (shown directly). Anything else is a storage path. */
export function isExternalImageUrl(v: string | null | undefined): boolean {
  return !!v && /^https?:\/\//i.test(v.trim());
}

/** Relative storage path for a new picture of this workspace. */
export function catalogImagePath(workspaceId: string, mime: string, id: string = crypto.randomUUID()): string {
  const ext = EXT[mime.split(";")[0]!.trim().toLowerCase()] ?? "jpg";
  return `${workspaceId}/catalog/${id}.${ext}`;
}

/** True only for a picture path this workspace owns (safe to delete). */
export function isOwnCatalogPath(workspaceId: string, v: string | null | undefined): v is string {
  return !!v && !isExternalImageUrl(v) && v.startsWith(`${workspaceId}/catalog/`) && !v.includes("..");
}

/** A product may carry up to this many pictures; the first one is the cover. Mirrors the DB check on `catalog_items.image_urls`. */
export const MAX_CATALOG_IMAGES = 20;

/** Clean list: trimmed, no blanks, no duplicates, capped at the maximum. */
export function normalizeImageList(list: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  for (const raw of list) {
    const v = (raw ?? "").trim();
    if (v && !out.includes(v)) out.push(v);
  }
  return out.slice(0, MAX_CATALOG_IMAGES);
}

/** How many more pictures can still be added. */
export function remainingImageSlots(current: number, pending = 0): number {
  return Math.max(0, MAX_CATALOG_IMAGES - current - pending);
}

/** Move one picture to a new position (clamped); used for "make cover" and reordering. */
export function moveImage(list: readonly string[], from: number, to: number): string[] {
  if (from < 0 || from >= list.length) return [...list];
  const target = Math.max(0, Math.min(list.length - 1, to));
  const next = [...list];
  const [it] = next.splice(from, 1);
  next.splice(target, 0, it!);
  return next;
}

/** Pictures present before but not after (candidates for storage cleanup). */
export function droppedImages(before: readonly string[], after: readonly string[]): string[] {
  return before.filter((v) => !after.includes(v));
}

/** The pictures of a catalog row, falling back to the legacy single cover. */
export function itemImages(row: { image_urls?: string[] | null; image_url?: string | null }): string[] {
  return normalizeImageList(row.image_urls?.length ? row.image_urls : [row.image_url]);
}

/** Text the AI may see about a product's pictures: external links as-is, uploaded ones only as a count (never storage paths). */
export function describeItemImages(list: readonly string[]): string | null {
  const ext = list.filter(isExternalImageUrl);
  const own = list.length - ext.length;
  const parts = [...ext];
  if (own) parts.push(`${ext.length ? "و" : ""}${own} صورة مرفوعة في صفحة المنتج`);
  return parts.length ? parts.join("، ") : null;
}
