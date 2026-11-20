// Conversational order taking (server-only). Rules are pure in `src/core/orders/intake.ts`.
// Orders are written with the admin client (members cannot insert orders through RLS) after the conversation was
// read through the caller's client; workspace/system always come from that conversation row.
// The confirmation text is produced only after the order row is saved — never before.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { askMissingText, cancelledText, confirmationText, intakeApplies, mergeDraft, missingSlots, orderReference, orderTotals, parseDraft, parseExtracted, shippingFor, type OrderDraft } from "@/core/orders/intake";
import { detectInjection, draftStatus } from "@/core/response";
import { billedAiCall } from "./billing.server";
import { estimateInputTokens } from "@/core/billing/pricing";

type DB = SupabaseClient<Database>;
type Conv = Database["public"]["Tables"]["conversations"]["Row"];
type Item = Database["public"]["Tables"]["catalog_items"]["Row"];
type Settings = Database["public"]["Tables"]["system_settings"]["Row"];
const j = (v: unknown) => v as Json;
const OPEN: ("pending" | "confirmed")[] = ["pending", "confirmed"];
const MAX_INVALID = 3;

export interface IntakeCtx {
  eventId: string; nodeId: string; evalId: string; executionId: string | null; messageId: string | null; message: string;
  history: { direction: string; body: string }[]; item: Item | null; settings: Settings | null; intent: string | null;
  catalogItems: { id: string; name: string }[];
}

type Outcome =
  | { kind: "reply"; body: string; reason: string; orderId?: string | null }
  | { kind: "handoff"; reason: string };

