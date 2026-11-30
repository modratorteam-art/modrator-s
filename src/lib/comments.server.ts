// Facebook post comments → public reply under the comment + private Messenger reply (Meta Private Replies).
// Server-only, admin client; callers have verified the webhook signature. Each comment is handled once
// (facebook_comment_events.comment_id is unique) and every step's outcome is stored on that row.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { PUBLIC_COMMENT_REPLY, clampMessengerText, parseFeedComments, welcomeReply, type FeedComment } from "@/core/channels/comments";
import { healMessenger, isPlaceholderName } from "@/core/channels/identity";

type DB = SupabaseClient<Database>;
type Scope = { workspace_id: string; system: Database["public"]["Enums"]["business_system"] };
type Row = Database["public"]["Tables"]["facebook_comment_events"]["Row"];

export type CommentResult = "unrouted" | "duplicate" | "replied" | "partial" | "failed" | "skipped";

/** Process every new comment in a stored page webhook payload. Throws only on transient failures (row is retried). */
export async function handlePageComments(db: DB, payload: unknown): Promise<{ count: number; results: CommentResult[] }> {
  const comments = parseFeedComments(payload);
  const results: CommentResult[] = [];
  for (const c of comments) results.push(await handleComment(db, c));
  return { count: comments.length, results };
}

class Transient extends Error {}

export async function handleComment(db: DB, c: FeedComment): Promise<CommentResult> {
  const conn = (await db.from("channel_connections").select("id, workspace_id, system, external_id, comment_auto_reply_enabled").eq("channel", "messenger").eq("external_id", c.pageId).maybeSingle()).data;
  if (!conn) return "unrouted";
  if (c.fromId === c.pageId) return "skipped";
  const scope: Scope = { workspace_id: conn.workspace_id, system: conn.system };

  // Idempotency: one row per comment id; a finished row is never processed again.
  const ins = await db.from("facebook_comment_events").insert({
    ...scope, page_id: c.pageId, comment_id: c.commentId, post_id: c.postId, parent_id: c.parentId,
    from_id: c.fromId, from_name: c.fromName, message: c.message,
  }).select("*").maybeSingle();
  if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  let row = (ins.data ?? (await db.from("facebook_comment_events").select("*").eq("comment_id", c.commentId).single()).data) as Row | null;
  if (!row) throw new Error("تعذر تسجيل التعليق");
  if (row.status === "replied" || row.status === "skipped") return "duplicate";
  const commentRowId = row.id;
  const update = async (patch: Partial<Row>) => {
    const r = await db.from("facebook_comment_events").update(patch).eq("id", commentRowId).select("*").single();
    if (r.error) throw new Error(r.error.message);
    row = r.data as Row;
  };
  await update({ attempts: row.attempts + 1, status: "processing" });

  try {
    if (!conn.comment_auto_reply_enabled) {
      await update({ status: "skipped", error: "الرد على التعليقات متوقف" });
      return "skipped";
    }
    const { pageTokenFor, graphVersionCached, graphSend } = await import("./meta.server");
    const token = await pageTokenFor(db, conn.id);
    if (!token) { await update({ status: "failed", error: "صفحة Messenger غير مربوطة أو انتهت صلاحية رمزها" }); return "failed"; }
    const G = `https://graph.facebook.com/${await graphVersionCached(db)}`;

    // 1) Customer (real name from the comment) + Messenger conversation tied to this page and workspace.
    const customerId = await upsertCustomer(db, scope, c);
    const conv = await openConversation(db, scope, customerId);
    await logInbound(db, scope, conv.id, c);
    await update({ customer_id: customerId, conversation_id: conv.id });

    // 2) Public reply under the comment (once).
    let publicError: string | null = null;
    if (!row.public_reply_id) {
      const pub = await graphSend("POST", `${G}/${c.commentId}/comments`, token, { message: PUBLIC_COMMENT_REPLY }).catch((e) => ({ ok: false, status: 0, json: null, text: String(e) }));
      if (pub.ok && pub.json?.id) await update({ public_reply_id: String(pub.json.id) });
      else { publicError = `الرد العام: ${metaErr(pub)}`; if (pub.status === 0 || pub.status >= 500) throw new Transient(publicError); }
    }

    // 3) Standalone private welcome reply, independent of customer reply engines.
    if (!row.private_reply_id) {
      const text = clampMessengerText(await fallbackText(db, scope, c));
      const priv = await graphSend("POST", `${G}/me/messages`, token, { recipient: { comment_id: c.commentId }, message: { text } }).catch((e) => ({ ok: false, status: 0, json: null, text: String(e) }));
      if (!priv.ok || !priv.json?.message_id) {
        const err = `الرد الخاص: ${metaErr(priv)}`;
        if (priv.status === 0 || priv.status >= 500) throw new Transient([publicError, err].filter(Boolean).join(" · "));
        await update({ status: "failed", error: [publicError, err].filter(Boolean).join(" · ").slice(0, 500) });
        return "failed";
      }
      const mid = String(priv.json.message_id), rid = priv.json.recipient_id ? String(priv.json.recipient_id) : null;
      await recordPrivateReply(db, scope, conv.id, customerId, mid, rid, c.fromId, text);
      await update({ private_reply_id: mid, recipient_id: rid, reply_source: "welcome" });
    }
    await update({ status: publicError ? "partial" : "replied", error: publicError });
    return publicError ? "partial" : "replied";
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await db.from("facebook_comment_events").update({ status: "failed", error: msg }).eq("id", row.id);
    if (e instanceof Transient) throw e;
    console.error("comment handling failed", msg);
    return "failed";
  }
}

