// Orders CSV export + bulk status import (pure, tested in orders-csv.test.ts).
// Export opens correctly in Excel (UTF-8 BOM, CRLF); import matches rows by order id, else by order number,
// and only the status column is ever applied.

import { ALL_ORDER_STATUSES, orderLifecycle } from '@/core/orders/lifecycle';
export const ORDER_STATUS_KEYS = ALL_ORDER_STATUSES;
export type OrderStatusKey = (typeof ORDER_STATUS_KEYS)[number];

export const CSV_COLUMNS = {
  id: "معرف الطلب", reference: "رقم الطلب", status: "الحالة", created_at: "تاريخ الطلب", customer: "العميل",
  recipient: "المستلم", phone: "الهاتف", address: "العنوان", city: "المدينة / المحافظة", items: "المنتجات",
  subtotal: "قيمة المنتجات", shipping: "الشحن", total: "الإجمالي", currency: "العملة", notes: "ملاحظات",
  lifecycle: "دورة الطلب",
} as const;

export interface CsvOrder {
  id: string; reference: string | null; status: string; created_at: string; currency: string;
  recipient_name: string | null; phone: string | null; shipping_address: string | null; shipping_city: string | null;
  subtotal: number | null; shipping_amount: number | null; total: number | null; notes: string | null;
  customers: { name: string } | null;
  order_items: { item_name: string; quantity: number }[];
}

/** Quotes a cell and neutralises spreadsheet formulas (cells starting with = + - @). */
function cell(v: unknown): string {
  let s = v == null ? "" : String(v);
  if (/^[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function ordersToCsv(orders: CsvOrder[], statusLabels: Record<string, string>): string {
  const head = Object.values(CSV_COLUMNS);
  const rows = orders.map((o) => [
    o.id, o.reference, statusLabels[o.status] ?? o.status, o.created_at.slice(0, 16).replace("T", " "), o.customers?.name,
    o.recipient_name, o.phone, o.shipping_address, o.shipping_city,
    o.order_items.map((i) => `${i.item_name} × ${i.quantity}`).join(" | "),
    o.subtotal, o.shipping_amount, o.total, o.currency, o.notes,
    orderLifecycle(o.status) === 'closed' ? 'مغلق' : orderLifecycle(o.status) === 'active' ? 'نشط' : '',
  ]);
  return "\uFEFF" + [head, ...rows].map((r) => r.map(cell).join(",")).join("\r\n") + "\r\n";
}

/** Parses CSV text (comma, semicolon or tab — detected from the header; quoted cells; BOM; CRLF). */
export function parseCsv(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, "");
  const firstLine = t.split(/\r?\n/, 1)[0] ?? "";
  const delim = [",", ";", "\t"].map((d) => ({ d, n: firstLine.split(d).length })).sort((a, b) => b.n - a.n)[0]!.d;
  const out: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"' && cur === "") q = true;
    else if (ch === delim) { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cur); out.push(row); row = []; cur = "";
    } else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); out.push(row); }
  return out.filter((r) => r.some((c) => c.trim() !== ""));
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Reads a status cell written as the Arabic label ("تم الشحن") or the key ("shipped"). */
export function readStatus(raw: string, statusLabels: Record<string, string>): OrderStatusKey | null {
  const v = norm(raw);
  for (const k of ORDER_STATUS_KEYS) if (v === k || v === norm(statusLabels[k] ?? "")) return k;
  return null;
}

export interface StatusChange { id: string; reference: string | null; from: OrderStatusKey; to: OrderStatusKey }
export interface ImportPlan { changes: StatusChange[]; unchanged: number; errors: { line: number; message: string }[] }

/** Works out which orders change status from an uploaded file. Nothing but the status is ever read for writing. */
export function planStatusImport(rows: string[][], orders: { id: string; reference: string | null; status: string }[], statusLabels: Record<string, string>): ImportPlan {
  const plan: ImportPlan = { changes: [], unchanged: 0, errors: [] };
  const header = (rows[0] ?? []).map((h) => norm(h.replace(/^'/, "")));
  const col = (names: string[]) => header.findIndex((h) => names.some((n) => norm(n) === h));
  const idCol = col([CSV_COLUMNS.id, "id"]);
  const refCol = col([CSV_COLUMNS.reference, "reference"]);
  const stCol = col([CSV_COLUMNS.status, "status"]);
  if (stCol < 0 || (idCol < 0 && refCol < 0)) {
    plan.errors.push({ line: 1, message: `الملف لازم يحتوي على عمود «${CSV_COLUMNS.status}» وعمود «${CSV_COLUMNS.id}» أو «${CSV_COLUMNS.reference}».` });
    return plan;
  }
  const byId = new Map(orders.map((o) => [o.id, o]));
  const byRef = new Map<string, typeof orders>();
  for (const o of orders) if (o.reference) byRef.set(norm(o.reference), [...(byRef.get(norm(o.reference)) ?? []), o]);
  const seen = new Map<string, OrderStatusKey>();
  const conflicted = new Set<string>();

  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const id = idCol >= 0 ? (r[idCol] ?? "").trim() : "";
    const ref = refCol >= 0 ? (r[refCol] ?? "").trim().replace(/^'/, "").replace(/^#/, "") : "";
    const rawStatus = (r[stCol] ?? "").trim();
    if (!rawStatus) return; // empty status = leave as is
    let order = id ? byId.get(id) : undefined;
    if (!order && !id && ref) {
      const hits = byRef.get(norm(ref)) ?? [];
      if (hits.length > 1) { plan.errors.push({ line, message: `رقم الطلب «${ref}» متكرر — استخدم معرف الطلب.` }); return; }
      order = hits[0];
    }
    if (!order) { plan.errors.push({ line, message: `الطلب «${id || ref || "بدون رقم"}» غير موجود.` }); return; }
    const to = readStatus(rawStatus, statusLabels);
    if (!to) { plan.errors.push({ line, message: `حالة غير معروفة «${rawStatus}». المسموح: ${ORDER_STATUS_KEYS.map((k) => statusLabels[k]).join("، ")}.` }); return; }
    const prev = seen.get(order.id);
    if (prev) { if (prev !== to) conflicted.add(order.id), plan.errors.push({ line, message: `الطلب «${order.reference ?? order.id}» مكتوب أكثر من مرة بحالات مختلفة.` }); return; }
    seen.set(order.id, to);
    if (order.status === to) { plan.unchanged++; return; }
    plan.changes.push({ id: order.id, reference: order.reference, from: order.status as OrderStatusKey, to });
  });
  // A conflicting duplicate cancels that order's change entirely.
  plan.changes = plan.changes.filter((c) => !conflicted.has(c.id));
  return plan;
}
