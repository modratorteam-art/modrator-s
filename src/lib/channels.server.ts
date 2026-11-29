// Channel adapters + inbound ingestion + safe outbound delivery. Server-only, uses the admin client.
// Callers must have verified the webhook signature or the user's workspace access before calling.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import {
  classifyHttp, classifyThrown, mergeStatus, nextDeliveryState, withinWhatsAppWindow, MAX_EVENT_ATTEMPTS, backoffMs,
  parseMessengerPayload, parseWhatsAppPayload,
  type ChannelAdapter, type ChannelKind, type InboundMessage, type SendOutcome, type StatusUpdate, type DeliveryState,
} from "@/core/channels";
import { inboundMime, mediaText, parseAttachments, type Attachment } from "@/core/media";
import { isHandoffNotice } from "@/core/response";
import { protectAcceptedPrefix } from '@/core/channels/partial-delivery';

type DB = SupabaseClient<Database>;
const GRAPH = "https://graph.facebook.com/v21.0";
const WA_GATEWAY = "https://connector-gateway.lovable.dev/whatsapp";
const TIMEOUT = 10_000;

async function post(url: string, headers: Record<string, string>, body: unknown, extractId: (j: any) => string | null): Promise<SendOutcome> {
  let res: Response;
  try {
    res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) { return classifyThrown(e); }
  let text = "";
  try { text = await res.text(); } catch (e) { return { kind: "unknown", error: `تعذر قراءة الاستجابة: ${String(e)}`, httpStatus: res.status }; }
  return classifyHttp(res.status, text, extractId);
}

/** Messenger adapter bound to one page's own token (stored encrypted per connection — never a shared env token). */
export function messengerAdapterWith(token: string | null, version = "v21.0"): ChannelAdapter {
  const base = `https://graph.facebook.com/${version}`;
  return {
    kind: "messenger",
    // Token is resolved only after metaConfig confirmed the app secrets (DB first, env fallback).
    configured: () => !!token,
    async send(recipient, text) {
      if (!token) return { kind: "not_configured", error: "صفحة Messenger غير مربوطة" };
      return post(`${base}/me/messages`, { Authorization: `Bearer ${token}` },
        { recipient: { id: recipient }, messaging_type: "RESPONSE", message: { text } }, (j) => j?.message_id ?? null);
    },
    async sendMedia(recipient, kind, url) {
      if (!token) return { kind: "not_configured", error: "صفحة Messenger غير مربوطة" };
      return post(`${base}/me/messages`, { Authorization: `Bearer ${token}` },
        { recipient: { id: recipient }, messaging_type: "RESPONSE", message: { attachment: { type: kind, payload: { url, is_reusable: false } } } }, (j) => j?.message_id ?? null);
    },
  };
}

/** Platform readiness for Messenger (app secret + verify token + token encryption key). Page tokens are per connection. */
export const messengerAdapter: ChannelAdapter = {
  ...messengerAdapterWith(null),
  configured: () => !!(process.env["META_APP_SECRET"] && process.env["MESSENGER_VERIFY_TOKEN"] && (process.env["META_TOKENS_ENC_KEY"] || process.env["SUPABASE_SERVICE_ROLE_KEY"])),
};

export const whatsappAdapter: ChannelAdapter = {
  kind: "whatsapp",
  configured: () => !!(process.env["LOVABLE_API_KEY"] && process.env["WHATSAPP_API_KEY"]),
  async send(recipient, text) {
    const a = process.env["LOVABLE_API_KEY"], b = process.env["WHATSAPP_API_KEY"];
    if (!a || !b) return { kind: "not_configured", error: "WhatsApp غير مُعدّ" };
    return post(`${WA_GATEWAY}/messages`, { Authorization: `Bearer ${a}`, "X-Connection-Api-Key": b },
      { messaging_product: "whatsapp", to: recipient.replace(/\D/g, ""), type: "text", text: { body: text } }, (j) => j?.messages?.[0]?.id ?? null);
  },
  async sendMedia(recipient, kind, url) {
    const a = process.env["LOVABLE_API_KEY"], b = process.env["WHATSAPP_API_KEY"];
    if (!a || !b) return { kind: "not_configured", error: "WhatsApp غير مُعدّ" };
    return post(`${WA_GATEWAY}/messages`, { Authorization: `Bearer ${a}`, "X-Connection-Api-Key": b },
      { messaging_product: "whatsapp", to: recipient.replace(/\D/g, ""), type: kind, [kind]: { link: url } }, (j) => j?.messages?.[0]?.id ?? null);
  },
};

/** WhatsApp adapter bound to one business's own number + token (from Embedded Signup, stored encrypted per connection). */
export function whatsappAdapterWith(token: string, phoneNumberId: string, version = "v21.0"): ChannelAdapter {
  const url = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;
  const h = { Authorization: `Bearer ${token}` };
  return {
    kind: "whatsapp",
    configured: () => true,
    send: (to, text) => post(url, h, { messaging_product: "whatsapp", to: to.replace(/\D/g, ""), type: "text", text: { body: text } }, (j) => j?.messages?.[0]?.id ?? null),
    sendMedia: (to, kind, link) => post(url, h, { messaging_product: "whatsapp", to: to.replace(/\D/g, ""), type: kind, [kind]: { link } }, (j) => j?.messages?.[0]?.id ?? null),
  };
}

/**
 * Coexistence echoes: messages the business owner sent from the WhatsApp Business phone app.
 * Stored as outbound history and the conversation's auto-reply is paused, so the AI never talks over the owner.
 */
