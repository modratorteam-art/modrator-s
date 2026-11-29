import { z } from 'zod';
import { kindOf, parseAttachments, type Attachment } from '@/core/media';
import { validGuidanceMedia } from '@/core/guidance/media';
import { extractJson } from '@/core/ai/json';
import { isOwnCatalogPath } from '@/core/catalog-image';

export type ProductImage = Attachment & { product_id: string; product: string; variant_id?: string; variant?: string };
const MIME: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
/** Stage 3: the stored pictures of the selected products and their variants, each tagged with its owner. Legacy external URLs are skipped (not sendable as files). */
export function productImages(workspaceId: string, products: { id: string; name: string; image_urls?: string[] | null; image_url?: string | null }[], variants: { id: string; item_id: string; name: string; image_url?: string | null }[]): ProductImage[] {
  const out: ProductImage[] = [];
  const add = (path: string | null | undefined, owner: Omit<ProductImage, 'kind' | 'path' | 'mime'>) => {
    if (!path || !isOwnCatalogPath(workspaceId, path) || out.some(x => x.path === path)) return;
    const mime = MIME[path.split('.').pop()!.toLowerCase()] ?? 'image/jpeg';
    out.push({ kind: 'image', path, mime, ...owner });
  };
  for (const p of products) {
    for (const path of [...(p.image_urls ?? []), p.image_url]) add(path, { product_id: p.id, product: p.name });
    for (const v of variants.filter(v => v.item_id === p.id)) add(v.image_url, { product_id: p.id, product: p.name, variant_id: v.id, variant: v.name });
  }
  return out;
}

export const engine2AttachmentSchema = z.object({
  kind: z.enum(['image', 'audio']), path: z.string().min(1), mime: z.string().min(1),
}).refine(a => kindOf(a.mime) === a.kind && !a.path.includes('..') && !a.path.includes('\\'), 'نوع أو مسار المرفق غير صالح');
export const engine2MediaSchema = z.array(engine2AttachmentSchema).max(10).default([]);
export function verifyEngine2Media(atts: Attachment[], workspaceId: string, system: string, guidance = true) {
  if (atts.some(a => guidance ? !validGuidanceMedia(a, workspaceId, system) : !a.path.startsWith(`${workspaceId}/`) || a.path.includes('..') || a.path.includes('\\') || kindOf(a.mime) !== a.kind)) throw new Error('المرفق لا ينتمي لمساحة العمل والنظام الحاليين');
}
export function ownerMediaText(text: string, atts: Attachment[]) {
  return [text.trim(), ...atts.map(a => `[${a.kind === 'audio' ? 'تفريغ الصوت' : 'محتوى الصورة'}: ${a.understood?.trim() || 'غير مفهوم'}]`)].filter(Boolean).join('\n');
}
export function requireUnderstoodMedia(atts: Attachment[]) {
  if (atts.some(a => !a.understood?.trim())) throw new Error('تعذر فهم أحد المرفقات؛ أعد المحاولة أو اكتب محتواه نصًا');
  return atts;
}
/** Stage 11 sees what earlier attachments meant, never their raw paths, so it cannot pick stale or ineligible files. */
export function describeAttachments(atts: Attachment[] | undefined) {
  return (atts ?? []).map(a => ({ kind: a.kind, mime: a.mime, understood: a.understood?.trim() || 'غير مفهوم' }));
}
const baseName = (path: string) => path.split(/[\\/]/).pop()?.split('?')[0]?.toLowerCase() ?? '';
/** Only assets explicitly selected from approved reply fields may leave the engine; wrong picks are repaired from the eligible catalog pictures, foreign paths are dropped. */
/** Max catalog pictures sent in one automatic reply (keeps delivery fast and light on Meta APIs). */
export const MAX_AUTO_REPLY_IMAGES = 4;

/** Removes Markdown images, own file paths and direct image links from reply text, keeping the rest intact. */
export function sanitizeReplyText(text: string) {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/https?:\/\/\S+?\.(?:png|jpe?g|webp|gif|bmp|svg|heic)(?:\?\S*)?(?=[\s)\]]|$)/gi, '')
    .replace(/(?:^|[\s(\[])[\w-]+\/catalog\/[^\s)\]]+/g, m => (/^[\s(\[]/.test(m) ? m[0]! : ''))
    .replace(/\(\s*\)|\[\s*\]/g, '')
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export function parseEngine2Reply(raw: string, approved: { reply_attachments?: Attachment[] }[], workspaceId: string, system: string, productImages: (Attachment & { variant_id?: string })[] = []) {
  let value: unknown;
  try { value = extractJson(raw); } catch {
    if (/^\s*[\[{]/.test(raw)) throw new Error('صياغة الرد النهائي غير صالحة');
    return { text: sanitizeReplyText(raw), attachments: [] as Attachment[], dropped: [] as string[] };
  }
  const reply = z.object({ text: z.string(), attachment_paths: z.array(z.string()) }).parse(value);
  const catalog = productImages.filter(a => a.kind === 'image' && isOwnCatalogPath(workspaceId, a.path));
  const list = approved.flatMap(c => parseAttachments(c.reply_attachments)).filter(a => validGuidanceMedia(a, workspaceId, system)).concat(catalog);
  const available = new Map(list.map(a => [a.path, a]));
  const out = new Map<string, Attachment>();
  const dropped: string[] = [];
  let needsFallback = false;
  for (const path of new Set(reply.attachment_paths)) {
    const exact = available.get(path);
    if (exact) { out.set(exact.path, exact); continue; }
    const external = /^[a-z]+:\/\//i.test(path) || path.includes('..');
    const foreign = !external && path.includes('/') && !path.startsWith(`${workspaceId}/`);
    if (external || foreign) { dropped.push(path); continue; }
    const byName = list.filter(a => baseName(a.path) === baseName(path));
    if (byName.length === 1) { out.set(byName[0]!.path, byName[0]!); continue; }
    dropped.push(path);
    needsFallback = true;
  }
  // A stale/unmatched own pick with nothing valid chosen falls back to the product's main pictures (else every eligible picture).
  if (needsFallback && !out.size) {
    const main = catalog.filter(a => !a.variant_id);
    for (const a of main.length ? main : catalog) out.set(a.path, a);
  }
  // Only sendable fields leave the engine (catalog owner tags stay internal).
  // Cap pictures per reply, keeping the chosen order (most relevant first).
  let images = 0;
  const capped = [...out.values()].filter(a => a.kind !== 'image' || images++ < MAX_AUTO_REPLY_IMAGES);
  const attachments: Attachment[] = capped.map(a => ({ kind: a.kind, path: a.path, mime: a.mime, ...(a.understood ? { understood: a.understood } : {}) }));
  const text = sanitizeReplyText(reply.text);
  if (!text && !attachments.length) throw new Error('الرد النهائي فارغ');
  return { text, attachments, dropped };
}

/** Checks each picked file independently; broken files are dropped while healthy ones still send. */
export async function keepSendable<T extends Attachment>(atts: T[], exists: (path: string) => Promise<boolean>) {
  const ok = await Promise.all(atts.map(a => exists(a.path).catch(() => false)));
  return atts.filter((_, i) => ok[i]);
}
