// Store-owner support assistant (server-only). Read-only account snapshot + one billed AI call.
// Every account read goes through the caller's own client (RLS as the user) and is filtered by the active
// workspace_id + system, so the assistant only ever sees what this owner may see. Nothing here writes account data.
import type { SupabaseClient } from "@supabase/supabase-js";
import { streamText, type ModelMessage } from "ai";
import type { Database } from "@/integrations/supabase/types";
import { compactJson, inquiryInstructions, parseInquiryAnswer, type Diagnosis } from "@/core/inquiry";

type DB = SupabaseClient<Database>;
type Sys = Database["public"]["Enums"]["business_system"];
type Section = { available: true; rows: unknown } | { available: false; reason: string };

const DAY = 86_400_000;
const since = (days: number) => new Date(Date.now() - days * DAY).toISOString();

/** Run one read; a refused or failed read is reported as unavailable (never guessed, never thrown). */
async function read(run: () => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<Section> {
  try {
    const r = await run();
    if (r.error) return { available: false, reason: r.error.code === "42501" ? "لا تملك صلاحية الاطلاع على هذا السجل" : "تعذر قراءة هذا السجل" };
    return { available: true, rows: r.data ?? [] };
  } catch { return { available: false, reason: "تعذر قراءة هذا السجل" }; }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Read-only snapshot of the owner's account, scoped to workspace + system. Targeted lookups follow ids/phones in the question. */
export async function buildInquiryContext(db: DB, ws: string, sys: Sys, question: string) {
  const [
    workspace, settings, channels, items, variants, itemKnowledge, itemFieldValues, cards, knowledge, shipping,
    ordersRecent, ordersMonth, bookings, customersCount, convOpen, convHuman, convRecent,
    drafts, intents, engineFails, workflowRuns, deliveries, comments, audit,
    account, ledger, charges, deposits,
  ] = await Promise.all([
    read(() => db.from("workspaces").select("name, system, status, created_at").eq("id", ws).maybeSingle()),
    read(() => db.from("system_settings").select("ai_tone, ai_language, ai_instructions, auto_reply_enabled, handoff_rules, reply_debounce_ms, default_shipping_fee, followup_settings").eq("workspace_id", ws).eq("system", sys).maybeSingle()),
    read(() => db.from("channel_connections").select("channel, display_name, status, last_error, last_inbound_at, last_outbound_at, webhook_subscribed, granted_scopes, connected_at").eq("workspace_id", ws).eq("system", sys)),
    read(() => db.from("catalog_items").select("*").eq("workspace_id", ws).eq("system", sys).order("created_at", { ascending: false }).limit(150)),
    read(() => db.from("item_variants").select("*").eq("workspace_id", ws).eq("system", sys).order("sort_order").limit(500)),
    read(() => db.from("item_knowledge").select("*").eq("workspace_id", ws).eq("system", sys).order("created_at", { ascending: false }).limit(500)),
    read(() => db.from("record_field_values").select("record_id, scope, value, data_fields(label, field_key)").eq("workspace_id", ws).eq("system", sys).in("scope", ["item", "variant"]).limit(1000)),
    read(() => db.from("guidance_cards").select("*").eq("workspace_id", ws).eq("system", sys).order("updated_at", { ascending: false }).limit(250)),
    read(() => db.from("workspace_knowledge").select("*").eq("workspace_id", ws).eq("system", sys).order("updated_at", { ascending: false }).limit(100)),
    read(() => db.from("shipping_rates").select("region, price").eq("workspace_id", ws).eq("system", sys).limit(40)),
    read(() => db.from("orders").select("id, reference, status, status_source, total, subtotal, shipping_amount, currency, recipient_name, shipping_city, created_at, status_updated_at, customers(name)").eq("workspace_id", ws).eq("system", sys).eq("is_test", false).order("created_at", { ascending: false }).limit(15)),
    read(() => db.from("orders").select("status, total").eq("workspace_id", ws).eq("system", sys).eq("is_test", false).gte("created_at", since(30)).limit(1000)),
    read(() => db.from("bookings").select("id, status, scheduled_at, created_at, notes").eq("workspace_id", ws).eq("system", sys).order("created_at", { ascending: false }).limit(15)),
    read(() => db.from("customers").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("system", sys).eq("is_test", false).then((r) => ({ data: { count: r.count }, error: r.error }))),
    read(() => db.from("conversations").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("system", sys).eq("is_test", false).eq("status", "open").then((r) => ({ data: { count: r.count }, error: r.error }))),
    read(() => db.from("conversations").select("id", { count: "exact", head: true }).eq("workspace_id", ws).eq("system", sys).eq("is_test", false).eq("status", "needs_human").then((r) => ({ data: { count: r.count }, error: r.error }))),
    read(() => db.from("conversations").select("id, channel, status, auto_reply_paused, pause_reason, last_message_at, customers(name)").eq("workspace_id", ws).eq("system", sys).eq("is_test", false).order("last_message_at", { ascending: false, nullsFirst: false }).limit(10)),
    read(() => db.from("reply_drafts").select("conversation_id, body, status, mode, origin, hold_reason, sources, created_at, sent_at").eq("workspace_id", ws).eq("system", sys).order("created_at", { ascending: false }).limit(20)),
    read(() => db.from("intent_evaluations").select("conversation_id, message_intent, general_intent, primary_intent, situations, needs, needs_human, created_at").eq("workspace_id", ws).eq("system", sys).order("created_at", { ascending: false }).limit(12)),
    read(() => db.from("engine_events").select("conversation_id, event_type, status, error, attempts, created_at").eq("workspace_id", ws).eq("system", sys).in("status", ["failed", "skipped"]).order("created_at", { ascending: false }).limit(20)),
    read(() => db.from("workflow_executions").select("id, conversation_id, status, current_node, error, step_count, updated_at, workflow_execution_steps(node_type, outcome, reason, created_at)").eq("workspace_id", ws).eq("system", sys).order("updated_at", { ascending: false }).limit(10)),
    read(() => db.from("outbound_deliveries").select("conversation_id, channel, status, attempts, last_error, updated_at").eq("workspace_id", ws).eq("system", sys).in("status", ["failed", "exhausted", "unknown", "retry"]).order("updated_at", { ascending: false }).limit(20)),
    read(() => db.from("facebook_comment_events").select("from_name, message, status, error, reply_source, created_at").eq("workspace_id", ws).eq("system", sys).order("created_at", { ascending: false }).limit(10)),
    read(() => db.from("audit_logs").select("action, target, details, created_at").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(30)),
    read(() => db.from("ai_accounts").select("balance_egp, held_egp, trial_tokens_remaining, trial_tokens_held, trial_tokens_granted, support_percent, total_deposits_egp, total_charged_egp, total_support_egp, updated_at").eq("workspace_id", ws).maybeSingle()),
    read(() => db.from("ai_ledger").select("kind, amount_egp, balance_after, source, description, reference, created_at").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(30)),
    read(() => db.from("ai_usage_charges").select("operation, model, status, input_tokens, output_tokens, gross_charge_egp, rady_ads_support_egp, user_charge_egp, uncollected_egp, trial_tokens_used, support_percent, failure_reason, created_at").eq("workspace_id", ws).gte("created_at", since(30)).order("created_at", { ascending: false }).limit(300)),
    read(() => db.from("deposit_requests").select("amount_egp, status, rejection_reason, created_at, reviewed_at").eq("workspace_id", ws).order("created_at", { ascending: false }).limit(10)),
  ]);

  // Aggregates computed from the rows above (sources stay visible in the snapshot).
  const monthOrders = ordersMonth.available ? (ordersMonth.rows as { status: string; total: number | null }[]) : [];
  const ordersByStatus = monthOrders.reduce<Record<string, { count: number; total: number }>>((m, o) => {
    const k = (m[o.status] ??= { count: 0, total: 0 }); k.count++; k.total += Number(o.total ?? 0); return m;
  }, {});
  const chargeRows = charges.available ? (charges.rows as { operation: string; user_charge_egp: number; gross_charge_egp: number; rady_ads_support_egp: number; trial_tokens_used: number }[]) : [];
  const usageByOperation = chargeRows.reduce<Record<string, { count: number; charged_egp: number; gross_egp: number; support_egp: number; trial_tokens: number }>>((m, c) => {
    const k = (m[c.operation] ??= { count: 0, charged_egp: 0, gross_egp: 0, support_egp: 0, trial_tokens: 0 });
    k.count++; k.charged_egp += Number(c.user_charge_egp ?? 0); k.gross_egp += Number(c.gross_charge_egp ?? 0); k.support_egp += Number(c.rady_ads_support_egp ?? 0); k.trial_tokens += Number(c.trial_tokens_used ?? 0);
    return m;
  }, {});

  const focus = await focusedLookups(db, ws, sys, question);

  return {
    scope_note: "كل البيانات التالية مقيدة بحساب التاجر الحالي ونظامه فقط.",
    now: new Date().toISOString(),
    account: { workspace, settings, channels },
    catalog: { items, variants, item_knowledge: itemKnowledge, custom_field_values: itemFieldValues, shipping_rates: shipping },
    guidance: { cards, policies_faq: knowledge },
    operations: { recent_orders: ordersRecent, orders_last_30_days_by_status: { available: ordersMonth.available, rows: ordersByStatus }, recent_bookings: sys === "services" ? bookings : { available: false, reason: "غير مستخدم في المتاجر" } },
    customers_and_conversations: { customers_count: customersCount, open_conversations: convOpen, needs_human: convHuman, recent_conversations: convRecent },
    bot_replies: { recent_replies: drafts, recent_intent_analysis: intents },
    logs: { failed_or_skipped_events: engineFails, workflow_runs: workflowRuns, delivery_problems: deliveries, facebook_comments: comments, activity_log: audit },
    finance: {
      how_charges_work: "كل عملية ذكاء اصطناعي تحجز رصيدًا تقديريًا، ثم يُخصم المبلغ الفعلي حسب التوكنز المستهلكة (user_charge_egp) ويُعاد الباقي. support_egp = دعم المنصة المخصوم من التكلفة. trial_tokens = توكنز تجريبية مجانية.",
      ai_account: account, ledger_latest_30: ledger, usage_last_30_days_by_operation: { available: charges.available, rows: usageByOperation }, usage_latest: { available: charges.available, rows: chargeRows.slice(0, 25) }, deposit_requests: deposits,
    },
    focused: focus,
  };
}

/** Details for any conversation/order/customer the owner points to (ids or phone numbers in the question). */
async function focusedLookups(db: DB, ws: string, sys: Sys, q: string) {
  const ids = [...new Set(q.match(UUID) ?? [])].slice(0, 3);
  const phones = [...new Set((q.match(/\+?\d[\d\s-]{6,16}\d/g) ?? []).map((p) => p.replace(/\D/g, "")).filter((p) => p.length >= 7))].slice(0, 2);
  const refs = [...new Set(q.match(/#?[A-Z]{1,4}-?\d{3,10}/g) ?? [])].map((r) => r.replace(/^#/, "")).slice(0, 3);
  if (!ids.length && !phones.length && !refs.length) return null;
  const convIds = new Set<string>(ids);
  const out: Record<string, Section> = {};
  if (phones.length) {
    out["customers_by_phone"] = await read(() => db.from("customers").select("id, name, phone, governorate, created_at").eq("workspace_id", ws).eq("system", sys).or(phones.map((p) => `phone.ilike.%${p.slice(-9)}%`).join(",")).limit(5));
    const custIds = out["customers_by_phone"].available ? (out["customers_by_phone"].rows as { id: string }[]).map((c) => c.id) : [];
    if (custIds.length) {
      const c = await db.from("conversations").select("id").eq("workspace_id", ws).eq("system", sys).in("customer_id", custIds).order("last_message_at", { ascending: false }).limit(2);
      for (const r of c.data ?? []) convIds.add(r.id);
    }
  }
  if (refs.length) out["orders_by_reference"] = await read(() => db.from("orders").select("*, order_items(item_name, quantity, unit_price, total_price)").eq("workspace_id", ws).eq("system", sys).in("reference", refs).limit(5));
  if (ids.length) out["orders_by_id"] = await read(() => db.from("orders").select("*, order_items(item_name, quantity, unit_price, total_price)").eq("workspace_id", ws).eq("system", sys).in("id", ids));
  for (const id of [...convIds].slice(0, 3)) {
    out[`conversation_${id}`] = await read(async () => {
      const [conv, msgs, dr, ev, ie] = await Promise.all([
        db.from("conversations").select("id, channel, status, auto_reply_paused, pause_reason, item_id, customers(name, phone)").eq("workspace_id", ws).eq("system", sys).eq("id", id).maybeSingle(),
        db.from("messages").select("direction, body, created_at, attachments").eq("workspace_id", ws).eq("conversation_id", id).order("created_at", { ascending: false }).limit(30),
        db.from("reply_drafts").select("body, status, mode, hold_reason, sources, created_at").eq("workspace_id", ws).eq("conversation_id", id).order("created_at", { ascending: false }).limit(10),
        db.from("engine_events").select("event_type, status, error, created_at").eq("workspace_id", ws).eq("conversation_id", id).order("created_at", { ascending: false }).limit(15),
        db.from("intent_evaluations").select("message_intent, primary_intent, situations, needs, created_at").eq("workspace_id", ws).eq("conversation_id", id).order("created_at", { ascending: false }).limit(8),
      ]);
      if (conv.error || !conv.data) return { data: null, error: conv.error ?? { message: "not found" } };
      return { data: { conversation: conv.data, messages_newest_first: msgs.data ?? [], replies: dr.data ?? [], events: ev.data ?? [], intent: ie.data ?? [] }, error: null };
    });
  }
  return out;
}

export type InquiryTurn = { role: "owner" | "assistant"; text: string };

/** One assistant answer: thread history for context, current question (+ optional screenshot URL), account snapshot. */
export async function answerInquiry(a: { sys: Sys; history: InquiryTurn[]; question: string; imageUrl: string | null; context: unknown }): Promise<{ markdown: string; diagnosis: Diagnosis | null; usage: { model: string; inputTokens: number | null; outputTokens: number | null } }> {
  const { resolveAi } = await import("@/core/ai/lovable.server");
  const { extractJson } = await import("@/core/ai/json");
  const ai = await resolveAi();
  if (!ai) throw new Error("مزود الذكاء الاصطناعي غير متاح");
  const messages: ModelMessage[] = a.history.slice(-12).map((m) => (m.role === "owner"
    ? { role: "user" as const, content: m.text.slice(0, 3000) }
    : { role: "assistant" as const, content: m.text.slice(0, 3000) }));
  const intro = `بيانات الحساب (JSON، للقراءة فقط):\n${compactJson(a.context, 200_000, 4_000)}\n\nسؤال صاحب المتجر الآن:\n${a.question || "(أرسل صورة بدون نص — اقرأها وحدد المطلوب)"}`;
  messages.push({ role: "user", content: a.imageUrl ? [{ type: "text", text: intro }, { type: "image", image: new URL(a.imageUrl) }] : intro });
  const providerOptions = (ai.provider === "lovable" ? { openai: { store: false, forceReasoning: true, reasoningEffort: "low" } } : { openai: { store: false } }) as never;
  const result = streamText({ model: ai.client.responses(ai.model), instructions: inquiryInstructions(a.sys), messages, maxRetries: 0, providerOptions });
  let text: string;
  try { text = await result.text; } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("402")) throw new Error("نفد رصيد الذكاء الاصطناعي");
    if (msg.includes("429")) throw new Error("تم تجاوز حد الطلبات، حاول بعد قليل");
    throw new Error("خدمة الذكاء الاصطناعي غير متاحة مؤقتًا، حاول بعد قليل");
  }
  const u = await Promise.resolve(result.usage).catch(() => null);
  let raw: unknown = null;
  try { raw = extractJson(text); } catch { raw = null; }
  const parsed = parseInquiryAnswer(raw, raw ? "" : text);
  return { ...parsed, usage: { model: ai.model, inputTokens: u?.inputTokens ?? null, outputTokens: u?.outputTokens ?? null } };
}