export async function ingestEchoes(db: DB, payload: any) {
  for (const e of payload?.entry ?? []) for (const ch of e?.changes ?? []) {
    const v = ch?.value ?? {};
    const acct = String(v?.metadata?.phone_number_id ?? "");
    for (const m of v.message_echoes ?? []) {
      const conn = (await db.from("channel_connections").select("workspace_id, system").eq("channel", "whatsapp").eq("external_id", acct).maybeSingle()).data;
      if (!conn) continue;
      const cc = (await db.from("customer_channels").select("customer_id").eq("workspace_id", conn.workspace_id).eq("system", conn.system).eq("channel", "whatsapp").eq("handle", String(m.to)).maybeSingle()).data;
      if (!cc) continue;
      const conv = (await db.from("conversations").select("id").eq("workspace_id", conn.workspace_id).eq("customer_id", cc.customer_id).eq("channel", "whatsapp").eq("is_test", false).order("created_at", { ascending: false }).limit(1)).data?.[0];
      if (!conv) continue;
      const ins = await db.from("messages").insert({ workspace_id: conn.workspace_id, system: conn.system, conversation_id: conv.id, direction: "outbound", body: m.type === "text" ? String(m.text?.body ?? "") : `[${m.type}]`, external_id: String(m.id) });
      if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
      await db.from("conversations").update({ auto_reply_paused: true, pause_reason: null, last_message_at: new Date().toISOString() }).eq("id", conv.id);
    }
  }
}

/** account_update events (removal, deletion, disable, ban, restriction…) → update every connection of that WABA + audit. */
export async function handleWaAccountUpdate(db: DB, payload: any) {
  const { accountUpdateEffect } = await import("@/core/channels/whatsapp");
  for (const e of payload?.entry ?? []) for (const ch of e?.changes ?? []) {
    const v = ch?.value ?? {};
    const eff = accountUpdateEffect(String(v.event ?? ""), v.ban_info?.waba_ban_state ?? null);
    if (!eff) continue;
    const waba = String(v.waba_info?.waba_id ?? e?.id ?? "");
    const conns = (await db.from("channel_connections").select("id, workspace_id, system, granted_scopes").eq("channel", "whatsapp").contains("granted_scopes", [`waba:${waba}`])).data ?? [];
    for (const c of conns) {
      const now = new Date().toISOString();
      if (eff.kind === "disconnect") {
        await db.from("channel_credentials").delete().eq("connection_id", c.id);
        await db.from("channel_connections").update({ status: "disconnected", webhook_subscribed: false, last_error: eff.reason, last_checked_at: now }).eq("id", c.id);
      } else if (eff.kind === "restrict") {
        await db.from("channel_connections").update({ last_error: eff.reason, last_checked_at: now }).eq("id", c.id);
      }
      await audit(db, { workspace_id: c.workspace_id, system: c.system, action: `channel.whatsapp.account_update.${String(v.event ?? "ban").toLowerCase()}`, target: c.id, details: { effect: eff.kind } });
    }
  }
}

export const ADAPTERS: Record<ChannelKind, ChannelAdapter> = { messenger: messengerAdapter, whatsapp: whatsappAdapter };

export async function audit(db: DB, a: { workspace_id: string; system?: Database["public"]["Enums"]["business_system"] | null; actor_id?: string | null; action: string; target?: string | null; details?: unknown }) {
  const r = await db.from("audit_logs").insert({ workspace_id: a.workspace_id, system: a.system ?? null, actor_id: a.actor_id ?? null, action: a.action, target: a.target ?? null, details: (a.details ?? {}) as Json });
  if (r.error) console.error("audit failed", r.error.message);
}

