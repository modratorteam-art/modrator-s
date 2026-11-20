// Product photo requests ("ابعتلي صور المنتج"). Pure: the reply is a fixed sentence plus the item's real uploaded
// pictures as attachments — never a written link, so nothing can be invented. No item → ask which; no photos → hand over.
import type { Attachment } from "@/core/media";
import type { Source } from "./index";
import { isOwnCatalogPath, itemImages } from "@/core/catalog-image";

/** Most pictures sent in one reply (each is its own chat message on Messenger/WhatsApp). */
export const MAX_SENT_PHOTOS = 10;

const norm = (s: string) =>
  s.replace(/[\u064B-\u0652\u0640]/g, "").replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();

const ASK = /(^|[^\u0621-\u064A]|و)(ال)?(صور|صوره|صورت)|تصوير|فوتو|\b(photos?|pics?|pictures?|images?)\b/i;
// The customer is sending/talking about their own picture (receipt, ID…), not asking for product photos.
const OWN = /(هبعت|حبعت|ابعتلك|ببعتلك|بعتلك|بعتتلك|باعتلك|ارسلتلك|ارسلت لك|بعت لك|مرفق|الايصال|ايصال|التحويل|البطاقه|بطاقتي|صورتي)/;

/** True when the customer's own typed text asks to see pictures. Lines describing media they sent are ignored. */
export function isPhotoRequest(message: string): boolean {
  const typed = message.split("\n").filter((l) => !l.trim().startsWith("[")).join(" ");
  const t = norm(typed);
  return ASK.test(t) && !OWN.test(t);
}

/** Only photos can be answered without the AI writer; anything else (price, policies…) goes through the normal reply. */
export function photoOnly(needs: readonly string[]): boolean {
  return needs.every((n) => n === "item_details" || n === "none");
}

const MIME: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

export interface PhotoItem { id: string; name: string; image_urls?: string[] | null; image_url?: string | null }

/** The item's uploaded pictures (this workspace only), cover first, as reply attachments. */
export function photoAttachments(item: PhotoItem | null | undefined, workspaceId: string): Attachment[] {
  if (!item) return [];
  return itemImages(item)
    .filter((p) => isOwnCatalogPath(workspaceId, p))
    .slice(0, MAX_SENT_PHOTOS)
    .map((path) => ({ kind: "image" as const, path, mime: MIME[path.split(".").pop()!.toLowerCase()] ?? "image/jpeg" }));
}

export type PhotoAnswer =
  | { action: "reply"; body: string; attachments: Attachment[]; source: Source }
  | { action: "clarify"; body: string }
  | { action: "handoff"; reason: string };

export function answerPhotoRequest(i: { item: PhotoItem | null; itemsCount: number; workspaceId: string; itemTerm?: string }): PhotoAnswer {
  const term = i.itemTerm ?? "منتج";
  if (!i.item) {
    if (i.itemsCount > 1) return { action: "clarify", body: `تحب تشوف صور أنهي ${term}؟ قولي اسمه وهبعتلك الصور.` };
    return { action: "handoff", reason: "العميل طلب صورًا ولا يوجد عنصر محدد" };
  }
  const attachments = photoAttachments(i.item, i.workspaceId);
  if (!attachments.length) return { action: "handoff", reason: `العميل طلب صور «${i.item.name}» ولا توجد صور مرفوعة له` };
  return {
    action: "reply", attachments,
    body: `اتفضل صور ${i.item.name}.`,
    source: { id: `item:${i.item.id}`, kind: "item", title: i.item.name, body: i.item.name },
  };
}