/** Returns a reply draft id when the message was handled as order taking, or null to continue the normal reply path. */
export async function handleOrderIntake(db: DB, conv: Conv, c: IntakeCtx): Promise<string | null> {
  if (conv.system !== "ecommerce") return null;
  const draft = parseDraft(conv.order_draft);
  const order = conv.order_id
    ? (await db.from("orders").select("id, status, reference, recipient_name, phone, shipping_address, shipping_city, shipping_amount, currency, order_items(id, item_id, item_name, quantity, unit_price)").eq("id", conv.order_id).maybeSingle()).data
    : null;
  const hasOpenOrder = !!order && (OPEN as string[]).includes(order.status);
  if (!intakeApplies({ system: conv.system, intent: c.intent, draftActive: !!draft.active, hasOpenOrder, message: c.message })) return null;

  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const { data: rates } = await db.from("shipping_rates").select("region, price").eq("workspace_id", conv.workspace_id).eq("system", conv.system).limit(100);
  const line = order?.order_items?.[0] ?? null;
  const openOrder = order ? { reference: order.reference, status: order.status, recipient_name: order.recipient_name, phone: order.phone, governorate: order.shipping_city, shipping_address: order.shipping_address, quantity: line?.quantity ?? null } : null;

  let x;
  try {
    const { extractOrderDetails } = await import("@/core/ai/lovable.server");
    const args = { message: c.message, history: c.history, itemName: c.item?.name ?? null, known: stripMeta(draft), openOrder, regions: (rates ?? []).map((r) => r.region) };
    const out = await billedAiCall(scope, { operation: "ai_reply_call", key: `${c.eventId}:${c.nodeId}:order`, reference: c.eventId, estInputTokens: estimateInputTokens(JSON.stringify(args).length + 2000) },
      () => extractOrderDetails(args), (r) => r.usage);
    x = parseExtracted(out.raw);
  } catch (e) {
    console.error("order extraction failed", e instanceof Error ? e.message : e);
    return null; // normal reply path; the writer can never claim a booking (validateReply blocks it)
  }

  let outcome: Outcome | null = null;
  let nextDraft: OrderDraft | null = null;

  if (x.action === "cancel") {
    if (order && hasOpenOrder) {
      await admin().then((a) => a.from("orders").update({ status: "cancelled", status_source: "conversation", status_updated_at: new Date().toISOString() }).eq("id", order.id).eq("workspace_id", conv.workspace_id))
        .then((r) => { if (r.error) throw new Error(r.error.message); });
      outcome = { kind: "reply", body: cancelledText(order.reference), reason: "إلغاء الطلب بطلب العميل", orderId: order.id };
      nextDraft = {};
    } else if (order && !hasOpenOrder) outcome = { kind: "handoff", reason: "العميل يطلب إلغاء طلب لم يعد قابلًا للإلغاء آليًا" };
    else if (draft.active) { outcome = { kind: "reply", body: cancelledText(null), reason: "العميل أوقف الطلب قبل تسجيله" }; nextDraft = {}; }
    else return null;
  } else if (x.action === "modify" && order) {
    if (!hasOpenOrder) outcome = { kind: "handoff", reason: "العميل يطلب تعديل طلب بعد شحنه/إغلاقه" };
    else {
      const base: OrderDraft = { recipient_name: order.recipient_name, phone: order.phone, governorate: order.shipping_city, shipping_address: order.shipping_address, quantity: line?.quantity ?? null };
      const m = mergeDraft(base, x);
      if (m.invalid.length) outcome = { kind: "reply", body: askMissingText(m.draft, m.invalid, m.invalid, c.item?.name ?? line?.item_name ?? null), reason: "بيانات التعديل غير صالحة" };
      else outcome = await updateOrder(conv, order, line, m.draft, rates ?? [], c.settings);
    }
  } else if (x.action === "order" || (draft.active && x.action !== "none")) {
    const fresh = draft.active ? draft : await prefillFromCustomer(db, conv);
    const m = mergeDraft(fresh, x);
    const d: OrderDraft = { ...m.draft, active: true, invalid_count: m.invalid.length ? (draft.invalid_count ?? 0) + 1 : 0 };
    const missing = missingSlots(d);
    if ((d.invalid_count ?? 0) >= MAX_INVALID) { outcome = { kind: "handoff", reason: "بيانات الطلب غير واضحة بعد أكثر من محاولة — تحتاج موظف" }; nextDraft = d; }
    else if (!c.item) {
      const names = c.catalogItems.map((i) => i.name).slice(0, 10);
      const ask = askMissingText(d, missing, m.invalid, null);
      outcome = { kind: "reply", body: `${ask}\nوتحب تطلب أنهي منتج؟${names.length ? ` المتاح: ${names.join("، ")}` : ""}`, reason: "المنتج غير محدد" };
      nextDraft = d;
    } else if (missing.length || m.invalid.length) {
      outcome = { kind: "reply", body: askMissingText(d, missing, m.invalid, c.item.name), reason: `بيانات ناقصة: ${missing.join("، ") || m.invalid.join("، ")}` };
      nextDraft = d;
    } else {
      outcome = await createOrder(db, conv, c.item, d, rates ?? [], c.settings);
      nextDraft = outcome.kind === "reply" ? {} : d;
    }
  } else return null;

  if (nextDraft) {
    const r = await db.from("conversations").update({ order_draft: j(nextDraft) }).eq("id", conv.id);
    if (r.error) console.error("order draft save failed", r.error.message);
    conv.order_draft = j(nextDraft);
  }
  return writeDraft(db, conv, c, outcome!, x.action);
}

function stripMeta(d: OrderDraft) {
  const { active: _a, invalid_count: _i, ...rest } = d;
  return rest;
}

async function admin() {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  return supabaseAdmin;
}

/** Details from this customer's earlier order (phone/address/governorate), so they're never asked twice. */
async function prefillFromCustomer(db: DB, conv: Conv): Promise<OrderDraft> {
  if (!conv.customer_id) return {};
  const { data } = await db.from("customers").select("phone, address, governorate").eq("id", conv.customer_id).maybeSingle();
  if (!data?.address) return {};
  return { phone: data.phone, shipping_address: data.address, governorate: data.governorate };
}

function priceOf(item: Item, d: OrderDraft, rates: { region: string; price: number }[], settings: Settings | null): Outcome | { unit: number; shipping: number; region: string } {
  if (item.price == null || Number(item.price) < 0) return { kind: "handoff", reason: `سعر «${item.name}» غير مسجل — لا يمكن حساب الطلب` };
  const ship = shippingFor(d.governorate!, rates, settings?.default_shipping_fee ?? null);
  if (ship.fee == null) return { kind: "handoff", reason: `لا يوجد سعر شحن مسجل لمحافظة «${d.governorate}» ولا سعر شحن افتراضي` };
  return { unit: Number(item.price), shipping: ship.fee, region: ship.region ?? d.governorate! };
}