function must<T>(r: { data: T; error: { message: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(r.error.message);
  return r.data as NonNullable<T>;
}

// ---------------- Inbound ----------------
export async function ingestInbound(db: DB, m: InboundMessage): Promise<{ result: "unrouted" | "duplicate" | "processed"; conversationId?: string }> {
  const conn = must(await db.from("channel_connections").select("*").eq("channel", m.channel).eq("external_id", m.accountId).maybeSingle());
  if (!conn) return { result: "unrouted" };
  const scope = { workspace_id: conn.workspace_id, system: conn.system };

  const dupe = must(await db.from("messages").select("id, conversation_id").eq("workspace_id", scope.workspace_id).eq("external_id", m.externalId).maybeSingle());
  let conversationId = dupe?.conversation_id;
  let messageId = dupe?.id;
  let engineText = m.text;
  let typing: Promise<unknown> = Promise.resolve();

  if (!dupe) {
    let cc = must(await db.from("customer_channels").select("customer_id").eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("channel", m.channel).eq("handle", m.senderId).maybeSingle());
    const { identityForNewCustomer, healCustomerIdentity } = await import("./identity.server");
    if (!cc) {
      // Real identity: WhatsApp phone first (+ profile name), Messenger name from Meta (3.5 s cap, else temporary label).
      const who = await identityForNewCustomer(db, scope, m);
      const cust = must(await db.from("customers").insert({ ...scope, name: who.name, phone: who.phone }).select("id").single());
      must(await db.from("customer_channels").insert({ ...scope, customer_id: cust.id, channel: m.channel, handle: m.senderId }).select("id").single());
      cc = { customer_id: cust.id };
    } else {
      await healCustomerIdentity(db, scope, cc.customer_id, m);
    }
    // Reuse the customer's latest conversation; an auto-closed one reopens on the new message.
    const latest = must(await db.from("conversations").select("id, unread_count, status").eq("workspace_id", scope.workspace_id).eq("system", scope.system).eq("customer_id", cc.customer_id).eq("channel", m.channel).eq("is_test", false).order("created_at", { ascending: false }).limit(1))[0];
    if (latest?.status === "closed") must(await db.from("conversations").update({ status: "open" }).eq("id", latest.id).select("id"));
    const conv = latest ?? must(await db.from("conversations").insert({ ...scope, customer_id: cc.customer_id, channel: m.channel, status: "open" }).select("id, unread_count, status").single());
    conversationId = conv.id;
    // Typing indicator runs alongside ingestion; never delays the reply.
    typing = showTyping(db, m, scope.workspace_id, scope.system).catch(() => undefined);
    let atts: Attachment[] = [];
    if (m.media?.length) {
      const { storeMedia, understand } = await import("./media.server");
      const bytes = new Map<string, ArrayBuffer>();
      for (const md of m.media.slice(0, 4)) {
        try {
          const r = await fetch(md.url, { signal: AbortSignal.timeout(TIMEOUT) });
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          const mime = inboundMime(md.kind, md.mime ?? r.headers.get("content-type"));
          // Unsupported file: logged and skipped; the message text is still saved and processed.
          if (!mime) throw new Error(`نوع مرفق غير مدعوم: ${md.mime ?? r.headers.get("content-type") ?? "غير معروف"}`);
          const buf = await r.arrayBuffer();
          const path = await storeMedia(db, scope.workspace_id, conv.id, buf, mime);
          bytes.set(path, buf);
          atts.push({ kind: md.kind, path, mime });
        } catch (e) { console.error("inbound media download failed", e instanceof Error ? e.message : e); }
      }
      atts = await understand(db, atts, bytes);
    }
    engineText = mediaText(m.text, atts) || m.text;
    const ins = await db.from("messages").insert({ ...scope, conversation_id: conv.id, direction: "inbound", body: m.text.slice(0, 4000), external_id: m.externalId, attachments: atts as unknown as Json }).select("id").single();
    if (ins.error) {
      if (ins.error.code !== "23505") throw new Error(ins.error.message);
      const ex = must(await db.from("messages").select("id").eq("workspace_id", scope.workspace_id).eq("external_id", m.externalId).single());
      messageId = ex.id;
    } else {
      messageId = ins.data.id;
      // New customer message: cancel this conversation's running reply here unless it is already being sent.
      const { processingRegistry } = await import("@/core/concurrency/queue");
      processingRegistry.interrupt(conv.id);
      must(await db.from("conversations").update({ last_message_at: new Date().toISOString(), unread_count: (conv.unread_count ?? 0) + 1 }).eq("id", conv.id).select("id"));
    }
    must(await db.from("channel_connections").update({ last_inbound_at: new Date().toISOString() }).eq("id", conn.id).select("id"));
  }

  // Engine: dedupe key = platform message id, so redelivered webhooks never re-run processing.
  const dedupeKey = `${m.channel}:${m.externalId}`;
  if (await debounceSuperseded(db, scope, conversationId!, messageId!, dedupeKey, engineText)) { await typing; return { result: "processed", conversationId }; }
  // Processing and sending happen under one conversation lease; sending re-checks the fencing token first.
  await runQueued(db, conversationId!, messageId!, engineText, dedupeKey);
  await drainPendingInbounds(db, m.channel, conversationId!);
  await typing;
  return { result: dupe ? "duplicate" : "processed", conversationId };
}

/**
 * Debounce: wait what is left of the workspace's window since this message arrived; if a newer customer
 * message came in meanwhile, record an explicit skipped event (logged, never silent) and let the newest
 * message answer the whole burst. Returns true when this message must not be processed on its own.
 */
async function debounceSuperseded(db: DB, scope: { workspace_id: string; system: Database["public"]["Enums"]["business_system"] }, conversationId: string, messageId: string, dedupeKey: string, text: string): Promise<boolean> {
  const { debounceRemainingMs, DEBOUNCE_SKIP_REASON } = await import("@/core/response/burst");
  const { isSuperseded } = await import("@/core/response/stale");
  const [st, own] = await Promise.all([
    db.from("system_settings").select("reply_debounce_ms").eq("workspace_id", scope.workspace_id).eq("system", scope.system).maybeSingle(),
    db.from("messages").select("created_at").eq("id", messageId).maybeSingle(),
  ]);
  const windowMs = st.data?.reply_debounce_ms ?? 1500;
  const wait = debounceRemainingMs(own.data?.created_at ?? null, windowMs);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  if (windowMs <= 0) return false;
  const newer = await db.from("messages").select("id, created_at").eq("conversation_id", conversationId).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1);
  const latest = newer.data?.[0] ?? null;
  if (!isSuperseded(own.data?.created_at ?? null, messageId, latest)) return false;
  const ins = await db.from("engine_events").insert({ ...scope, conversation_id: conversationId, event_type: "customer_message", dedupe_key: dedupeKey, status: "skipped", error: DEBOUNCE_SKIP_REASON,
    payload: { text, message_id: messageId, superseded_by: latest?.id ?? null } as Json });
  if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  const { metric } = await import("./background.server");
  metric("engine.debounce_skip", { conversation: conversationId, message: messageId, newer: latest?.id ?? null, waitedMs: wait });
  return true;
}

/** One queued turn: process + send under the conversation lease, cancellable until the point of no return. */
async function runQueued(db: DB, conversationId: string, messageId: string, text: string, dedupeKey: string) {
  const { processEvent } = await import("./engine.server");
  const { withConversationLease } = await import("./lease.server");
  const { processingRegistry } = await import("@/core/concurrency/queue");
  await withConversationLease(conversationId, async (lease) => {
    const run = processingRegistry.start(conversationId);
    try {
      const out = await processEvent(db, null, { conversationId, eventType: "customer_message", text, messageId, dedupeKey }, undefined, { lease, signal: run.signal });
      const drafts = (out as { drafts?: string[] }).drafts ?? [];
      for (const d of drafts) await deliverDraft(db, d, { onlyAuto: true, lease, onSending: run.markNoReturn });
    } finally { run.finish(); }
  });
}

/**
 * Queue drain: once the conversation is free, answer the newest customer message that arrived meanwhile and
 * still has no reply and no processing event, without waiting for another webhook. Dedupe keys make a
 * parallel worker handling the same message harmless.
 */
async function drainPendingInbounds(db: DB, channel: ChannelKind, conversationId: string, maxRounds = 3) {
  const { nextPendingInbound } = await import("@/core/concurrency/queue");
  for (let round = 0; round < maxRounds; round++) {
    const msgs = must(await db.from("messages").select("id, direction, body, external_id, created_at").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(20)).reverse();
    const keys = msgs.filter((x) => x.direction === "inbound" && x.external_id).map((x) => `${channel}:${x.external_id}`);
    const events = keys.length ? must(await db.from("engine_events").select("dedupe_key").eq("conversation_id", conversationId).in("dedupe_key", keys)) : [];
    const handledKeys = new Set(events.map((e) => e.dedupe_key));
    const handled = new Set(msgs.filter((x) => handledKeys.has(`${channel}:${x.external_id}`)).map((x) => x.id));
    const next = nextPendingInbound(msgs, handled);
    if (!next) return;
    const row = msgs.find((x) => x.id === next.id)!;
    const { metric } = await import("./background.server");
    metric("engine.queue_drain", { conversation: conversationId, message: next.id, round });
    await runQueued(db, conversationId, next.id, next.body ?? "", `${channel}:${row.external_id}`);
  }
}

// ---------------- Outbound ----------------
/** Create (once) and attempt the delivery of an approved draft. Never marks sent without a platform message id. */
export async function deliverDraft(db: DB, draftId: string, opts: { onlyAuto?: boolean; actorId?: string | null; lease?: import("./lease.server").ConversationLease; onSending?: () => void } = {}) {
  const d = must(await db.from("reply_drafts").select("*, conversations(channel, auto_reply_paused, is_test)").eq("id", draftId).maybeSingle());
  if (!d) throw new Error("الرد غير موجود");
  const { draftEngineCurrent } = await import('./reply-engine-selection.server');
  if (!(await draftEngineCurrent(db, d))) {
    must(await db.from('reply_drafts').update({ status: 'cancelled', hold_reason: 'المحرك أغلق أو تغيّر بعد صياغة الرد' }).eq('id', d.id).eq('status','approved'));
    return { status: 'engine_changed' as const };
  }
  const conv = d.conversations as { channel: Database["public"]["Enums"]["channel_kind"]; auto_reply_paused: boolean; is_test: boolean } | null;
  const notice = isHandoffNotice(d.node_id);
  if (d.origin === "engine" && conv?.auto_reply_paused && !notice) return { status: "held" as const };
  // Test conversations: local simulation only — never call Meta, never create a delivery row (DB trigger also blocks it).
  if (conv?.is_test) {
    if (d.status !== "approved") return { status: "not_approved" as const };
    if (opts.onlyAuto && (d.origin !== "engine" || d.mode !== "auto" || (conv.auto_reply_paused && !notice))) return { status: "held" as const };
    const ts = new Date().toISOString();
    must(await db.from("messages").insert({ workspace_id: d.workspace_id, system: d.system, conversation_id: d.conversation_id, direction: "outbound", body: d.body, simulated: true, external_id: `sim:${d.id}`, attachments: d.attachments }).select("id"));
    must(await db.from("reply_drafts").update({ status: "simulated_sent", sent_at: ts }).eq("id", d.id).select("id"));
    await db.from("conversations").update({ last_message_at: ts }).eq("id", d.conversation_id);
    await audit(db, { workspace_id: d.workspace_id, system: d.system, actor_id: opts.actorId ?? null, action: "delivery.simulated", target: d.id, details: { channel: conv.channel } });
    return { status: "simulated" as const };
  }
  if (!conv || (conv.channel !== "messenger" && conv.channel !== "whatsapp")) return { status: "no_channel" as const };
  if (d.status !== "approved") return { status: "not_approved" as const };
  // Stale guard: an automatic reply written for an older message is never sent once a newer customer message
  // arrived — that message's own processing answers with the full, current context.
  if (d.origin === "engine" && d.message_id) {
    const { isSuperseded, SUPERSEDED_REASON } = await import("@/core/response/stale");
    const [own, newer] = await Promise.all([
      db.from("messages").select("created_at").eq("id", d.message_id).eq("conversation_id", d.conversation_id).eq("workspace_id", d.workspace_id).eq("system", d.system).maybeSingle(),
      db.from("messages").select("id, created_at").eq("conversation_id", d.conversation_id).eq("workspace_id", d.workspace_id).eq("system", d.system).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1),
    ]);
    must(own); must(newer);
    if (isSuperseded(own.data?.created_at ?? null, d.message_id, newer.data?.[0] ?? null)) {
      must(await db.from("reply_drafts").update({ status: "cancelled", hold_reason: SUPERSEDED_REASON }).eq("id", d.id).eq("status", "approved").select("id"));
      await audit(db, { workspace_id: d.workspace_id, system: d.system, action: "delivery.superseded", target: d.id, details: { newer_message: newer.data?.[0]?.id ?? null } });
      return { status: "superseded" as const };
    }
  }
  // Human handoff: engine replies are never sent while automation is paused.
  if (opts.onlyAuto && (d.origin !== "engine" || d.mode !== "auto" || (conv.auto_reply_paused && !notice))) return { status: "held" as const };
  // Fencing: if our lease expired and another worker took the conversation, this worker must not send.
  if (opts.lease && !(await opts.lease.confirm())) {
    await audit(db, { workspace_id: d.workspace_id, system: d.system, action: "delivery.lease_lost", target: d.id, details: { token: opts.lease.token } });
    return { status: "lease_lost" as const };
  }
  // Point of no return: from here the reply is sent to the platform; a newer message waits in the queue.
  opts.onSending?.();
  const ins = await db.from("outbound_deliveries").insert({ workspace_id: d.workspace_id, system: d.system, conversation_id: d.conversation_id, reply_draft_id: d.id, channel: conv.channel, idempotency_key: `draft:${d.id}` }).select("id").maybeSingle();
  if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  const del = must(await db.from("outbound_deliveries").select("id").eq("reply_draft_id", d.id).single());
  if (ins.data) await audit(db, { workspace_id: d.workspace_id, system: d.system, actor_id: opts.actorId ?? null, action: "delivery.created", target: del.id, details: { draft: d.id, channel: conv.channel } });
  return attemptDelivery(db, del.id);
}

