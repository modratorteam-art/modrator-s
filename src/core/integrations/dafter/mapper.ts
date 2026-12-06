import type {
  DafterGeneralStatus,
  DafterInboundWebhookPayload,
  DafterMerchantSource,
  DafterOrderSource,
  DafterOutboundEvent,
  DafterOutboundOrderPayload,
  DafterStatus,
  ModratorOrderStatus,
} from "./types";

const STATUS_MAP: Record<
  string,
  { dafterStatus: DafterStatus; modratorStatus: ModratorOrderStatus }
> = {
  "in_delivery:assigned": { dafterStatus: "assigned", modratorStatus: "shipped" },
  "delivered:delivered": { dafterStatus: "delivered", modratorStatus: "delivered" },
  "partially_delivered:returned_partial": {
    dafterStatus: "returned_partial",
    modratorStatus: "partially_delivered",
  },
  "returned:returned_full": { dafterStatus: "returned_full", modratorStatus: "returned" },
  "cancelled:cancelled": { dafterStatus: "cancelled", modratorStatus: "cancelled" },
};

const amount = (value: number | string | null | undefined): number => {
  if (value == null || value === "") return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error("قيمة مالية غير صالحة في بيانات الطلب");
  return parsed;
};

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function mapDafterStatus(
  status: string,
  dafterStatus: string,
): { status: ModratorOrderStatus; dafter_status: DafterStatus } | null {
  const mapped = STATUS_MAP[`${status}:${dafterStatus}`];
  return mapped ? { status: mapped.modratorStatus, dafter_status: mapped.dafterStatus } : null;
}

export function toDafterOutboundOrderPayload(
  order: DafterOrderSource,
  event: DafterOutboundEvent,
  merchant: DafterMerchantSource,
): DafterOutboundOrderPayload {
  if (!order.order_items.length) throw new Error("لا يمكن مزامنة طلب بلا أصناف محفوظة");
  if (order.total == null) throw new Error("إجمالي التحصيل غير محفوظ للطلب");
  if (order.shipping_amount == null) throw new Error("رسوم الشحن غير محفوظة للطلب");
  const dafterDeliveryZoneId = order.shipping_regions?.dafter_delivery_zone_id ?? null;
  if (order.delivery_zone_id && !dafterDeliveryZoneId) {
    throw new Error("منطقة الشحن المحلية غير مربوطة بمنطقة Dafter؛ لن يُرسل معرف محلي بدلاً منها");
  }
  const customer = order.customers;
  const items = order.order_items.map((item) => {
    if (!item.item_id) throw new Error("معرّف الصنف غير محفوظ لأحد بنود الطلب");
    const mapped: DafterOutboundOrderPayload["items"][number] = {
      item_id: item.item_id,
      quantity: item.quantity,
      sale_price: item.unit_price == null ? null : amount(item.unit_price),
      cost_price: item.unit_cost == null ? null : amount(item.unit_cost),
    };
    if (item.variant_id) mapped.variant_id = item.variant_id;
    return mapped;
  });
  const hasAllSalePrices = items.every((item) => item.sale_price != null);
  if (!hasAllSalePrices && order.subtotal == null) {
    throw new Error("مجموع أسعار الأصناف غير مكتمل ولا يوجد مجموع محفوظ بديل");
  }
  const itemsSubtotal = hasAllSalePrices
    ? roundMoney(items.reduce((sum, item) => sum + item.sale_price! * item.quantity, 0))
    : amount(order.subtotal);

  return {
    event,
    modrator_order_id: order.id,
    ...(dafterDeliveryZoneId ? { delivery_zone_id: dafterDeliveryZoneId } : {}),
    customer: {
      name: customer?.name ?? order.recipient_name,
      phone: customer?.phone ?? order.phone,
      alternate_phone: customer?.alternate_phone ?? null,
      governorate: customer?.governorate ?? null,
      city: customer?.city ?? order.shipping_city,
      address: customer?.address ?? order.shipping_address,
      landmark: customer?.landmark ?? null,
    },
    merchant,
    items,
    financials: {
      items_subtotal: itemsSubtotal,
      shipping_fee: amount(order.shipping_amount),
      total_cod_amount: amount(order.total),
    },
  };
}

export function parseDafterInboundWebhookPayload(value: unknown): DafterInboundWebhookPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("حمولة Dafter غير صالحة");
  }
  const payload = value as Record<string, unknown>;
  if (payload["event_type"] !== "order.status_changed") throw new Error("نوع حدث Dafter غير مدعوم");
  const id = payload["modrator_order_id"];
  const status = payload["status"];
  const dafterStatus = payload["dafter_status"];
  const collected = payload["collected_amount"];
  const occurred = payload["occurred_at"];
  if (typeof id !== "string" || !id.trim() || id.length > 200)
    throw new Error("رقم الطلب المرجعي غير صالح");
  if (
    typeof status !== "string" ||
    typeof dafterStatus !== "string" ||
    !mapDafterStatus(status, dafterStatus)
  ) {
    throw new Error("حالة Dafter غير مدعومة أو غير متوافقة");
  }
  if (typeof collected !== "number" || !Number.isFinite(collected) || collected < 0) {
    throw new Error("مبلغ التحصيل غير صالح");
  }
  if (typeof occurred !== "string" || !Number.isFinite(Date.parse(occurred))) {
    throw new Error("توقيت حدث Dafter غير صالح");
  }
  return {
    event_type: "order.status_changed",
    modrator_order_id: id,
    status: status as DafterGeneralStatus,
    dafter_status: dafterStatus as DafterStatus,
    collected_amount: collected,
    occurred_at: occurred,
  };
}
