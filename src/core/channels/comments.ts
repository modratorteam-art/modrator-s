// Pure Facebook page-comment rules (no I/O). Tested in comments.test.ts.

export type FeedComment = {
  pageId: string; commentId: string; postId: string | null; parentId: string | null;
  message: string; fromId: string; fromName: string | null; createdTime: number | null;
};

/** Fixed public reply posted under the customer's comment. */
export const PUBLIC_COMMENT_REPLY = "أهلاً بك! تم إرسال كافة التفاصيل في رسائل الصفحة الخاصة بك، نرجو تفقد الرسائل 📩❤️";

/**
 * New comments on the page's posts: `changes[].field == "feed"`, `value.item == "comment"`, `value.verb == "add"`.
 * Comments written by the page itself are dropped (prevents reply loops); one comment id is emitted once.
 */
export function parseFeedComments(p: any): FeedComment[] {
  const out: FeedComment[] = [];
  const seen = new Set<string>();
  if (p?.object !== "page" || !Array.isArray(p.entry)) return out;
  for (const e of p.entry) {
    const pageId = String(e?.id ?? "");
    for (const ch of Array.isArray(e?.changes) ? e.changes : []) {
      const v = ch?.value ?? {};
      if ((ch?.field && ch.field !== "feed") || v.item !== "comment" || v.verb !== "add") continue;
      const commentId = v.comment_id ? String(v.comment_id) : "";
      const fromId = v.from?.id ? String(v.from.id) : "";
      if (!pageId || !commentId || !fromId || fromId === pageId || seen.has(commentId)) continue;
      seen.add(commentId);
      out.push({
        pageId, commentId, fromId,
        postId: v.post_id ? String(v.post_id) : null,
        parentId: v.parent_id ? String(v.parent_id) : null,
        message: typeof v.message === "string" ? v.message.slice(0, 4000) : "",
        fromName: typeof v.from?.name === "string" && v.from.name.trim() ? v.from.name.trim().slice(0, 120) : null,
        createdTime: typeof v.created_time === "number" ? v.created_time * 1000 : null,
      });
    }
  }
  return out;
}

/** Stable webhook delivery key for comment-only payloads (Meta sends no delivery id header). */
export function commentDeliveryKey(comments: FeedComment[]): string {
  return comments.map((c) => `c:${c.commentId}`).join("|");
}

/** Fallback private reply when the AI produced no sendable reply: welcome + the store's active items. */
export function welcomeReply(name: string | null, items: { name: string; price: number | null; currency: string | null }[]): string {
  const hi = name ? `أهلاً ${name.split(" ")[0]} 👋 شكراً لتعليقك!` : "أهلاً بك 👋 شكراً لتعليقك!";
  const list = items.slice(0, 5).map((i) => `• ${i.name}${i.price != null ? ` — ${i.price} ${i.currency ?? ""}`.trimEnd() : ""}`);
  return list.length
    ? `${hi}\nدي أهم المنتجات المتاحة عندنا:\n${list.join("\n")}\nاكتب لنا هنا اللي محتاجه وهنرد عليك فوراً.`
    : `${hi}\nاكتب لنا هنا استفسارك وهنرد عليك فوراً.`;
}

/** Meta caps a Messenger text at 2000 characters. */
export function clampMessengerText(t: string): string {
  return t.length > 2000 ? `${t.slice(0, 1997)}…` : t;
}