export async function attemptDelivery(db: DB, deliveryId: string) {
  const now = new Date().toISOString();
  const cur = must(await db.from("outbound_deliveries").select("*").eq("id", deliveryId).single());
  const gate = must(await db.from("reply_drafts").select("workspace_id,system,origin,node_id,sources,message_id,conversation_id,conversations(auto_reply_paused)").eq("id", cur.reply_draft_id).single());
  const { draftEngineCurrent } = await import('./reply-engine-selection.server');
  if (!(await draftEngineCurrent(db, gate))) return { status: 'engine_changed' as const };
  const conversation = gate.conversations as { auto_reply_paused: boolean } | null;
  if (gate.origin === "engine" && conversation?.auto_reply_paused && !isHandoffNotice(gate.node_id)) return { status: "held" as const };
  // Recovery calls attemptDelivery directly, so it must enforce the same stale guard as the first send.
  if (gate.origin === 'engine' && gate.message_id && ['pending', 'retry'].includes(cur.status)) {
    const { isSuperseded, SUPERSEDED_REASON } = await import('@/core/response/stale');
    const own = must(await db.from('messages').select('created_at').eq('id', gate.message_id).eq('conversation_id', gate.conversation_id).eq('workspace_id', gate.workspace_id).eq('system', gate.system).maybeSingle());
    const newest = must(await db.from('messages').select('id,created_at').eq('conversation_id', gate.conversation_id).eq('workspace_id', gate.workspace_id).eq('system', gate.system).eq('direction', 'inbound').order('created_at', { ascending: false }).limit(1));
    if (!own || isSuperseded(own.created_at, gate.message_id, newest[0] ?? null)) {
      must(await db.from('outbound_deliveries').update({ status: 'failed', last_error: SUPERSEDED_REASON }).eq('id', cur.id).in('status', ['pending', 'retry']));
      must(await db.from('reply_drafts').update({ status: 'cancelled', hold_reason: SUPERSEDED_REASON }).eq('id', cur.reply_draft_id).eq('status', 'approved'));
      return { status: 'superseded' as const };
    }
  }
  // Atomic claim: only pending/retry rows that are due. "unknown" is never auto-resent.
  const claim = must(await db.from("outbound_deliveries").update({ status: "sending", attempts: cur.attempts + 1 })
    .eq("id", deliveryId).in("status", ["pending", "retry"]).lte("next_attempt_at", now).eq("attempts", cur.attempts).select("*"));
  if (!claim.length) return { status: cur.status as DeliveryState };
  const del = claim[0]!;
  const attempt = del.attempts;
  const draft = must(await db.from("reply_drafts").select("body, attachments, conversation_id, conversations(customer_id)").eq("id", del.reply_draft_id).single());
  const customerId = (draft.conversations as { customer_id: string | null } | null)?.customer_id;
  const handle = customerId ? must(await db.from("customer_channels").select("handle").eq("customer_id", customerId).eq("channel", del.channel).limit(1))[0]?.handle : undefined;

  const atts = parseAttachments(draft.attachments);
  let adapter = ADAPTERS[del.channel as ChannelKind];
  let messengerConnId: string | null = null;
  let waDirect: { token: string; phoneId: string; version: string } | null = null;
  if (del.channel === "messenger") {
    const { pageTokenForScope, graphVersionCached } = await import("./meta.server");
    const { conn, token } = await pageTokenForScope(db, del.workspace_id, del.system);
    messengerConnId = conn?.id ?? null;
    adapter = messengerAdapterWith(token, await graphVersionCached(db));
  } else if (del.channel === "whatsapp") {
    // Number linked via Embedded Signup → send with that business's own token; else legacy connector gateway.
    const { pageTokenForScope, graphVersionCached } = await import("./meta.server");
    const { conn, token } = await pageTokenForScope(db, del.workspace_id, del.system, "whatsapp");
    if (conn?.external_id && token) {
      const version = await graphVersionCached(db);
      adapter = whatsappAdapterWith(token, conn.external_id, version);
      waDirect = { token, phoneId: conn.external_id, version };
      messengerConnId = conn.id;
    }
  }
  // Media first (each as its own platform message), then the text. Stops at the first non-accepted outcome.
  const sendAll = async (to: string): Promise<SendOutcome> => {
    if (!(await draftEngineCurrent(db, gate))) return { kind: 'failed_permanent', error: 'المحرك أغلق أو تغير قبل التسليم', httpStatus: null };
    let last: SendOutcome = { kind: "failed_permanent", error: "الرد فارغ", httpStatus: null };
    let acceptedParts = 0;
    if (atts.length) {
      const { signedUrl } = await import("./media.server");
      for (const a of atts) {
        try { last = await adapter.sendMedia(to, a.kind, await signedUrl(db, a.path, 60 * 60)); }
        catch (e) { last = classifyThrown(e); }
        if (last.kind !== "accepted") return protectAcceptedPrefix(last, acceptedParts);
        acceptedParts++;
      }
    }
    if (draft.body.trim()) {
      try { last = await adapter.send(to, draft.body, del.idempotency_key); }
      catch (e) { last = classifyThrown(e); }
      last = protectAcceptedPrefix(last, acceptedParts);
    }
    // Expired/revoked page authorization → mark the connection so the owner sees "reconnect".
    if (messengerConnId && last.kind !== "accepted") {
      const { isMetaAuthError } = await import("@/core/channels/meta");
      if (isMetaAuthError(last.error)) await db.from("channel_connections").update({ status: "disconnected", last_error: "انتهت صلاحية تفويض الصفحة — أعد الربط", last_checked_at: new Date().toISOString() }).eq("id", messengerConnId);
    }
    return last;
  };
  let outcome: SendOutcome;
  if (!handle) outcome = { kind: "failed_permanent", error: "لا يوجد معرّف للعميل على هذه القناة", httpStatus: null };
  else if (del.channel === "whatsapp") {
    const last = must(await db.from("messages").select("created_at").eq("conversation_id", del.conversation_id).eq("direction", "inbound").order("created_at", { ascending: false }).limit(1))[0];
    const { outsideWindowPlan, parseTemplateSetting, templateBody } = await import("@/core/channels/whatsapp");
    const plan = outsideWindowPlan(withinWhatsAppWindow(last?.created_at ?? null), parseTemplateSetting(process.env["WHATSAPP_REENGAGE_TEMPLATE"]));
    if (plan.action === "send_text") outcome = await sendAll(handle);
    else if (plan.action === "fail") outcome = { kind: "failed_permanent", error: plan.error, httpStatus: null };
    else if (waDirect) outcome = await post(`https://graph.facebook.com/${waDirect.version}/${waDirect.phoneId}/messages`, { Authorization: `Bearer ${waDirect.token}` }, templateBody(handle, plan.name, plan.language), (j) => j?.messages?.[0]?.id ?? null);
    else outcome = { kind: "failed_permanent", error: "القوالب تتطلب رقمًا مربوطًا عبر Meta", httpStatus: null };
  } else outcome = await sendAll(handle);

  const next = nextDeliveryState(outcome, attempt, del.max_attempts);
  const err = outcome.kind === "accepted" ? null : outcome.error;
  must(await db.from("delivery_attempts").insert({ workspace_id: del.workspace_id, delivery_id: del.id, attempt, outcome: outcome.kind, http_status: "httpStatus" in outcome ? outcome.httpStatus : null, error: err?.slice(0, 500) ?? null }).select("id"));
  must(await db.from("outbound_deliveries").update({
    status: next.state, last_error: err?.slice(0, 500) ?? null,
    external_message_id: outcome.kind === "accepted" ? outcome.externalId : del.external_message_id,
    next_attempt_at: next.retryInMs != null ? new Date(Date.now() + next.retryInMs).toISOString() : del.next_attempt_at,
  }).eq("id", del.id).select("id"));

  const ts = new Date().toISOString();
  if (outcome.kind === "accepted") {
    const m = await db.from("messages").insert({ workspace_id: del.workspace_id, system: del.system, conversation_id: del.conversation_id, direction: "outbound", body: draft.body, external_id: outcome.externalId, attachments: draft.attachments });
    if (m.error && m.error.code !== "23505") console.error("outbound message log failed", m.error.message);
    must(await db.from("reply_drafts").update({ status: "sent", sent_at: ts }).eq("id", del.reply_draft_id).select("id"));
    await db.from("conversations").update({ last_message_at: ts }).eq("id", del.conversation_id);
    await db.from("channel_connections").update({ last_outbound_at: ts, last_error: null }).eq("workspace_id", del.workspace_id).eq("system", del.system).eq("channel", del.channel);
    const { recordUsage } = await import("./engine.server");
    await recordUsage({ workspace_id: del.workspace_id, system: del.system, metric: `${del.channel}_message_sent`, provider: del.channel, reference: del.id, key: `delivery:${del.id}` });
    await reconcilePendingStatuses(db, del.channel as ChannelKind);
  } else if (next.state === "failed" || next.state === "exhausted") {
    must(await db.from("reply_drafts").update({ status: "send_failed" }).eq("id", del.reply_draft_id).select("id"));
    await db.from("channel_connections").update({ last_error: err?.slice(0, 300) ?? null }).eq("workspace_id", del.workspace_id).eq("system", del.system).eq("channel", del.channel);
  }
  // Messenger thread owned by another app (Meta 2018300): keep the original error, add a separate classification.
  let errorClass: string | null = null, userMessage: string | null = null;
  if (del.channel === "messenger" && err) {
    const { isMetaHandoverLockError, MESSENGER_HANDOVER_CONFLICT, HANDOVER_CONFLICT_MESSAGE } = await import("@/core/channels/meta");
    if (isMetaHandoverLockError(err)) { errorClass = MESSENGER_HANDOVER_CONFLICT; userMessage = HANDOVER_CONFLICT_MESSAGE; }
  }
  if (next.state !== "accepted" && next.state !== "retry")
    await audit(db, { workspace_id: del.workspace_id, system: del.system, action: `delivery.${next.state}`, target: del.id, details: errorClass ? { attempt, error: err, error_class: errorClass, user_message: userMessage } : { attempt, error: err } });
  return errorClass ? { status: next.state, error: err, errorClass } : { status: next.state, error: err };
}

