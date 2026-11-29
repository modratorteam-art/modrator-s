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
/** Only assets explicitly selected from approved reply fields may leave the engine. */
export function parseEngine2Reply(raw: string, approved: { reply_attachments?: Attachment[] }[], workspaceId: string, system: string, productImages: Attachment[] = []) {
  let value: unknown;
  try { value = extractJson(raw); } catch {
    if (/^\s*[\[{]/.test(raw)) throw new Error('صياغة الرد النهائي غير صالحة');
    return { text: raw.trim(), attachments: [] as Attachment[] };
  }
  const reply = z.object({ text: z.string(), attachment_paths: z.array(z.string()) }).parse(value);
  const available = new Map(approved.flatMap(c => parseAttachments(c.reply_attachments)).filter(a => validGuidanceMedia(a, workspaceId, system)).concat(productImages.filter(a => a.kind === 'image' && isOwnCatalogPath(workspaceId, a.path))).map(a => [a.path, a]));
  const attachments = [...new Set(reply.attachment_paths)].map(path => {
    const a = available.get(path);
    if (!a) throw new Error('الرد اختار مرفقًا غير معتمد للإرسال');
    return a;
  });
  if (!reply.text.trim() && !attachments.length) throw new Error('الرد النهائي فارغ');
  return { text: reply.text.trim(), attachments };
}