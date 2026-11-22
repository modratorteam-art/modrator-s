// Data Retrieval Engine (server-only): turns validated Stage 1 requests into real content from the registry's tables.
// Every query is scoped to the conversation's workspace+system; customer/order data only for the conversation's own customer.
// Only requested fields are read/returned. Never fills gaps: missing/inactive data comes back with an explicit status.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Source } from "@/core/response";
import type { GuidanceCard } from "@/core/guidance";
import { describeItemImages, itemImages } from "@/core/catalog-image";
import { CUSTOM_PREFIX, type CustomField, type DataPlan, type RetrievedData } from "@/core/registry";

type DB = SupabaseClient<Database>;
type Conv = Database["public"]["Tables"]["conversations"]["Row"];
type CardRow = Database["public"]["Tables"]["guidance_cards"]["Row"];

const STALE_DAYS = 180;
const ACTIVE_ORDER = ["pending", "confirmed", "shipped"];
const ACTIVE_BOOKING = ["pending", "confirmed"];

export const CAPABILITIES = {
  query_order: true, track_shipment: false, create_order: false, edit_order: false, cancel_order: false,
  check_stock: true, check_prices: true, log_complaint: false, handoff: true,
};
export const STATIC_RULES = [
  "أي عملية (إنشاء/تعديل/إلغاء/استرجاع) غير مدعومة آليًا → تحويل لموظف، ولا يُدّعى تنفيذها.",
  "الشكاوى والمواقف الحساسة وطلب المدير تُتبع فيها بطاقة التوجيه المناسبة، وإن لم توجد → تحويل لموظف.",
  "نقص معلومة ضرورية → سؤال استيضاحي واحد مباشر.",
  "تعارض غير محسوم بين التعليمات أو البيانات → تحويل لموظف.",
  "بيانات الطلب تُعطى فقط لعميل المحادثة المتحقق من قناته.",
  "الأولوية: سجل النظام الحالي > بطاقة خاصة > بطاقة عامة > سجل المحادثة (سياق فقط).",
  "لا إجابة غير مؤكدة: إن لم يوجد مصدر يُقال ذلك أو يُحوَّل.",
  "السياسات والعروض تُذكر فقط من محتواها المسترجع؛ لا يُخمَّن محتوى سياسة من اسمها.",
];

/** Requested card components per card (stage-1-requested cards only send these to stage 2). */
export type CardParts = Record<string, string[]>;
const PART_OF: Record<string, string> = { do_instructions: "description", dont_instructions: "dont", resolution_steps: "resolve" };
const OFFER_TYPE_NAME: Record<string, string> = { order_addon: "بيع مكمل على الطلب الحالي", separate_sale: "بيع إضافي منفصل", upgrade: "ترقية" };
export interface RetrievalResult { retrieved: RetrievedData[]; sources: Source[]; cards: GuidanceCard[]; cardParts: CardParts; context: Record<string, unknown> }

const pick = (all: Record<string, unknown>, ids: string[]) => Object.fromEntries(ids.filter((k) => k in all && all[k] != null && all[k] !== "" && !(Array.isArray(all[k]) && !(all[k] as unknown[]).length)).map((k) => [k, all[k]]));
const lines = (o: Record<string, unknown>) => Object.entries(o).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`).join("\n");
const isStale = (d: string | null | undefined) => !!d && Date.now() - new Date(d).getTime() > STALE_DAYS * 86400000;
const attrsList = (v: unknown) => v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${String(x)}`) : null;
const money = (n: number | null | undefined, cur: string) => (n != null ? `${n} ${cur}` : null);