/** Handover status of this workspace/system's Messenger page (scoped by the caller's db client and the filters). */
export async function messengerHandoverAlert(db: DB, workspaceId: string, system: Database["public"]["Enums"]["business_system"], now = Date.now()) {
  const { handoverStatus, HANDOVER_ALERT_WINDOW_MS } = await import("@/core/channels/meta");
  const conn = must(await db.from("channel_connections").select("external_id, display_name, connected_at, last_outbound_at").eq("workspace_id", workspaceId).eq("system", system).eq("channel", "messenger").maybeSingle());
  if (!conn?.external_id) return null;
  const rows = must(await db.from("outbound_deliveries").select("status, last_error, updated_at").eq("workspace_id", workspaceId).eq("system", system).eq("channel", "messenger")
    .in("status", ["failed", "exhausted"]).gte("updated_at", new Date(now - HANDOVER_ALERT_WINDOW_MS).toISOString()).order("updated_at", { ascending: false }).limit(50));
  return handoverStatus(conn, rows, now);
}

/** Apply a platform status callback. Returns false if the outbound row is not known yet (keep pending). */
export async function applyStatus(db: DB, s: StatusUpdate): Promise<boolean> {
  const del = must(await db.from("outbound_deliveries").select("id, status, workspace_id, system, reply_draft_id").eq("channel", s.channel).eq("external_message_id", s.externalId).maybeSingle());
  if (!del) return false;
  const merged = mergeStatus(del.status as DeliveryState, s.status);
  if (merged !== del.status) {
    must(await db.from("outbound_deliveries").update({ status: merged, last_error: s.error }).eq("id", del.id).select("id"));
    if (merged === "failed") await audit(db, { workspace_id: del.workspace_id, system: del.system, action: "delivery.platform_failed", target: del.id, details: { error: s.error } });
  }
  return true;
}