async function createOrder(db: DB, conv: Conv, item: Item, d: OrderDraft, rates: { region: string; price: number }[], settings: Settings | null): Promise<Outcome> {
  if (item.status !== "active" || item.workspace_id !== conv.workspace_id || item.system !== conv.system) return { kind: "handoff", reason: "المنتج غير متاح للبيع" };
  const p = priceOf(item, d, rates, settings);
  if ("kind" in p) return p;
  const qty = d.quantity!;
  const t = orderTotals(p.unit, qty, p.shipping);
  const a = await admin();
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  // 1. Customer (create or update)
  let customerId = conv.customer_id;
  const custPatch = { name: d.recipient_name!, phone: d.phone!, address: d.shipping_address!, governorate: d.governorate! };
  if (customerId) {
    const r = await a.from("customers").update(custPatch).eq("id", customerId).eq("workspace_id", conv.workspace_id);
    if (r.error) return { kind: "handoff", reason: `تعذر تحديث بيانات العميل: ${r.error.message}`.slice(0, 300) };
  } else {
    const r = await a.from("customers").insert({ ...scope, ...custPatch, is_test: conv.is_test }).select("id").single();
    if (r.error || !r.data) return { kind: "handoff", reason: `تعذر إنشاء سجل العميل: ${r.error?.message ?? ""}`.slice(0, 300) };
    customerId = r.data.id;
  }
  // 2. Order + 3. lines (compensate if lines fail, so no half order is left)
  const id = crypto.randomUUID();
  const reference = orderReference(id);
  const o = await a.from("orders").insert({
    id, ...scope, system: "ecommerce", customer_id: customerId, conversation_id: conv.id, reference, status: "pending", status_source: "conversation",
    total: t.total, subtotal: t.subtotal, shipping_amount: t.shipping, currency: item.currency || "EGP",
    recipient_name: d.recipient_name!, phone: d.phone!, shipping_address: d.shipping_address!, shipping_city: d.governorate!, notes: d.notes ?? null, is_test: conv.is_test,
  });
  if (o.error) return { kind: "handoff", reason: `تعذر حفظ الطلب: ${o.error.message}`.slice(0, 300) };
  const li = await a.from("order_items").insert({ ...scope, system: "ecommerce", order_id: id, item_id: item.id, item_name: item.name, quantity: qty, unit_price: p.unit, total_price: t.subtotal });
  if (li.error) {
    await a.from("orders").delete().eq("id", id);
    return { kind: "handoff", reason: `تعذر حفظ بنود الطلب: ${li.error.message}`.slice(0, 300) };
  }
  // 4. Link the conversation
  const cu = await a.from("conversations").update({ order_id: id, customer_id: customerId, order_draft: j({}) }).eq("id", conv.id);
  if (cu.error) console.error("conversation order link failed", cu.error.message);
  conv.order_id = id; conv.customer_id = customerId;
  void db;
  return { kind: "reply", orderId: id, reason: "تم تسجيل الطلب في قاعدة البيانات",
    body: confirmationText({ reference, itemName: item.name, quantity: qty, recipient: d.recipient_name!, phone: d.phone!, address: d.shipping_address!, governorate: d.governorate!, ...t }) };
}

