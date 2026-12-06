import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";
import { dafterAccessTokenForUser } from "@/lib/dafter-client.server";

export type DafterEvent = "order.created" | "order.updated" | "order.cancelled";

export type DafterOrderPayload = {
  event: DafterEvent;
  modrator_order_id: string;
  occurred_at: string;
  delivery_zone_id: string;
  customer: {
    name: string;
    phone: string;
    alternate_phone: string;
    governorate: string;
    city: string;
    address: string;
    landmark: string;
  };
  merchant: { merchant_id: string; name: string; phone: string };
  items: Array<{
    modrator_product_id: string;
    modrator_variant_id: string;
    name: string;
    quantity: number;
    unit_price: number;
    cost_price: number;
    total_price: number;
    notes: string;
  }>;
  financials: { items_subtotal: number; shipping_fee: number; total_cod_amount: number };
  status: "new" | "cancelled";
  notes: string;
};

type OrderItemSource = {
  item_id: string | null;
  variant_id: string | null;
  item_name: string;
  quantity: number;
  unit_price: number | null;
  unit_cost: number | null;
  total_price: number | null;
  notes: string | null;
  catalog_items?: { name?: string | null; cost_price?: number | null } | null;
  item_variants?: { cost_price?: number | null } | null;
};

type OutboundSource = {
  id: string;
  created_at: string;
  delivery_zone_id: string | null;
  subtotal: number | null;
  shipping_amount: number | null;
  status: string;
  notes: string | null;
  recipient_name: string | null;
  phone: string | null;
  shipping_address: string | null;
  shipping_city: string | null;
  customers?: {
    name?: string | null;
    phone?: string | null;
    alternate_phone?: string | null;
    governorate?: string | null;
    city?: string | null;
    address?: string | null;
    landmark?: string | null;
  } | null;
  order_items: OrderItemSource[];
};

type MerchantProfile = {
  id: string;
  owner_id: string;
  dafter_merchant_id: string | null;
  dafter_merchant_name: string | null;
  dafter_merchant_phone: string | null;
};

type OutboxEvent = {
  id: string;
  workspace_id: string;
  order_id: string;
  event_type: DafterEvent;
  status: "pending" | "processing" | "sent";
  attempts: number;
  created_at: string;
  payload: Json | null;
};

function numeric(value: number | string | null | undefined, label: string): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : Number.NaN;
  if (!Number.isFinite(n)) throw new Error(`قيمة ${label} غير متاحة`);
  return n;
}