async function reconcilePendingStatuses(db: DB, channel: ChannelKind) {
  const rows = must(await db.from("channel_webhook_events").select("*").eq("channel", channel).eq("status", "pending").like("event", "%status%").order("next_attempt_at").limit(5));
  for (const r of rows) await processWebhookRow(db, r.id);
}

// ---------------- Webhook inbox ----------------
export async function storeWebhook(db: DB, w: { channel: ChannelKind; deliveryId: string; event: string; payload: unknown }) {
  const ins = await db.from("channel_webhook_events").insert({ channel: w.channel, delivery_id: w.deliveryId, event: w.event, payload: w.payload as Json }).select("id, status").maybeSingle();
  if (ins.error && ins.error.code !== "23505") throw new Error(ins.error.message);
  return must(await db.from("channel_webhook_events").select("id, status").eq("channel", w.channel).eq("delivery_id", w.deliveryId).single());
}

/** Process one stored webhook row idempotently. Throws on failure (row stays pending with backoff). */
export async function processWebhookRow(db: DB, id: string) {
  const row = must(await db.from("channel_webhook_events").select("*").eq("id", id).single());
  if (row.status === "processed" || row.status === "ignored") return row.status;
  const attempts = row.attempts + 1;
  try {
    const parsed = row.channel === "messenger" ? parseMessengerPayload(row.payload) : parseWhatsAppPayload(row.payload);
    let ws: string | null = row.workspace_id;
    let unrouted = 0;
    for (const m of parsed.messages) {
      const r = await ingestInbound(db, m);
      if (r.result === "unrouted") unrouted++;
      else if (!ws) ws = (await db.from("channel_connections").select("workspace_id").eq("channel", m.channel).eq("external_id", m.accountId).maybeSingle()).data?.workspace_id ?? null;
    }
    // Page post comments (feed webhook): public reply + private Messenger reply, once per comment id.
    let comments = 0;
    if (row.channel === "messenger") {
      const { handlePageComments } = await import("./comments.server");
      const c = await handlePageComments(db, row.payload);
      comments = c.count;
      if (!ws && c.count) ws = (await db.from("channel_connections").select("workspace_id").eq("channel", "messenger").eq("external_id", String((row.payload as any)?.entry?.[0]?.id ?? "")).maybeSingle()).data?.workspace_id ?? null;
    }
    let unmatched = 0;
    for (const s of parsed.statuses) if (!(await applyStatus(db, s))) unmatched++;
    const ageMs = Date.now() - new Date(row.received_at).getTime();
    // Status for a message not yet recorded: keep pending (up to 1 day), scheduled separately so it can't starve other rows.
    if (unmatched && ageMs < 86_400_000) {
      must(await db.from("channel_webhook_events").update({ status: "pending", attempts, workspace_id: ws, error: "حالة لرسالة غير مسجلة بعد", next_attempt_at: new Date(Date.now() + backoffMs(attempts)).toISOString() }).eq("id", id).select("id"));
      return "pending";
    }
    const empty = !parsed.messages.length && !parsed.statuses.length && !comments;
    // Daily traffic drives auto-close: each processed inbound sweeps idle conversations (throttled), no external scheduler needed.
    if (parsed.messages.length) await sweepIdleThrottled(db);
    must(await db.from("channel_webhook_events").update({ status: empty || (unrouted && unrouted === parsed.messages.length && !parsed.statuses.length && !comments) ? "ignored" : "processed", attempts, workspace_id: ws, error: unrouted ? "حساب غير مربوط بأي مساحة عمل" : null, processed_at: new Date().toISOString() }).eq("id", id).select("id"));
    return "processed";
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await db.from("channel_webhook_events").update({ status: attempts >= MAX_EVENT_ATTEMPTS ? "failed" : "pending", attempts, error: msg, next_attempt_at: new Date(Date.now() + backoffMs(attempts)).toISOString() }).eq("id", id);
    throw new Error(msg);
  }
}

