// Stage 10 record executor: preserves verified database actions independently of reply generation.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import type { ActionDecision } from '@/core/engine2/pipeline';
import { buildActionResult, type RecordExecution } from '@/core/engine2/execution';
import { CUSTOMER_EDITABLE_STATUSES, customerCanEdit, missingSlots, normalizeEgyptPhone, orderReference, orderTotals, resolveShipping } from "@/core/orders/intake";
import { orderUnitPrice } from "@/core/orders/pricing";
import { ACTIVE_ORDER_STATUSES } from "@/core/orders/lifecycle";

type DB = SupabaseClient<Database>;
type Conv = Database["public"]["Tables"]["conversations"]["Row"];
const j = (v: unknown) => v as Json;
const OPEN = [...CUSTOMER_EDITABLE_STATUSES];

const pickStr = (o: Record<string, unknown>, keys: string[]): string | null => {
  for (const k of keys) {
    const v = o[k];
    if (typeof v === "string" && v.trim() && v.trim() !== "غير محدد" && v.trim() !== "لا يوجد") return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return null;
};
const pickNum = (o: Record<string, unknown>, keys: string[]): number | null => {
  for (const k of keys) {
    const n = Number(o[k]);
    if (Number.isFinite(n) && n > 0) return Math.floor(n);
  }
  return null;
};

export async function executeRecordAction(db: DB, conv: Conv, decision: ActionDecision, itemId: string | null): Promise<RecordExecution> {
  const action = decision.action || (decision.decision === 'تصعيد لموظف بشري' ? 'escalate' : '');
  const plan = { actionKind: action, actionLabel: action, inputs: decision.inputs };
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const scope = { workspace_id: conv.workspace_id, system: conv.system };
  const inp = plan.inputs;

  if (["cancel_order", "update_order"].includes(action) && !conv.customer_id) {
    return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "العميل غير مرتبط بالمحادثة", resultingData: {}, confirmed: false, confirmationNote: "لم ينفذ إجراء", failureReason: "يلزم عميل موثق قبل تغيير الطلب", nextStep: "تصعيد", ranAction: false });
  }
  if (plan.actionKind === "escalate") {
    const up = await supabaseAdmin.from("conversations").update({ auto_reply_paused: true, status: "needs_human" }).eq("id", conv.id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).select("id, status, auto_reply_paused").maybeSingle();
    if (up.error || !up.data) {
      return buildActionResult({ decision, status: "فشل", executedAction: plan.actionLabel, resultText: "فشل تحديث حالة المحادثة للتصعيد", resultingData: {}, confirmed: false, confirmationNote: "لم يتأكد حفظ التصعيد", failureReason: up.error?.message ?? "المحادثة غير موجودة", nextStep: "إعادة محاولة", ranAction: true });
    }
    const event = await supabaseAdmin.from("conversation_events").insert({ ...scope, conversation_id: conv.id, event: "handover", details: j({ reason: decision.purpose, stage: "stage10" }) });
    if (event.error) return buildActionResult({ decision, status: "فشل", executedAction: "escalate", resultText: "توقفت المحادثة لكن تعذر توثيق التصعيد", resultingData: { conversation: up.data }, confirmed: false, confirmationNote: "التصعيد غير مكتمل", failureReason: event.error.message, nextStep: "تصعيد", ranAction: true });
    return buildActionResult({ decision, status: "نجح", executedAction: "إيقاف الرد التلقائي وتحويل المحادثة لموظف بشري", resultText: "تم تصعيد المحادثة بنجاح وتأكيد حالتها", resultingData: { conversation_id: up.data.id, status: up.data.status, auto_reply_paused: up.data.auto_reply_paused }, confirmed: true, confirmationNote: "تم التحقق من تحديث حالة المحادثة إلى needs_human", nextStep: "تصعيد", ranAction: true });
  }

  if (plan.actionKind === "update_customer") {
    const patch: Database["public"]["Tables"]["customers"]["Update"] = {};
    const name = pickStr(inp, ["name", "recipient_name", "الاسم", "اسم_العميل"]);
    const phone = pickStr(inp, ["phone", "الرقم", "الهاتف", "رقم_الهاتف"]);
    const address = pickStr(inp, ["address", "shipping_address", "العنوان"]);
    const gov = pickStr(inp, ["governorate", "shipping_city", "المحافظة"]);
    if (name) patch.name = name;
    if (phone) patch.phone = phone;
    if (address) patch.address = address;
    if (gov) patch.governorate = gov;
    if (!Object.keys(patch).length) {
      return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "لا توجد حقول صالحة لتحديث بيانات العميل", resultingData: {}, confirmed: false, confirmationNote: "التحقق رفض التحديث الفارغ", failureReason: "بيانات العميل المطلوب تحديثها غير محددة", nextStep: "استكمال", ranAction: false });
    }
    if (conv.customer_id) {
      const r = await supabaseAdmin.from("customers").update(patch).eq("id", conv.customer_id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).select("id, name, phone, address, governorate").maybeSingle();
      if (r.error || !r.data) return buildActionResult({ decision, status: "فشل", executedAction: "تحديث بيانات العميل", resultText: "فشل حفظ بيانات العميل", resultingData: {}, confirmed: false, confirmationNote: "لم يتأكد التحديث", failureReason: r.error?.message ?? "سجل العميل غير موجود", nextStep: "إعادة محاولة", ranAction: true });
      return buildActionResult({ decision, status: "نجح", executedAction: "تحديث بيانات العميل", resultText: "تم تحديث بيانات العميل والتحقق منها", resultingData: { customer: r.data }, confirmed: true, confirmationNote: "تم تأكيد البيانات المحفوظة في قاعدة البيانات", nextStep: "تسليم", ranAction: true });
    }
    if (!name) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "اسم العميل غير محدد", resultingData: {}, confirmed: false, confirmationNote: "لم يخمن اسم", failureReason: "اسم العميل مطلوب لإنشاء سجله", nextStep: "استكمال", ranAction: false });
    const ins = await supabaseAdmin.from("customers").insert({ ...scope, name, ...patch, is_test: conv.is_test }).select("id, name, phone, address, governorate").single();
    if (ins.error || !ins.data) return buildActionResult({ decision, status: "فشل", executedAction: "إنشاء سجل عميل", resultText: "فشل إنشاء سجل العميل", resultingData: {}, confirmed: false, confirmationNote: "لم يتأكد الإنشاء", failureReason: ins.error?.message ?? "خطأ غير معروف", nextStep: "إعادة محاولة", ranAction: true });
    const link = await supabaseAdmin.from("conversations").update({ customer_id: ins.data.id }).eq("id", conv.id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).select("id,customer_id").maybeSingle();
    if (link.error || link.data?.customer_id !== ins.data.id) return buildActionResult({ decision, status: "فشل", executedAction: "update_customer", resultText: "حُفظ العميل ولكن لم يتأكد ربطه بالمحادثة", resultingData: { customer: ins.data }, confirmed: false, confirmationNote: "الربط غير مكتمل", failureReason: link.error?.message ?? "فشل ربط العميل", nextStep: "تصعيد", ranAction: true });
    return buildActionResult({ decision, status: "نجح", executedAction: "إنشاء وربط سجل العميل", resultText: "تم إنشاء سجل العميل وربطه بالمحادثة", resultingData: { customer: ins.data }, confirmed: true, confirmationNote: "تم تأكيد السجل المحفوظ", nextStep: "تسليم", ranAction: true });
  }

  if (plan.actionKind === "cancel_order") {
    if (!conv.customer_id) throw new Error('العميل الموثق مطلوب');
    const orderId = conv.order_id ?? (conv.customer_id ? (await db.from("orders").select("id").eq("customer_id", conv.customer_id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("is_test", conv.is_test).eq("is_active", true).order("created_at", { ascending: false }).limit(1).maybeSingle()).data?.id ?? null : null);
    if (!orderId) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "لا يوجد طلب مرتبط لإلغائه", resultingData: {}, confirmed: false, confirmationNote: "لم يُعثر على الطلب", failureReason: "لا يوجد طلب مسجل لهذه المحادثة أو العميل", nextStep: "تصعيد", ranAction: false });
    const cur = await db.from("orders").select("id, reference, status").eq("id", orderId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", conv.customer_id).eq("is_test", conv.is_test).eq("is_active", true).maybeSingle();
    if (!cur.data || !customerCanEdit(cur.data.status)) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "الطلب في حالة لا تسمح بالإلغاء التلقائي", resultingData: { order_id: orderId, status: cur.data?.status ?? null }, confirmed: false, confirmationNote: "الحالة تمنع الإلغاء", failureReason: "لا يمكن إلغاء الطلب بعد هذه المرحلة تلقائيًا", nextStep: "تصعيد", ranAction: false });
    const up = await supabaseAdmin.from("orders").update({ status: "cancelled", status_source: "conversation" }).eq("id", orderId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", conv.customer_id).eq("is_test", conv.is_test).eq("is_active", true).in("status", OPEN).select("id, reference, status").maybeSingle();
    if (up.error || !up.data) return buildActionResult({ decision, status: "فشل", executedAction: "إلغاء الطلب", resultText: "تعذر تنفيذ إلغاء الطلب", resultingData: {}, confirmed: false, confirmationNote: "لم يتأكد الإلغاء", failureReason: up.error?.message ?? "تغيرت حالة الطلب", nextStep: "تصعيد", ranAction: true });
    return buildActionResult({ decision, status: "نجح", executedAction: "إلغاء الطلب", resultText: "تم إلغاء الطلب وتأكيد حالته الجديدة", resultingData: { order: up.data }, confirmed: true, confirmationNote: "تم التحقق من تغيير حالة الطلب إلى cancelled", nextStep: "تسليم", ranAction: true });
  }

  if (plan.actionKind === "update_order") {
    if (!conv.customer_id) throw new Error('العميل الموثق مطلوب');
    const orderId = conv.order_id ?? (conv.customer_id ? (await db.from("orders").select("id").eq("customer_id", conv.customer_id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("is_test", conv.is_test).eq("is_active", true).order("created_at", { ascending: false }).limit(1).maybeSingle()).data?.id ?? null : null);
    if (!orderId) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "لا يوجد طلب مرتبط لتعديله", resultingData: {}, confirmed: false, confirmationNote: "لم يُعثر على الطلب", failureReason: "لا يوجد طلب مسجل لتعديله", nextStep: "تصعيد", ranAction: false });
    const cur = await db.from("orders").select("id, reference, status, shipping_amount, order_items(id, unit_price, quantity)").eq("id", orderId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", conv.customer_id).eq("is_test", conv.is_test).eq("is_active", true).maybeSingle();
    if (!cur.data || !customerCanEdit(cur.data.status)) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "الطلب في حالة لا تسمح بالتعديل التلقائي", resultingData: { order_id: orderId, status: cur.data?.status ?? null }, confirmed: false, confirmationNote: "الحالة تمنع التعديل", failureReason: "لا يمكن تعديل الطلب بعد هذه المرحلة تلقائيًا", nextStep: "تصعيد", ranAction: false });
    const patch: Database["public"]["Tables"]["orders"]["Update"] = {};
    const name = pickStr(inp, ["recipient_name", "name", "الاسم"]);
    const phone = pickStr(inp, ["phone", "الرقم", "الهاتف"]);
    const addr = pickStr(inp, ["shipping_address", "address", "العنوان"]);
    const gov = pickStr(inp, ["governorate", "shipping_city", "المحافظة"]);
    const notes = pickStr(inp, ["notes", "ملاحظات"]);
    const qty = pickNum(inp, ["quantity", "الكمية", "العدد"]);
    if (name) patch.recipient_name = name;
    if (phone) patch.phone = phone;
    if (addr) patch.shipping_address = addr;
    if (gov) patch.shipping_city = gov;
    if (notes) patch.notes = notes;
    const line = cur.data.order_items?.[0] ?? null;
    if (qty && (cur.data.order_items?.length !== 1 || !line || line.unit_price == null)) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "لا يمكن تحديد بند واحد لتعديل كميته بأمان", resultingData: {}, confirmed: false, confirmationNote: "لم يعدل أي بند", failureReason: "يلزم تحديد البند وسعره قبل تعديل الكمية", nextStep: "تصعيد", ranAction: false });
    if (qty && line && line.unit_price != null) {
      const t = orderTotals(Number(line.unit_price), qty, Number(cur.data.shipping_amount ?? 0));
      patch.subtotal = t.subtotal; patch.total = t.total;
    }
    if (!Object.keys(patch).length && !qty) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "لا توجد تعديلات محددة لتنفيذها", resultingData: {}, confirmed: false, confirmationNote: "التعديلات غير محددة", failureReason: "لم تُحدد الحقول المطلوب تعديلها", nextStep: "استكمال", ranAction: false });
    const up = await supabaseAdmin.from("orders").update(patch).eq("id", orderId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("customer_id", conv.customer_id).eq("is_test", conv.is_test).eq("is_active", true).in("status", OPEN).select("id, reference, recipient_name, phone, shipping_address, shipping_city, total, status").maybeSingle();
    if (up.error || !up.data) return buildActionResult({ decision, status: "فشل", executedAction: "تعديل الطلب", resultText: "تعذر تحديث بيانات الطلب", resultingData: {}, confirmed: false, confirmationNote: "لم يتأكد التعديل", failureReason: up.error?.message ?? "تغيرت حالة الطلب", nextStep: "تصعيد", ranAction: true });
    if (qty && line && line.unit_price != null) {
      const savedLine = await supabaseAdmin.from("order_items").update({ quantity: qty, total_price: Number(line.unit_price) * qty }).eq("id", line.id).eq("order_id", orderId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).select("id,quantity,total_price").maybeSingle();
      if (savedLine.error || savedLine.data?.quantity !== qty) return buildActionResult({ decision, status: "فشل", executedAction: "update_order", resultText: "حُفظت بيانات الطلب لكن لم يتأكد تعديل البند", resultingData: { order: up.data }, confirmed: false, confirmationNote: "تعديل غير مكتمل؛ لا يدعي نجاحه", failureReason: savedLine.error?.message ?? "لم يتأكد حفظ الكمية", nextStep: "تصعيد", ranAction: true });
    }
    return buildActionResult({ decision, status: "نجح", executedAction: "تعديل الطلب", resultText: "تم تعديل بيانات الطلب وتأكيدها", resultingData: { order: up.data }, confirmed: true, confirmationNote: "تم التحقق من حفظ تعديلات الطلب", nextStep: "تسليم", ranAction: true });
  }

  if (plan.actionKind === "create_order" && conv.system === "ecommerce") {
    if (!itemId) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "المنتج غير محدد لإنشاء الطلب", resultingData: {}, confirmed: false, confirmationNote: "المنتج غير محدد", failureReason: "يجب تحديد المنتج قبل إنشاء الطلب", nextStep: "استكمال", ranAction: false });
    // Re-read under the caller's lease: any active order (including shipped) prevents a duplicate.
    if (conv.customer_id) {
      const open = await db.from("orders").select("id, reference, status, total, subtotal, shipping_amount, currency").eq("customer_id", conv.customer_id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("is_test", conv.is_test).eq("is_active", true).in("status", [...ACTIVE_ORDER_STATUSES]).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (open.error) return buildActionResult({ decision, status: "فشل", executedAction: "لا يوجد", resultText: "تعذر التحقق من الطلبات القائمة", resultingData: {}, confirmed: false, confirmationNote: "لم ينشأ طلب", failureReason: open.error.message, nextStep: "تصعيد", ranAction: false });
      if (open.data) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "يوجد طلب نشط مسجل للعميل بالفعل", resultingData: { existing_order: open.data }, confirmed: false, confirmationNote: "منع تكرار إنشاء الطلب", failureReason: "يوجد طلب نشط بالفعل؛ أي تغيير يكون تعديلاً عليه", nextStep: "استكمال", ranAction: false });
    }
    const [itemRes, custRes, ratesRes, settingsRes, variantsRes] = await Promise.all([
      db.from("catalog_items").select("*").eq("id", itemId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("status", "active").maybeSingle(),
      conv.customer_id ? db.from("customers").select("name, phone, address, governorate").eq("id", conv.customer_id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("is_test", conv.is_test).eq("status", "active").maybeSingle() : null,
      db.from("shipping_rates").select("region, price").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("system", conv.system).limit(100),
      db.from("system_settings").select("default_shipping_fee").eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("system", conv.system).maybeSingle(),
      db.from("item_variants").select("id, name, price").eq("item_id", itemId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).eq("system", conv.system).eq("status", "active"),
    ]);
    const readError = [itemRes, custRes, ratesRes, settingsRes, variantsRes].find(r => r?.error)?.error;
    if (readError) return buildActionResult({ decision, status: "فشل", executedAction: "لا يوجد", resultText: "تعذر قراءة مصادر السعر أو بيانات الطلب", resultingData: {}, confirmed: false, confirmationNote: "لم ينشأ طلب ببيانات غير مؤكدة", failureReason: readError.message, nextStep: "تصعيد", ranAction: false });
    const item = itemRes.data;
    if (!item) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "المنتج غير متاح حاليًا", resultingData: {}, confirmed: false, confirmationNote: "المنتج غير نشط", failureReason: "المنتج غير موجود أو غير نشط", nextStep: "تصعيد", ranAction: false });
    const draft = {
      recipient_name: pickStr(inp, ["recipient_name", "name", "الاسم", "اسم_المستلم"]) ?? custRes?.data?.name ?? null,
      phone: normalizeEgyptPhone(pickStr(inp, ["phone", "الرقم", "الهاتف", "رقم_الهاتف"])) ?? normalizeEgyptPhone(custRes?.data?.phone ?? null),
      governorate: pickStr(inp, ["governorate", "shipping_city", "المحافظة"]) ?? custRes?.data?.governorate ?? null,
      shipping_address: pickStr(inp, ["shipping_address", "address", "العنوان"]) ?? custRes?.data?.address ?? null,
      quantity: pickNum(inp, ["quantity", "الكمية", "العدد"]) ?? null,
    };
    const missing = missingSlots(draft);
    if (missing.length) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "بيانات الطلب غير مكتملة", resultingData: { missing_slots: missing }, confirmed: false, confirmationNote: "التحقق أوقف الإنشاء لنقص البيانات", failureReason: `بيانات ناقصة لإنشاء الطلب: ${missing.join("، ")}`, nextStep: "استكمال", ranAction: false });
    const price = orderUnitPrice(item.price == null ? null : Number(item.price), (variantsRes.data ?? []).map((v) => ({ id: v.id, name: v.name, price: v.price == null ? null : Number(v.price) })), pickStr(inp, ["variant", "variant_name", "نوع السعر", "نوع_السعر"]));
    if (price.kind === "ask") return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "نوع السعر المطلوب غير محدد", resultingData: { price_options: price.options }, confirmed: false, confirmationNote: "يلزم اختيار نوع السعر", failureReason: `يلزم أن يحدد العميل نوع السعر: ${price.options.map((o) => `${o.name} ${o.price}`).join("، ")}`, nextStep: "استكمال", ranAction: false });
    if (price.kind === "none") return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "سعر المنتج غير مسجل", resultingData: {}, confirmed: false, confirmationNote: "لا يوجد سعر مسجل", failureReason: `سعر «${item.name}» غير مسجل في النظام`, nextStep: "تصعيد", ranAction: false });
    const unit = price.price;
    const lineName = price.variant ? `${item.name} — ${price.variant}` : item.name;
    const { recipient_name, phone, governorate, shipping_address, quantity } = draft;
    if (!recipient_name || !phone || !governorate || !shipping_address || !quantity) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "بيانات الطلب غير مكتملة", resultingData: {}, confirmed: false, confirmationNote: "بيانات ناقصة", failureReason: "بيانات الطلب غير مكتملة", nextStep: "استكمال", ranAction: false });
    const ship = resolveShipping(governorate, (ratesRes.data ?? []).map((r) => ({ region: r.region, price: Number(r.price) })), null, settingsRes.data?.default_shipping_fee ?? null);
    if (ship.fee == null) return buildActionResult({ decision, status: "متوقف", executedAction: "لا يوجد", resultText: "سعر الشحن غير محدد لهذه المحافظة", resultingData: { governorate: draft.governorate }, confirmed: false, confirmationNote: "سعر الشحن غير مسجل", failureReason: `لا يوجد سعر شحن لمحافظة «${draft.governorate}»`, nextStep: "تصعيد", ranAction: false });
    const totals = orderTotals(unit, quantity, ship.fee);
    let customerId = conv.customer_id;
    const custPatch = { name: recipient_name, phone: phone, address: shipping_address, governorate: governorate };
    if (customerId) {
      const cUp = await supabaseAdmin.from("customers").update(custPatch).eq("id", customerId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).select("id").maybeSingle();
      if (cUp.error || !cUp.data) return buildActionResult({ decision, status: "فشل", executedAction: "إنشاء طلب جديد", resultText: "تعذر تحديث بيانات العميل قبل إنشاء الطلب", resultingData: {}, confirmed: false, confirmationNote: "لم يُنشأ الطلب", failureReason: cUp.error?.message ?? "سجل العميل غير موجود", nextStep: "إعادة محاولة", ranAction: false });
    } else {
      const cIns = await supabaseAdmin.from("customers").insert({ ...scope, ...custPatch, is_test: conv.is_test }).select("id").single();
      if (cIns.error || !cIns.data) return buildActionResult({ decision, status: "فشل", executedAction: "إنشاء طلب جديد", resultText: "فشل إنشاء سجل العميل", resultingData: {}, confirmed: false, confirmationNote: "تعذر حفظ العميل", failureReason: cIns.error?.message ?? "خطأ حفظ", nextStep: "إعادة محاولة", ranAction: true });
      customerId = cIns.data.id;
    }
    const orderId = crypto.randomUUID();
    const reference = orderReference(orderId);
    const oIns = await supabaseAdmin.from("orders").insert({
      id: orderId, ...scope, system: "ecommerce", customer_id: customerId, conversation_id: conv.id, reference, status: "pending", status_source: "conversation",
      total: totals.total, subtotal: totals.subtotal, shipping_amount: totals.shipping, currency: item.currency || "EGP",
      recipient_name: recipient_name, phone: phone, shipping_address: shipping_address, shipping_city: governorate, notes: pickStr(inp, ["notes", "ملاحظات"]), is_test: conv.is_test,
    }).select("id, reference, total, subtotal, shipping_amount, status, currency").single();
    if (oIns.error || !oIns.data) return buildActionResult({ decision, status: "فشل", executedAction: "إنشاء طلب جديد", resultText: "فشل حفظ الطلب في قاعدة البيانات", resultingData: {}, confirmed: false, confirmationNote: "تعذر حفظ الطلب", failureReason: oIns.error?.message ?? "خطأ حفظ", nextStep: "إعادة محاولة", ranAction: true });
    const li = await supabaseAdmin.from("order_items").insert({ ...scope, system: "ecommerce", order_id: orderId, item_id: item.id, item_name: lineName, quantity: quantity, unit_price: unit, total_price: totals.subtotal }).select("id,order_id,quantity,unit_price,total_price").single();
    if (li.error || !li.data || li.data.order_id !== orderId) {
      const rollback = await supabaseAdmin.from("orders").delete().eq("id", orderId).eq("workspace_id", conv.workspace_id).eq("system", conv.system).select("id");
      const rolledBack = !rollback.error && rollback.data?.some(r => r.id === orderId);
      return buildActionResult({ decision, status: "فشل", executedAction: "create_order", resultText: rolledBack ? "فشل حفظ بنود الطلب وتم التراجع" : "فشل حفظ البنود ولم يتأكد التراجع؛ يلزم مراجعة الطلب", resultingData: rolledBack ? {} : { incomplete_order: oIns.data }, confirmed: false, confirmationNote: rolledBack ? "تأكد التراجع" : "لا يدعي التراجع", failureReason: li.error?.message ?? "لم يتأكد حفظ البند", nextStep: "تصعيد", ranAction: true });
    }
    const linked = await supabaseAdmin.from("conversations").update({ order_id: orderId, customer_id: customerId, order_draft: j({}) }).eq("id", conv.id).eq("workspace_id", conv.workspace_id).eq("system", conv.system).select("id,order_id,customer_id").maybeSingle();
    if (linked.error || linked.data?.order_id !== orderId || linked.data.customer_id !== customerId) return buildActionResult({ decision, status: "فشل", executedAction: "create_order", resultText: "حُفظ الطلب وبنوده لكن لم يتأكد ربطه بالمحادثة", resultingData: { order: oIns.data }, confirmed: false, confirmationNote: "لا يدعي اكتمال المسار", failureReason: linked.error?.message ?? "فشل ربط الطلب", nextStep: "تصعيد", ranAction: true });
    if (!conv.is_test) {
      try { await (await import("./api-connect.server")).notifyExternal(supabaseAdmin, conv.workspace_id, "order.created", { ...oIns.data, recipient_name: draft.recipient_name, phone: draft.phone, shipping_address: draft.shipping_address, shipping_city: draft.governorate, items: [{ name: lineName, quantity: draft.quantity, unit_price: unit }] }); }
      catch { console.error("order.created notification failed after committed order", orderId); }
    }
    return buildActionResult({ decision, status: "نجح", executedAction: "إنشاء طلب جديد", resultText: "تم إنشاء الطلب وحفظ بنوده والتحقق منه بنجاح", resultingData: { order: oIns.data, item: lineName, quantity: draft.quantity, unit_price: unit, recipient_name, phone, governorate, shipping_address, shipping_fee: totals.shipping, subtotal: totals.subtotal, total: totals.total }, confirmed: true, confirmationNote: "تم التحقق من حفظ الطلب وبنوده في قاعدة البيانات", nextStep: "تسليم", ranAction: true });
  }

  if (plan.actionKind === "create_booking" && conv.system !== "ecommerce") {
    const scheduledAt = pickStr(inp, ["scheduled_at", "date", "time", "الموعد", "التاريخ"]);
    const notes = pickStr(inp, ["notes", "ملاحظات"]);
    const ins = await supabaseAdmin.from("bookings").insert({ ...scope, conversation_id: conv.id, customer_id: conv.customer_id, item_id: itemId, scheduled_at: scheduledAt, notes, status: "pending", status_source: "conversation" }).select("id, status, scheduled_at").single();
    if (ins.error || !ins.data) return buildActionResult({ decision, status: "فشل", executedAction: "إنشاء حجز", resultText: "فشل تسجيل الحجز", resultingData: {}, confirmed: false, confirmationNote: "لم يتأكد حفظ الحجز", failureReason: ins.error?.message ?? "خطأ حفظ", nextStep: "إعادة محاولة", ranAction: true });
    return buildActionResult({ decision, status: "نجح", executedAction: "إنشاء حجز", resultText: "تم تسجيل الحجز وتأكيده", resultingData: { booking: ins.data }, confirmed: true, confirmationNote: "تم التحقق من حفظ الحجز في قاعدة البيانات", nextStep: "تسليم", ranAction: true });
  }

  return buildActionResult({
    decision, status: "متوقف", executedAction: "لا يوجد",
    resultText: "الإجراء المطلوب غير مدعوم للتنفيذ التلقائي أو يتطلب صلاحية موظف",
    resultingData: { requested_action: plan.actionLabel, inputs: plan.inputs },
    confirmed: false, confirmationNote: "التحقق أوقف الإجراء غير المدعوم",
    failureReason: `الإجراء «${plan.actionLabel}» يتطلب تدخل موظف أو غير مدعوم برمجيًا`,
    nextStep: "تصعيد", ranAction: false,
  });
}