function money(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new Error(`قيمة ${label} غير صالحة`);
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** The Dafter contract fixes COD to items subtotal + shipping fee, independent of Modrator's discount-inclusive total. */
export function calculateDafterCod(itemsSubtotal: number, shippingFee: number): number {
  return money(itemsSubtotal + shippingFee, "total_cod_amount");
}

export function buildDafterOrderPayload(input: {
  event: DafterEvent;
  occurredAt: string;
  order: OutboundSource;
  merchant: MerchantProfile;
}): DafterOrderPayload {
  const { event, order, merchant } = input;
  const occurredAt = new Date(input.occurredAt);
  if (!Number.isFinite(occurredAt.getTime())) throw new Error("وقت الحدث غير صالح");
  if (!merchant.dafter_merchant_name?.trim() || !merchant.dafter_merchant_phone?.trim())
    throw new Error("لم تُضبط بيانات التاجر صراحةً لمساحة العمل");
  if (!Array.isArray(order.order_items) || order.order_items.length === 0)
    throw new Error("لا توجد بنود للطلب");

  const customer = order.customers ?? {};
  const items = order.order_items.map((line, index) => {
    const quantity = numeric(line.quantity, `items[${index}].quantity`);
    if (!Number.isInteger(quantity) || quantity < 1)
      throw new Error(`كمية items[${index}] غير صالحة`);
    const unitPrice = numeric(line.unit_price, `items[${index}].unit_price`);
    const costPrice = numeric(
      line.unit_cost ?? line.item_variants?.cost_price ?? line.catalog_items?.cost_price,
      `items[${index}].cost_price`,
    );
    const totalPrice =
      line.total_price == null
        ? money(quantity * unitPrice, `items[${index}].total_price`)
        : numeric(line.total_price, `items[${index}].total_price`);
    const productName = (line.catalog_items?.name ?? line.item_name).trim();
    if (!productName) throw new Error(`اسم items[${index}] غير متاح`);
    return {
      modrator_product_id: line.item_id ?? "",
      modrator_variant_id: line.variant_id ?? "",
      name: productName,
      quantity,
      unit_price: money(unitPrice, `items[${index}].unit_price`),
      cost_price: money(costPrice, `items[${index}].cost_price`),
      total_price: money(totalPrice, `items[${index}].total_price`),
      notes: line.notes ?? "",
    };
  });

  const itemsSubtotal =
    order.subtotal == null
      ? money(
          items.reduce((sum, item) => sum + item.total_price, 0),
          "items_subtotal",
        )
      : money(numeric(order.subtotal, "items_subtotal"), "items_subtotal");
  const shippingFee = money(numeric(order.shipping_amount, "shipping_fee"), "shipping_fee");
  if (shippingFee < 0 || itemsSubtotal < 0) throw new Error("قيمة مالية سالبة في الطلب");

  return {
    event,
    modrator_order_id: order.id,
    occurred_at: occurredAt.toISOString(),
    delivery_zone_id: order.delivery_zone_id ?? "",
    customer: {
      name: order.recipient_name ?? customer.name ?? "",
      phone: order.phone ?? customer.phone ?? "",
      alternate_phone: customer.alternate_phone ?? "",
      governorate: customer.governorate ?? "",
      city: customer.city ?? order.shipping_city ?? "",
      address: order.shipping_address ?? customer.address ?? "",
      landmark: customer.landmark ?? "",
    },
    merchant: {
      merchant_id: merchant.dafter_merchant_id ?? "",
      name: merchant.dafter_merchant_name.trim(),
      phone: merchant.dafter_merchant_phone.trim(),
    },
    items,
    financials: {
      items_subtotal: itemsSubtotal,
      shipping_fee: shippingFee,
      total_cod_amount: calculateDafterCod(itemsSubtotal, shippingFee),
    },
    status: event === "order.cancelled" ? "cancelled" : "new",
    notes: order.notes ?? "",
  };
}

export function verifyDafterSignature(
  rawBody: string,
  header: string | null,
  secret: string,
): boolean {
  if (!header || !secret || rawBody.length > 1_000_000) return false;
  const match = /^sha256=([a-f0-9]{64})$/i.exec(header.trim());
  if (!match) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  const supplied = Buffer.from(match[1]!, "hex");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function dafterOrdersUrl(): URL {
  const value = process.env["DAFTER_DOMAIN"]?.trim();
  if (!value) throw new Error("DAFTER_DOMAIN غير مضبوط");
  let base: URL;
  try {
    base = new URL(value);
  } catch {
    throw new Error("DAFTER_DOMAIN غير صالح");
  }
  if (
    base.protocol !== "https:" ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    base.username ||
    base.password
  )
    throw new Error("يجب أن يكون DAFTER_DOMAIN أصل HTTPS فقط");
  return new URL("/api/public/integrations/modrator/orders", base.origin);
}

function jsonObject(value: Json | null): DafterOrderPayload | null {
  if (!value || Array.isArray(value) || typeof value !== "object") return null;
  return value as unknown as DafterOrderPayload;
}

export async function dispatchDafterOutbox(
  db: SupabaseClient<Database>,
  limit = 25,
): Promise<{ sent: number; retried: number; skipped: boolean }> {
  const secret = process.env["MODRATOR_WEBHOOK_SECRET"]?.trim();
  if (!secret || !process.env["DAFTER_DOMAIN"]?.trim())
    return { sent: 0, retried: 0, skipped: true };
  const endpoint = dafterOrdersUrl();
  const admin = db;
  const { data, error } = await admin.rpc("claim_dafter_outbox", { _limit: limit });
  if (error) throw new Error("تعذر حجز أحداث Dafter");
  const events = (data ?? []) as OutboxEvent[];
  let sent = 0;
  let retried = 0;

  for (const event of events) {
    let payload: DafterOrderPayload | null = jsonObject(event.payload);
    let responseStatus: number | null = null;
    try {
      const { data: workspace, error: wsError } = await admin
        .from("workspaces")
        .select("id,owner_id,dafter_merchant_id,dafter_merchant_name,dafter_merchant_phone")
        .eq("id", event.workspace_id)
        .maybeSingle();
      if (wsError || !workspace) throw new Error("تعذر قراءة إعدادات مساحة العمل");
      if (!payload) {
        const { data: order, error: orderError } = await admin
          .from("orders")
          .select(
            "id,created_at,delivery_zone_id,subtotal,shipping_amount,status,notes,recipient_name,phone,shipping_address,shipping_city,customers(name,phone,alternate_phone,governorate,city,address,landmark),order_items(item_id,variant_id,item_name,quantity,unit_price,unit_cost,total_price,notes,catalog_items(name,cost_price),item_variants(cost_price))",
          )
          .eq("id", event.order_id)
          .eq("workspace_id", event.workspace_id)
          .maybeSingle();
        if (orderError || !order) throw new Error("تعذر قراءة بيانات الطلب");
        payload = buildDafterOrderPayload({
          event: event.event_type,
          occurredAt: event.created_at,
          order: order as OutboundSource,
          merchant: workspace as MerchantProfile,
        });
      }
      const token = await dafterAccessTokenForUser(workspace.owner_id);
      const body = JSON.stringify(payload);
      const signature = createHmac("sha256", secret).update(body, "utf8").digest("hex");
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
          "x-modrator-signature": `sha256=${signature}`,
        },
        body,
        signal: AbortSignal.timeout(12_000),
      });
      responseStatus = response.status;
      const responseText = await response.text();
      if (responseText.length > 32_768) throw new Error("استجابة Dafter تجاوزت الحد المسموح");
      if (response.status !== 200) throw new Error(`أعاد Dafter الحالة HTTP ${response.status}`);
      const { error: finishError } = await admin.rpc("finish_dafter_outbox", {
        _id: event.id,
        _success: true,
        ...(responseStatus === null ? {} : { _response_status: responseStatus }),
        _payload: payload as unknown as Json,
      });
      if (finishError) throw new Error("تعذر تأكيد حدث Dafter المرسل");
      sent++;
    } catch (e) {
      const message = e instanceof Error ? e.message : "فشل إرسال حدث Dafter";
      const { error: finishError } = await admin.rpc("finish_dafter_outbox", {
        _id: event.id,
        _success: false,
        _error: message,
        ...(responseStatus === null ? {} : { _response_status: responseStatus }),
        _payload: payload as unknown as Json,
      });
      if (finishError)
        console.error(
          "Dafter outbox recovery mark failed",
          event.id,
          finishError.code ?? "unknown",
        );
      console.error("Dafter outbox delivery deferred", event.id, message);
      retried++;
    }
  }
  return { sent, retried, skipped: false };
}