function metaErr(r: { status: number; json: any; text?: string }) {
  return `Meta ${r.status || "network"}: ${r.json?.error?.message ?? r.text?.slice(0, 200) ?? "خطأ غير معروف"}`;
}

async function upsertCustomer(db: DB, scope: Scope, c: FeedComment): Promise<string> {
  const cc = (await db.from("customer_channels").select("customer_id").eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("channel", "messenger").eq("handle", c.fromId).maybeSingle()).data;
  if (cc) {
    const cur = (await db.from("customers").select("name").eq("id", cc.customer_id).maybeSingle()).data;
    const healed = cur ? healMessenger(cur.name, c.fromName) : null;
    if (healed) await db.from("customers").update({ name: healed }).eq("id", cc.customer_id);
    return cc.customer_id;
  }
  const { messengerPlaceholder } = await import("@/core/channels/identity");
  const name = c.fromName && !isPlaceholderName(c.fromName) ? c.fromName : messengerPlaceholder(c.fromId);
  const cust = await db.from("customers").insert({ ...scope, name }).select("id").single();
  if (cust.error) throw new Error(cust.error.message);
  const link = await db.from("customer_channels").insert({ ...scope, customer_id: cust.data.id, channel: "messenger", handle: c.fromId });
  if (link.error && link.error.code !== "23505") throw new Error(link.error.message);
  return cust.data.id;
}

async function openConversation(db: DB, scope: Scope, customerId: string): Promise<{ id: string }> {
  const latest = (await db.from("conversations").select("id, status").eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("customer_id", customerId).eq("channel", "messenger").order("created_at", { ascending: false }).limit(1)).data?.[0];
  if (latest) {
    if (latest.status === "closed") await db.from("conversations").update({ status: "open" }).eq("id", latest.id);
    return { id: latest.id };
  }
  const r = await db.from("conversations").insert({ ...scope, customer_id: customerId, channel: "messenger", status: "open", subject: "تعليق على منشور" }).select("id").single();
  if (r.error) throw new Error(r.error.message);
  return { id: r.data.id };
}

async function logInbound(db: DB, scope: Scope, conversationId: string, c: FeedComment): Promise<string> {
  const ext = `comment:${c.commentId}`;
  const body = (c.message || "[تعليق بدون نص]").slice(0, 4000);
  const ins = await db.from("messages").insert({ ...scope, conversation_id: conversationId, direction: "inbound", body, external_id: ext }).select("id").maybeSingle();
  if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  if (ins.data) {
    const cur = (await db.from("conversations").select("unread_count").eq("id", conversationId).single()).data;
    await db.from("conversations").update({ last_message_at: new Date().toISOString(), unread_count: (cur?.unread_count ?? 0) + 1 }).eq("id", conversationId);
    return ins.data.id;
  }
  const ex = await db.from("messages").select("id").eq("workspace_id", scope.workspace_id).eq("external_id", ext).single();
  if (ex.error) throw new Error(ex.error.message);
  return ex.data.id;
}

async function fallbackText(db: DB, scope: Scope, c: FeedComment) {
  const items = (await db.from("catalog_items").select("name, price, currency").eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("status", "active").order("created_at", { ascending: true }).limit(5)).data ?? [];
  return welcomeReply(c.fromName, items);
}

async function recordPrivateReply(db: DB, scope: Scope, conversationId: string, customerId: string, mid: string, rid: string | null, fromId: string, text: string) {
  const ts = new Date().toISOString();
  const m = await db.from("messages").insert({ ...scope, conversation_id: conversationId, direction: "outbound", body: text, external_id: mid });
  if (m.error && m.error.code !== "23505") console.error("private reply log failed", m.error.message);
  await db.from("conversations").update({ last_message_at: ts }).eq("id", conversationId);
  await db.from("channel_connections").update({ last_outbound_at: ts }).eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("channel", "messenger");
  // Meta returns the customer's Messenger id for the private reply; link it when it differs from the comment author id.
  if (rid && rid !== fromId) {
    const link = await db.from("customer_channels").insert({ ...scope, customer_id: customerId, channel: "messenger", handle: rid });
    if (link.error && link.error.code !== "23505") console.error("private reply recipient link failed", link.error.message);
  }
}