/** Bounded recovery: due webhook rows and due send retries. Called on each webhook hit and from the operations page. */
export async function recoverDue(db: DB, limit = 5) {
  const now = new Date().toISOString();
  const rows = must(await db.from("channel_webhook_events").select("id").eq("status", "pending").lte("next_attempt_at", now).order("next_attempt_at").limit(limit));
  let events = 0, sends = 0;
  for (const r of rows) { try { await processWebhookRow(db, r.id); events++; } catch { /* rescheduled */ } }
  const dels = must(await db.from("outbound_deliveries").select("id").eq("status", "retry").lte("next_attempt_at", now).order("next_attempt_at").limit(limit));
  for (const d of dels) { await attemptDelivery(db, d.id); sends++; }
  const closed = await closeIdleConversations(db).catch(() => 0);
  return { events, sends, closed };
}

/** Runs closeIdleConversations at most once per SWEEP_EVERY_MS per worker; never throws. */
export const SWEEP_EVERY_MS = 60_000;
let lastSweep = 0;
export async function sweepIdleThrottled(db: DB, now = Date.now()) {
  if (now - lastSweep < SWEEP_EVERY_MS) return 0;
  lastSweep = now;
  return closeIdleConversations(db).catch(() => 0);
}

/** Auto-close: open real conversations whose last message is our reply and older than 15 minutes. needs_human/paused stay open. */
export const AUTO_CLOSE_MS = 15 * 60_000;
export async function closeIdleConversations(db: DB, limit = 100) {
  const cutoff = new Date(Date.now() - AUTO_CLOSE_MS).toISOString();
  const convs = must(await db.from("conversations").select("id").eq("status", "open").eq("is_test", false).eq("auto_reply_paused", false).lte("last_message_at", cutoff).limit(limit));
  let n = 0;
  for (const c of convs) {
    const last = must(await db.from("messages").select("direction").eq("conversation_id", c.id).order("created_at", { ascending: false }).limit(1))[0];
    if (last?.direction !== "outbound") continue;
    const r = await db.from("conversations").update({ status: "closed" }).eq("id", c.id).eq("status", "open").lte("last_message_at", cutoff).select("id");
    if (r.data?.length) n++;
  }
  return n;
}