export async function retrieve(db: DB, conv: Conv, plan: DataPlan, x: { cards: CardRow[]; situations: { id: string; name: string }[]; customFields: CustomField[] }): Promise<RetrievalResult> {
  const scope = { ws: conv.workspace_id, sys: conv.system };
  const res: RetrievalResult = { retrieved: [], sources: [], cards: [], cardParts: {}, context: {} };
  const ops = conv.system === "ecommerce" ? "orders" : "bookings";
  const customIds = (scopeName: CustomField["scope"], ids: string[]) => {
    const wanted = ids.filter((id) => id.startsWith(CUSTOM_PREFIX)).map((id) => id.slice(CUSTOM_PREFIX.length));
    return x.customFields.filter((c) => c.scope === scopeName && c.active && wanted.includes(c.key));
  };
  async function customValues(table: "item_field_values" | "variant_field_values" | "record_field_values", col: "item_id" | "variant_id" | "record_id", ownerIds: string[], fields: CustomField[]) {
    const out: Record<string, Record<string, string>> = {};
    if (!fields.length || !ownerIds.length) return out;
    const q = await ((db as any).from(table)).select(`${col}, field_id, value`).eq("workspace_id", scope.ws).eq("system", scope.sys).in(col, ownerIds).in("field_id", fields.map((f) => f.id));
    if (q.error) throw new Error(q.error.message);
    for (const r of (q.data ?? []) as any[]) {
      const key = fields.find((f) => f.id === r.field_id)?.key;
      if (key && String(r.value ?? "").trim()) (out[r[col]] ??= {})[`${CUSTOM_PREFIX}${key}`] = r.value;
    }
    return out;
  }
  let opsCache: any[] | null = null;
  const loadOps = async () => {
    if (opsCache) return opsCache;
    if (!conv.customer_id) return (opsCache = []);
    const q = ops === "orders"
      ? await db.from("orders").select("id, reference, status, status_source, status_updated_at, total, currency, created_at, updated_at, order_items(item_name, quantity, unit_price)").eq("workspace_id", scope.ws).eq("system", scope.sys).eq("customer_id", conv.customer_id).order("created_at", { ascending: false }).limit(20)
      : await db.from("bookings").select("id, status, scheduled_at, created_at, updated_at, catalog_items(name)").eq("workspace_id", scope.ws).eq("system", scope.sys).eq("customer_id", conv.customer_id).order("created_at", { ascending: false }).limit(20);
    if (q.error) throw new Error(q.error.message);
    return (opsCache = (q.data ?? []) as any[]);
  };
  const opView = (o: any) => ops === "orders"
    ? { reference: o.reference ?? o.id.slice(0, 8), created_at: o.created_at, status: o.status, status_updated_at: o.status_updated_at ?? o.updated_at, source: o.status_source, total: money(o.total, o.currency),
        items: (o.order_items ?? []).map((i: any) => i.item_name), quantities: (o.order_items ?? []).map((i: any) => `${i.item_name} × ${i.quantity}`),
        unit_prices: (o.order_items ?? []).map((i: any) => `${i.item_name}: ${money(i.unit_price, o.currency) ?? "غير مسجل"}`) }
    : { reference: o.id.slice(0, 8), created_at: o.created_at, status: o.status, status_updated_at: o.updated_at, items: [o.catalog_items?.name].filter(Boolean), scheduled_at: o.scheduled_at };

  for (const r of plan.data_requests) {
    const base = { request_id: r.request_id, source_id: r.source_id, field_ids: r.field_ids, entity_id: r.entity_id };
    const push = (d: Omit<RetrievedData, keyof typeof base>, content?: Record<string, unknown> | null) => {
      const c = content ?? d.content ?? {};
      const missing = (d.status === "success" || d.status === "stale") && !("records" in c) ? r.field_ids.filter((id) => !(id in c)) : [];
      res.retrieved.push({ ...base, ...d, note: [d.note, missing.length ? `خانات بلا قيمة مسجلة: ${missing.join(", ")}` : ""].filter(Boolean).join(" — ") || undefined });
    };
    try {
      switch (r.source_id) {
        case "product": {
          const it = await db.from("catalog_items").select("*").eq("id", r.entity_id!).eq("workspace_id", scope.ws).eq("system", scope.sys).maybeSingle();
          if (it.error) throw new Error(it.error.message);
          if (!it.data) { push({ status: "not_found", content: null, updated_at: null }); break; }
          if (it.data.status !== "active") { push({ status: "inactive", content: null, updated_at: it.data.updated_at }); break; }
          const item = it.data;
          const cf = customIds("item", r.field_ids);
          const [v, k, cv] = await Promise.all([
            (r.field_ids.includes("options") || r.field_ids.includes("selling_price")) ? db.from("item_variants").select("name, price, status").eq("workspace_id", scope.ws).eq("system", scope.sys).eq("item_id", item.id).eq("status", "active").order("sort_order") : null,
            r.field_ids.includes("item_notes") ? db.from("item_knowledge").select("title, body").eq("workspace_id", scope.ws).eq("system", scope.sys).eq("item_id", item.id) : null,
            customValues("item_field_values", "item_id", [item.id], cf),
          ]);
          const all: Record<string, unknown> = {
            name: item.name, summary: item.summary, description: item.description, selling_price: money(item.price, item.currency), specs: attrsList(item.attributes),
            options: (v?.data ?? []).map((q) => `${q.name}${q.price != null ? `: ${q.price} ${item.currency}` : ""}`),
            availability: "نشط ومتاح للبيع", images: describeItemImages(itemImages(item)), updated_at: item.updated_at,
            item_notes: (k?.data ?? []).filter((q) => q.body?.trim()).map((q) => `${q.title}: ${q.body}`), ...(cv[item.id] ?? {}),
          };
          const content = pick(all, r.field_ids);
          // Many products are priced only on their options (retail/wholesale): a price request always carries them.
          if (r.field_ids.includes("selling_price") && (all["options"] as string[]).length) content["options"] = all["options"];
          if (!Object.keys(content).length) { push({ status: "not_found", content: null, updated_at: item.updated_at, note: "الخانات المطلوبة غير مسجلة لهذا العنصر" }); break; }
          const stale = isStale(item.updated_at);
          push({ status: stale ? "stale" : "success", content, updated_at: item.updated_at, note: stale ? `آخر تحديث ${item.updated_at.slice(0, 10)} — قد لا تكون حديثة` : undefined });
          res.sources.push({ id: `item:${item.id}`, kind: "item", title: item.name, body: `العنصر: ${item.name}\n${lines(content)}` });
          break;
        }
        case "variant": {
          const q = db.from("item_variants").select("*, catalog_items(name, currency, status)").eq("workspace_id", scope.ws).eq("system", scope.sys);
          const rows = r.selector === "by_id" ? await q.eq("id", r.entity_id!).limit(1) : await q.eq("item_id", r.entity_id!).order("sort_order").limit(30);
          if (rows.error) throw new Error(rows.error.message);
          const all = (rows.data ?? []) as any[];
          if (!all.length) { push({ status: "not_found", content: null, updated_at: null }); break; }
          const live = all.filter((v) => v.status === "active" && v.catalog_items?.status === "active");
          if (!live.length) { push({ status: "inactive", content: null, updated_at: all[0].updated_at }); break; }
          const cv = await customValues("variant_field_values", "variant_id", live.map((v) => v.id), customIds("variant", r.field_ids));
          const records = live.map((v) => {
            const cur = v.catalog_items?.currency ?? "EGP";
            return pick({ variant_name: v.name, option_type: v.option_type, price: money(v.price, cur), stock: v.stock,
              availability: v.stock === 0 ? "نفد المخزون" : "متاح", specs: attrsList(v.attributes), notes: v.notes, image: v.image_url ? (/^https?:\/\//i.test(v.image_url) ? v.image_url : "صورة مرفوعة") : null, ...(cv[v.id] ?? {}) }, r.field_ids);
          });
          live.forEach((v, i) => res.sources.push({ id: `variant:${v.id}`, kind: "variant", title: `${v.catalog_items?.name ?? ""} — ${v.name}`, body: `${v.catalog_items?.name ?? ""} — ${v.name}\n${lines(records[i]!)}` }));
          push({ status: "success", content: records.length === 1 ? records[0]! : { records }, updated_at: live[0].updated_at });
          break;
        }
        case "guidance": {
          const card = x.cards.find((c) => c.id === r.entity_id);
          if (!card) { push({ status: "not_found", content: null, updated_at: null }); break; }
          if (card.status !== "active") { push({ status: "inactive", content: null, updated_at: card.updated_at }); break; }
          const sits = card.situation_ids.map((s) => x.situations.find((q) => q.id === s)?.name).filter(Boolean).join("، ");
          const content = pick({ do_instructions: card.description, dont_instructions: card.dont_text,
            activation_conditions: [card.title, sits ? `الحالات: ${sits}` : ""].filter(Boolean).join("\n"), resolution_steps: card.resolve_text }, r.field_ids);
          if (!Object.keys(content).length) { push({ status: "not_found", content: null, updated_at: card.updated_at, note: "المكونات المطلوبة فارغة في هذه البطاقة" }); break; }
          push({ status: "success", content, updated_at: card.updated_at });
          res.cardParts[card.id] = [...new Set([...(res.cardParts[card.id] ?? []), ...Object.keys(content).map((k) => PART_OF[k] ?? k)])];
          if (!res.cards.some((c) => c.id === card.id)) res.cards.push(card as unknown as GuidanceCard);
          break;
        }
        case "recommendation": {
          let q = db.from("product_recommendations").select("*, item:catalog_items(name, status)").eq("workspace_id", scope.ws).eq("system", scope.sys);
          q = r.selector === "by_id" ? q.eq("id", r.entity_id!) : q.or(`item_id.eq.${r.entity_id!},item_id.is.null`);
          if (r.type_id) q = q.eq("offer_type", r.type_id);
          const rows = await q.order("created_at", { ascending: false }).limit(20);
          if (rows.error) throw new Error(rows.error.message);
          const all = (rows.data ?? []) as any[];
          if (!all.length) { push({ status: "not_found", content: null, updated_at: null, note: "لا توجد عروض مسجلة لهذا العنصر" }); break; }
          const live = all.filter((o) => o.active && (!o.item_id || o.item?.status === "active")).slice(0, 3);
          if (!live.length) { push({ status: "inactive", content: null, updated_at: all[0].updated_at, note: "العروض المسجلة غير نشطة" }); break; }
          const cv = await customValues("record_field_values", "record_id", live.map((o) => o.id), customIds("offer", r.field_ids));
          const records = live.map((o) => pick({ offer_name: o.name, recommendation_type: OFFER_TYPE_NAME[o.offer_type] ?? o.offer_type, base_item: o.item?.name ?? "عام",
            conditions: [o.description, o.terms].filter((v: string) => v?.trim()).join("\n"), ...(cv[o.id] ?? {}) }, r.field_ids));
          live.forEach((o, i) => res.sources.push({ id: `offer:${o.id}`, kind: "offer", title: `عرض: ${o.name}`, body: lines(records[i]!) }));
          push({ status: "success", content: records.length === 1 ? records[0]! : { records }, updated_at: live[0].updated_at });
          break;
        }
        case "policy": {
          const p = await db.from("account_policies").select("policy_key, title, content, active, updated_at").eq("workspace_id", scope.ws).eq("system", scope.sys).eq("policy_key", r.entity_id!).maybeSingle();
          if (p.error) throw new Error(p.error.message);
          // Shipping prices (region → price) entered on the policies page belong to the shipping policy.
          let rates = "";
          if (r.entity_id === "shipping_and_return_policy") {
            const sr = await db.from("shipping_rates").select("region, price").eq("workspace_id", scope.ws).eq("system", scope.sys).order("region");
            if (sr.error) throw new Error(sr.error.message);
            rates = (sr.data ?? []).map((x) => `- ${x.region}: ${x.price} EGP`).join("\n");
          }
          if (p.data && !p.data.active) { push({ status: "inactive", content: null, updated_at: p.data.updated_at, note: "السياسة موقوفة" }); break; }
          const text = [p.data?.content.trim() ?? "", rates ? `أسعار الشحن حسب المنطقة:\n${rates}` : ""].filter(Boolean).join("\n\n");
          if (!text) { push({ status: "not_found", content: null, updated_at: null, note: "لا توجد سياسة مسجلة لهذا الحساب" }); break; }
          const title = p.data?.title ?? "سياسة الشحن والاسترجاع";
          const content = pick({ content: text, updated_at: p.data?.updated_at ?? null }, r.field_ids);
          push({ status: "success", content, updated_at: p.data?.updated_at ?? null });
          res.sources.push({ id: `policy:${r.entity_id}`, kind: "account_policy", title, body: `${title}\n${text}` });
          break;
        }
        case "customer": {
          if (!conv.customer_id) { push({ status: "not_found", content: null, updated_at: null }); break; }
          const c = await db.from("customers").select("*").eq("id", conv.customer_id).eq("workspace_id", scope.ws).eq("system", scope.sys).maybeSingle();
          if (c.error) throw new Error(c.error.message);
          if (!c.data) { push({ status: "not_found", content: null, updated_at: null }); break; }
          const list = r.field_ids.some((f) => f.endsWith("_count") || f === "previous_orders") ? await loadOps() : [];
          const ccv = await customValues("record_field_values", "record_id", [c.data.id], customIds("customer", r.field_ids));
          const content = pick({ name: c.data.name, phone: c.data.phone, email: c.data.email, first_seen: c.data.created_at, status: c.data.status, notes: c.data.notes,
            orders_count: list.length, delivered_count: list.filter((o) => o.status === "delivered" || o.status === "completed").length, cancelled_count: list.filter((o) => o.status === "cancelled").length,
            previous_orders: list.slice(0, 5).map((o) => { const v = opView(o); return `${v.reference} — ${v.status}`; }), ...(ccv[c.data.id] ?? {}) }, r.field_ids);
          push({ status: "success", content, updated_at: c.data.updated_at });
          res.sources.push({ id: `customer:${c.data.id}:${r.request_id}`, kind: "customer", title: "سجل العميل", body: lines(content) });
          break;
        }
        case "order": {
          if (!conv.customer_id) { push({ status: "not_found", content: null, updated_at: null, note: "لا يوجد عميل مرتبط بالمحادثة" }); break; }
          const list = await loadOps();
          let chosen: any[] = [];
          if (r.selector === "by_id") {
            chosen = list.filter((o) => o.id === r.entity_id || o.reference === r.entity_id);
            if (!chosen.length) { push({ status: "not_found", content: null, updated_at: null, note: "لا يوجد طلب بهذا الرقم ضمن طلبات عميل المحادثة" }); break; }
          } else if (r.selector === "latest") chosen = list.slice(0, 1);
          else if (r.selector === "active") chosen = list.filter((o) => (ops === "orders" ? ACTIVE_ORDER : ACTIVE_BOOKING).includes(o.status));
          else chosen = list.slice(0, 5);
          if (!chosen.length) { push({ status: "not_found", content: null, updated_at: null }); break; }
          if (r.selector === "active" && chosen.length > 1) {
            push({ status: "ambiguous", content: { candidates: chosen.slice(0, 5).map((o) => { const v = opView(o); return `${v.reference} — ${v.status} — ${String(v.created_at).slice(0, 10)}`; }) }, updated_at: null, note: "أكثر من طلب نشط: اسأل العميل أيها يقصد" });
            break;
          }
          const ocv = await customValues("record_field_values", "record_id", chosen.map((o) => o.id), customIds("order", r.field_ids));
          const records = chosen.map((o) => pick({ ...(opView(o) as Record<string, unknown>), ...(ocv[o.id] ?? {}) }, r.field_ids));
          chosen.forEach((o, i) => res.sources.push({ id: `customer:${conv.customer_id}:${ops}:${o.id}`, kind: "customer", title: `${ops === "orders" ? "طلب" : "حجز"} ${opView(o).reference}`, body: lines(records[i]!) }));
          push({ status: "success", content: records.length === 1 ? records[0]! : { records }, updated_at: chosen[0].updated_at ?? null });
          break;
        }
        case "order_context": {
          const list = await loadOps();
          const active = list.filter((o) => (ops === "orders" ? ACTIVE_ORDER : ACTIVE_BOOKING).includes(o.status));
          const content = pick({ has_open: active.length > 0, has_previous: list.length > 0, multiple_active: active.length > 1,
            target_order: active.length === 1 ? opView(active[0]).reference : null,
            link_clarity: active.length === 1 ? "طلب نشط واحد" : active.length > 1 ? "غير محدد — عدة طلبات نشطة" : "لا يوجد طلب نشط",
            needed_to_identify: active.length > 1 ? active.slice(0, 5).map((o) => opView(o).reference) : null,
            last_action: list[0] ? `${opView(list[0]).reference}: ${list[0].status}` : null }, r.field_ids);
          push({ status: "success", content, updated_at: list[0]?.updated_at ?? null });
          res.sources.push({ id: `customer:${conv.customer_id ?? "none"}:context`, kind: "customer", title: "سياق الطلبات", body: lines(content) });
          break;
        }
        case "catalog": {
          const it = await db.from("catalog_items").select("id, name, price, currency, item_variants(name, price, status)").eq("workspace_id", scope.ws).eq("system", scope.sys).eq("status", "active").order("name").limit(50);
          if (it.error) throw new Error(it.error.message);
          // Price lives either on the item or on its options (e.g. جملة / بالقطعة): list whichever exists.
          const listing = (it.data ?? []).map((i) => {
            const opts = (i.item_variants ?? []).filter((v) => v.price != null && (v.status ?? "active") === "active").map((v) => `${v.name}: ${v.price} ${i.currency}`);
            return `${i.name}${i.price != null ? ` — ${i.price} ${i.currency}` : opts.length ? ` — ${opts.join("، ")}` : ""}`;
          });
          const content = pick({ items_list: listing }, r.field_ids);
          if (!Object.keys(content).length) { push({ status: "not_found", content: null, updated_at: null }); break; }
          push({ status: "success", content, updated_at: null });
          res.sources.push({ id: `item:catalog`, kind: "item", title: "قائمة العناصر", body: lines(content) });
          break;
        }
        case "business": {
          const w = await db.from("workspaces").select("name").eq("id", scope.ws).maybeSingle();
          const content = pick({ name: w.data?.name, channels: conv.channel }, r.field_ids);
          push({ status: Object.keys(content).length ? "success" : "not_found", content, updated_at: null });
          res.context["business"] = content;
          break;
        }
        case "interaction": {
          const d = await db.from("guidance_decisions").select("decision, created_at").eq("conversation_id", conv.id).order("created_at", { ascending: false }).limit(1);
          const content = pick({ handed_over: conv.status === "needs_human" || conv.auto_reply_paused, staff_follow_up: conv.status, last_decision: d.data?.[0]?.decision ?? null }, r.field_ids);
          push({ status: "success", content, updated_at: d.data?.[0]?.created_at ?? null });
          res.context["interaction"] = content;
          break;
        }
        case "operations": { const content = { supported_operations: CAPABILITIES }; push({ status: "success", content, updated_at: null }); break; }
        default:
          push({ status: "not_found", content: null, updated_at: null, note: "المصدر غير مرتبط ببيانات فعلية" });
      }
    } catch (e) {
      console.error("retrieval failed", r.source_id, e);
      push({ status: "error", content: null, updated_at: null, note: "تعذر الجلب" });
    }
  }
  res.context["decision_rules"] = STATIC_RULES;
  res.context["operations"] = CAPABILITIES;
  return res;
}