async function updateOrder(conv: Conv, order: { id: string; reference: string | null; shipping_city: string | null; shipping_amount: number | null },
  line: { id: string; item_name: string; unit_price: number | null } | null, d: OrderDraft, rates: { region: string; price: number }[], settings: Settings | null): Promise<Outcome> {
  if (!line || line.unit_price == null) return { kind: "handoff", reason: "الطلب بدون بنود مسعّرة — التعديل يحتاج موظف" };
  const missing = missingSlots(d);
  if (missing.length) return { kind: "handoff", reason: `بيانات الطلب بعد التعديل ناقصة: ${missing.join("، ")}` };
  let shipping = Number(order.shipping_amount ?? 0);
  if (d.governorate !== order.shipping_city || order.shipping_amount == null) {
    const s = shippingFor(d.governorate!, rates, settings?.default_shipping_fee ?? null);
    if (s.fee == null) return { kind: "handoff", reason: `لا يوجد سعر شحن مسجل لمحافظة «${d.governorate}»` };
    shipping = s.fee;
  }
  const t = orderTotals(Number(line.unit_price), d.quantity!, shipping);
  const a = await admin();
  const r = await a.from("orders").update({ recipient_name: d.recipient_name!, phone: d.phone!, shipping_address: d.shipping_address!, shipping_city: d.governorate!, ...(d.notes ? { notes: d.notes } : {}),
    subtotal: t.subtotal, shipping_amount: t.shipping, total: t.total }).eq("id", order.id).eq("workspace_id", conv.workspace_id).in("status", OPEN).select("id");
  if (r.error || !r.data?.length) return { kind: "handoff", reason: `تعذر تعديل الطلب: ${r.error?.message ?? "الطلب لم يعد مفتوحًا"}`.slice(0, 300) };
  const li = await a.from("order_items").update({ quantity: d.quantity!, total_price: t.subtotal }).eq("id", line.id);
  if (li.error) return { kind: "handoff", reason: `تعذر تعديل بنود الطلب: ${li.error.message}`.slice(0, 300) };
  if (conv.customer_id) await a.from("customers").update({ name: d.recipient_name!, phone: d.phone!, address: d.shipping_address!, governorate: d.governorate! }).eq("id", conv.customer_id).eq("workspace_id", conv.workspace_id);
  return { kind: "reply", orderId: order.id, reason: "تعديل بيانات الطلب بطلب العميل",
    body: confirmationText({ updated: true, reference: order.reference ?? orderReference(order.id), itemName: line.item_name, quantity: d.quantity!, recipient: d.recipient_name!, phone: d.phone!, address: d.shipping_address!, governorate: d.governorate!, ...t }) };
}

async function writeDraft(db: DB, conv: Conv, c: IntakeCtx, o: Outcome, action: string): Promise<string> {
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  let mode: "auto" | "review" | "human" = "human";
  let hold: string | null = o.reason;
  if (o.kind === "reply") {
    mode = c.settings?.auto_reply_enabled ? "auto" : "review";
    hold = null;
    if (mode === "auto" && detectInjection(c.message)) { mode = "review"; hold = "رسالة العميل تحاول تغيير التعليمات — تحتاج مراجعة"; }
  } else {
    const r = await db.from("conversations").update({ auto_reply_paused: true, status: "needs_human" }).eq("id", conv.id);
    if (r.error) console.error("handover failed", r.error.message);
    conv.auto_reply_paused = true;
  }
  const gl = await db.from("guidance_decisions").insert({ ...scope, conversation_id: conv.id, event_id: c.eventId, path: "analyze_fetch_compose", path_reason: "أخذ الطلب من المحادثة",
    card_ids: [], data_needed: j([]), data_status: j({ order_intake: { action, order_id: o.kind === "reply" ? o.orderId ?? null : null, draft: conv.order_draft } }),
    decision: j({ action: o.kind === "reply" ? "reply" : "handoff", reason: o.reason, mode }) });
  if (gl.error) console.error("guidance decision log failed", gl.error.message);
  const sources = o.kind === "reply" && c.item ? [{ id: `item:${c.item.id}`, kind: "item", title: c.item.name }] : [];
  const row = await db.from("reply_drafts").insert({
    ...scope, conversation_id: conv.id, message_id: c.messageId, event_id: c.eventId, intent_evaluation_id: c.evalId, execution_id: c.executionId,
    node_id: c.nodeId, origin: "engine", mode, body: o.kind === "reply" ? o.body : "", sources: j(sources), hold_reason: hold, status: draftStatus(mode), attachments: j([]),
  }).select("id").single();
  if (row.error || !row.data) throw new Error(row.error?.message ?? "تعذر حفظ الرد");
  return row.data.id;
}
