import type { Database } from "@/integrations/supabase/types";
import { fmtMoney } from "./format";

export type CopyOrder = Database["public"]["Tables"]["orders"]["Row"] & {
  customers: { name: string; alternate_phone?: string | null } | null;
  order_items: {
    item_name: string; quantity: number; unit_price: number | null;
    total_price: number | null; notes: string | null;
  }[];
};

/** Copy only the requested shipping summary, using saved values without recalculating totals. */
export function orderToText(order: CopyOrder, fields: { label: string; value: string }[] = []): string {
  const clean = (value: string) => value.replace(/[\u202a-\u202e\u2066-\u2069]/g, "").replace(/\s+/g, " ").trim();
  const text = (value: string | null | undefined) => value ? clean(value) || "—" : "—";
  const money = (value: number | null) => fmtMoney(value, order.currency);
  const alternatePhone = fields.find((field) => {
    const label = clean(field.label).replace(/[أإآ]/g, "ا").replace(/\s/g, "");
    return ["هاتفبديل", "الهاتفالبديل", "رقمهاتفبديل", "رقمالهاتفالبديل", "رقمبديل", "الرقمالبديل"].includes(label);
  })?.value;
  const lines = [
    `رقم الطلب: ${text(order.reference)}`,
    `اسم العميل: ${text(order.recipient_name?.trim() || order.customers?.name)}`,
    `الهاتف: ${text(order.phone)}`,
    `الهاتف البديل: ${text(alternatePhone?.trim() || order.customers?.alternate_phone)}`,
    `العنوان: ${text(order.shipping_address)}`,
    `المحافظة: ${text(order.shipping_city)}`,
    "", "المنتجات:",
    ...order.order_items.map((item) => `${text(item.item_name)} × ${item.quantity}`),
    ...(order.order_items.length ? [] : ["—"]),
    "", `قيمة المنتجات: ${money(order.subtotal)}`,
    `الشحن: ${money(order.shipping_amount)}`,
    `الإجمالي شامل الشحن: ${money(order.total)}`,
    "",
    `ملاحظات: ${text(order.notes)}`,
  ];
  return lines.join("\n");
}