/** Best-effort "typing…" indicator so the customer knows a reply is coming. Never blocks or fails ingestion. */
async function showTyping(db: DB, m: InboundMessage, workspaceId: string, system: Database["public"]["Enums"]["business_system"]) {
  try {
    if (m.channel === "messenger") {
      const { pageTokenForScope, graphVersionCached } = await import("./meta.server");
      const { token } = await pageTokenForScope(db, workspaceId, system);
      if (!token) return;
      const v = await graphVersionCached(db);
      for (const action of ["mark_seen", "typing_on"]) {
        await fetch(`https://graph.facebook.com/${v}/me/messages`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ recipient: { id: m.senderId }, sender_action: action }), signal: AbortSignal.timeout(5000) });
      }
    } else {
      const { typingBody } = await import("@/core/channels/whatsapp");
      const body = JSON.stringify(typingBody(m.externalId));
      // Number linked via Embedded Signup → that business's own token + number; else legacy gateway.
      const { pageTokenForScope, graphVersionCached } = await import("./meta.server");
      const { conn, token } = await pageTokenForScope(db, workspaceId, system, "whatsapp");
      if (conn?.external_id && token && conn.external_id === m.accountId) {
        const v = await graphVersionCached(db);
        await fetch(`https://graph.facebook.com/${v}/${conn.external_id}/messages`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body, signal: AbortSignal.timeout(5000) });
        return;
      }
      const a = process.env["LOVABLE_API_KEY"], b = process.env["WHATSAPP_API_KEY"];
      if (!a || !b) return;
      await fetch(`${WA_GATEWAY}/messages`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${a}`, "X-Connection-Api-Key": b }, body, signal: AbortSignal.timeout(5000) });
    }
  } catch (e) { console.error("typing indicator failed", e instanceof Error ? e.message : e); }
}

// ---------------- Credential checks ----------------
export async function checkCredentials(channel: ChannelKind, externalId: string | null, pageToken?: string | null): Promise<{ ok: boolean; error: string | null; name: string | null }> {
  try {
    if (channel === "messenger") {
      const t = pageToken ?? null;
      if (!t) return { ok: false, error: "لم يتم ربط صفحة Facebook بعد", name: null };
      const r = await fetch(`${GRAPH}/me?fields=id,name`, { headers: { Authorization: `Bearer ${t}` }, signal: AbortSignal.timeout(TIMEOUT) });
      const j: any = await r.json().catch(() => null);
      if (!r.ok) return { ok: false, error: `Meta ${r.status}: ${j?.error?.message ?? "خطأ"}`, name: null };
      if (externalId && String(j?.id) !== externalId) return { ok: false, error: "الرمز يخص صفحة أخرى غير المعرّف المحفوظ", name: j?.name ?? null };
      return { ok: true, error: null, name: j?.name ?? null };
    }
    if (pageToken && externalId) {
      const r = await fetch(`${GRAPH}/${externalId}?fields=display_phone_number,verified_name,quality_rating`, { headers: { Authorization: `Bearer ${pageToken}` }, signal: AbortSignal.timeout(TIMEOUT) });
      const j: any = await r.json().catch(() => null);
      if (!r.ok) return { ok: false, error: `Meta ${r.status}: ${j?.error?.message ?? "خطأ"}`, name: null };
      return { ok: true, error: null, name: `${j?.display_phone_number ?? ""} ${j?.verified_name ?? ""}`.trim() || null };
    }
    const a = process.env["LOVABLE_API_KEY"], b = process.env["WHATSAPP_API_KEY"];
    if (!a || !b) return { ok: false, error: "WhatsApp غير مربوط", name: null };
    const r = await fetch(`${WA_GATEWAY}/phone_number?fields=display_phone_number,id`, { headers: { Authorization: `Bearer ${a}`, "X-Connection-Api-Key": b }, signal: AbortSignal.timeout(TIMEOUT) });
    const j: any = await r.json().catch(() => null);
    if (!r.ok) return { ok: false, error: `WhatsApp ${r.status}: ${JSON.stringify(j).slice(0, 200)}`, name: null };
    if (externalId && String(j?.id) !== externalId) return { ok: false, error: "الرقم المربوط يختلف عن المعرّف المحفوظ", name: j?.display_phone_number ?? null };
    return { ok: true, error: null, name: j?.display_phone_number ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e), name: null };
  }
}
