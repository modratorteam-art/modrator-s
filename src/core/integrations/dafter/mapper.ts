import type {
  DafterGeneralStatus,
  DafterInboundWebhookPayload,
  DafterMerchantSource,
  DafterOrderSource,
  DafterOutboundEvent,
  DafterOutboundOrderPayload,
  DafterStatus,
  ModratorOrderStatus,
  DafterOrderEnvelope,
} from "./types";

const STATUS_MAP: Record<string, { dafterStatus: DafterStatus; modratorStatus: ModratorOrderStatus }> = {
  "pending:new": { dafterStatus: "new", modratorStatus: "pending" },
  "new:new": { dafterStatus: "new", modratorStatus: "pending" },
  "confirmed:confirmed": { dafterStatus: "confirmed", modratorStatus: "confirmed" },
  "review:review": { dafterStatus: "review", modratorStatus: "review" },
  "deferred:postponed": { dafterStatus: "postponed", modratorStatus: "deferred" },
  "in_delivery:assigned": { dafterStatus: "assigned", modratorStatus: "shipped" },
  "shipped:assigned": { dafterStatus: "assigned", modratorStatus: "shipped" },
  "in_delivery:received": { dafterStatus: "received", modratorStatus: "shipped" },
  "shipped:received": { dafterStatus: "received", modratorStatus: "shipped" },
  "delivered:delivered": { dafterStatus: "delivered", modratorStatus: "delivered" },
  "partially_delivered:returned_partial": { dafterStatus: "returned_partial", modratorStatus: "partially_delivered" },
  "partially_delivered:partially_delivered": { dafterStatus: "partially_delivered", modratorStatus: "partially_delivered" },
  "partially_returned:returned_partial": { dafterStatus: "returned_partial", modratorStatus: "partially_returned" },
  "returned:returned_full": { dafterStatus: "returned_full", modratorStatus: "returned" },
  "cancelled:cancelled": { dafterStatus: "cancelled", modratorStatus: "cancelled" },
  "redispatch:redispatch": { dafterStatus: "redispatch", modratorStatus: "redispatch" },
};

const SINGLE_STATUS_MAP: Record<string, { dafterStatus: DafterStatus; modratorStatus: ModratorOrderStatus }> = {
  pending: { dafterStatus: "new", modratorStatus: "pending" },
  new: { dafterStatus: "new", modratorStatus: "pending" },
  confirmed: { dafterStatus: "confirmed", modratorStatus: "confirmed" },
  review: { dafterStatus: "review", modratorStatus: "review" },
  deferred: { dafterStatus: "postponed", modratorStatus: "deferred" },
  postponed: { dafterStatus: "postponed", modratorStatus: "deferred" },
  shipped: { dafterStatus: "assigned", modratorStatus: "shipped" },
  assigned: { dafterStatus: "assigned", modratorStatus: "shipped" },
  received: { dafterStatus: "received", modratorStatus: "shipped" },
  delivered: { dafterStatus: "delivered", modratorStatus: "delivered" },
  partially_delivered: { dafterStatus: "partially_delivered", modratorStatus: "partially_delivered" },
  partially_returned: { dafterStatus: "returned_partial", modratorStatus: "partially_returned" },
  returned: { dafterStatus: "returned_full", modratorStatus: "returned" },
  returned_full: { dafterStatus: "returned_full", modratorStatus: "returned" },
  cancelled: { dafterStatus: "cancelled", modratorStatus: "cancelled" },
  redispatch: { dafterStatus: "redispatch", modratorStatus: "redispatch" },
};

const amount = (value: number | string | null | undefined): number => {
  if (value == null || value === "") return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error("قيمة مالية غير صالحة في بيانات الطلب");
  return parsed;
};

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function mapDafterStatus(
  status?: string | null,
  dafterStatus?: string | null,
): { status: ModratorOrderStatus; dafter_status: DafterStatus } | null {
  const hasStatus = typeof status === "string" && status.length > 0;
  const hasDafterStatus = typeof dafterStatus === "string" && dafterStatus.length > 0;
  const mapped = hasStatus && hasDafterStatus
    ? STATUS_MAP[`${status}:${dafterStatus}`]
    : hasStatus
      ? SINGLE_STATUS_MAP[status]
      : hasDafterStatus
        ? SINGLE_STATUS_MAP[dafterStatus]
        : undefined;
  return mapped ? { status: mapped.modratorStatus, dafter_status: mapped.dafterStatus } : null;
}

export function toDafterOutboundOrderPayload(
  order: DafterOrderSource,
  event: DafterOutboundEvent,
  merchant: DafterMerchantSource,
): DafterOutboundOrderPayload {
  if (typeof order.id !== "string" || !order.id.trim()) throw new Error("معرّف الطلب غير محفوظ");
  if (order.total == null || (typeof order.total === "string" && !order.total.trim())) throw new Error("إجمالي التحصيل غير محفوظ للطلب");
  const totalCodAmount = amount(order.total);
  if (!order.order_items.length) throw new Error("لا يمكن مزامنة طلب بلا أصناف محفوظة");
  const dafterDeliveryZoneId = order.shipping_regions?.dafter_delivery_zone_id ?? null;
  const customer = order.customers;
  const items = order.order_items.map((item) => {
    if (typeof item.item_id !== "string" || !item.item_id.trim()) throw new Error("معرّف الصنف غير محفوظ لأحد بنود الطلب");
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1)
      throw new Error("كمية الصنف غير صالحة");
    const mapped: DafterOutboundOrderPayload["items"][number] = {
      item_id: item.item_id,
      modrator_product_id: item.item_id,
      quantity: item.quantity,
      sale_price: item.unit_price == null ? null : amount(item.unit_price),
      cost_price: item.unit_cost == null ? null : amount(item.unit_cost),
    };
    if (item.variant_id) mapped.modrator_variant_id = item.variant_id;
    if (item.item_name) mapped.name = item.item_name;
    if (item.variant_id) mapped.variant_id = item.variant_id;
    if (item.dafter_product_id) mapped.dafter_product_id = item.dafter_product_id;
    if (item.dafter_variant_id) mapped.dafter_variant_id = item.dafter_variant_id;
    return mapped;
  });
  const hasAllSalePrices = items.every((item) => item.sale_price != null);
  const itemsSubtotal = hasAllSalePrices
    ? roundMoney(items.reduce((sum, item) => sum + (item.sale_price ?? 0) * item.quantity, 0))
    : order.subtotal == null ? null : amount(order.subtotal);

  return toReceiverContract({
    event,
    modrator_order_id: order.id,
    ...(order.reference?.trim() ? { order_reference: order.reference.trim() } : {}),
    delivery_zone_id: dafterDeliveryZoneId,
    ...(["pending", "confirmed", "review", "deferred", "shipped", "delivered", "partially_delivered", "partially_returned", "returned", "cancelled", "redispatch"].includes(order.status ?? "")
      ? { status: order.status as ModratorOrderStatus } : {}),
    ...(order.notes !== undefined ? { notes: order.notes } : {}),
    customer: {
      name: order.recipient_name?.trim() || customer?.name || null,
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
      shipping_fee: order.shipping_amount == null ? null : amount(order.shipping_amount),
      total_cod_amount: totalCodAmount,
    },
  });
}

/**
 * Contract v2 preserves explicitly supplied nullable financial and business fields;
 * outbound snapshots prune null values only where the receiver's order contract is additive.
 */
export function toReceiverContract<T extends DafterOutboundOrderPayload>(payload: T): T {
  const prune = <O extends object>(o: O): O =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as O;
  const items = payload.items.map((item) => {
    const withPrice = item.sale_price != null
      ? { ...item, unit_price: item.sale_price, total_price: roundMoney(item.sale_price * item.quantity) }
      : { ...item };
    withPrice.modrator_product_id ??= item.item_id;
    if (item.variant_id) withPrice.modrator_variant_id ??= item.variant_id;
    return prune(withPrice);
  });
  const merchant = prune({
    ...payload.merchant,
    merchant_id: payload.merchant.merchant_id ?? payload.merchant.workspace_id,
    name: payload.merchant.name ?? payload.merchant.store_name,
    phone: payload.merchant.phone ?? payload.merchant.contact_phone,
  });
  const normalized = prune({ ...payload, customer: prune(payload.customer), merchant, items, financials: prune(payload.financials) });
  const nested = (normalized as T & { data?: DafterOutboundOrderPayload }).data;
  if (nested) return { ...normalized, data: toReceiverContract(nested) } as T;
  return normalized;
}

export function buildDafterOrderEnvelope(
  data: ReturnType<typeof toDafterOutboundOrderPayload>,
  event: { id: string; installation_id: string; idempotency_key: string; created_at: string },
): DafterOrderEnvelope {
  if (!event.id || !event.installation_id || !event.idempotency_key || !Number.isFinite(Date.parse(event.created_at)))
    throw new Error("بيانات غلاف الحدث غير مكتملة");
  return { ...data, schema_version: 1, event_id: event.id, event_type: data.event,
    installation_id: event.installation_id, idempotency_key: event.idempotency_key,
    occurred_at: event.created_at, data };
}

export class DafterPayloadValidationError extends Error {
  readonly missingFields: string[];

  constructor(message: string, missingFields: string[] = []) {
    super(message);
    this.name = "DafterPayloadValidationError";
    this.missingFields = missingFields;
  }
}

export function parseDafterInboundWebhookPayload(value: unknown): DafterInboundWebhookPayload {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new DafterPayloadValidationError("حمولة Dafter غير صالحة");
  const payload = value as Record<string, unknown>;
  const rawEventType = payload["event_type"] ?? payload["event"];
  const eventTypes = ["order.created", "order.updated", "order.cancelled", "order.status_changed"] as const;
  if (typeof rawEventType !== "string" || !eventTypes.includes(rawEventType as typeof eventTypes[number])
    || (payload["event_type"] !== undefined && payload["event"] !== undefined && payload["event_type"] !== payload["event"]))
    throw new DafterPayloadValidationError("نوع حدث Dafter غير مدعوم", ["event_type"]);
  const eventType = rawEventType as DafterInboundWebhookPayload["event_type"];
  const id = payload["modrator_order_id"];
  if (typeof id !== "string" || !id.trim() || id.trim().length > 200)
    throw new DafterPayloadValidationError("رقم الطلب المرجعي غير صالح", ["modrator_order_id"]);

  const financials = payload["financials"];
  if (financials !== undefined && (!financials || typeof financials !== "object" || Array.isArray(financials)))
    throw new DafterPayloadValidationError("البيانات المالية غير صالحة", ["financials"]);
  const financialRecord = financials as Record<string, unknown> | undefined;
  const validateMoney = (record: Record<string, unknown> | undefined, key: string, path: string) => {
    if (record && Object.prototype.hasOwnProperty.call(record, key)) {
      const value = record[key];
      if (value !== null && (typeof value !== "number" || !Number.isFinite(value) || value < 0))
        throw new DafterPayloadValidationError("قيمة مالية غير صالحة", [path]);
    }
  };
  validateMoney(financialRecord, "items_subtotal", "financials.items_subtotal");
  validateMoney(financialRecord, "total_cod_amount", "financials.total_cod_amount");
  validateMoney(payload, "subtotal", "subtotal");
  validateMoney(payload, "total", "total");
  if (eventType === "order.created") {
    if (!financialRecord || typeof financialRecord["total_cod_amount"] !== "number"
      || !Number.isFinite(financialRecord["total_cod_amount"] as number) || (financialRecord["total_cod_amount"] as number) < 0)
      throw new DafterPayloadValidationError("الإجمالي شامل الشحن مطلوب", ["financials.total_cod_amount"]);
    if (!Array.isArray(payload["items"]) || payload["items"].length === 0)
      throw new DafterPayloadValidationError("بنود الطلب مطلوبة", ["items"]);
  }

  const shippingConfirmed = payload["shipping_cost_confirmed"];
  if (shippingConfirmed !== undefined && typeof shippingConfirmed !== "boolean")
    throw new DafterPayloadValidationError("قيمة تأكيد سعر الشحن غير صالحة", ["shipping_cost_confirmed"]);
  const shippingSources: Array<[Record<string, unknown> | undefined, string, string]> = [
    [payload, "shipping_fee", "shipping_fee"],
    [payload, "shipping_cost", "shipping_cost"],
    [payload, "shipping_amount", "shipping_amount"],
    [financialRecord, "shipping_fee", "financials.shipping_fee"],
  ];
  let shippingFound = false;
  let shippingFee: number | null | undefined;
  for (const [record, key, path] of shippingSources) {
    if (record && Object.prototype.hasOwnProperty.call(record, key)) {
      shippingFound = true;
      const value = record[key];
      if (value === null) {
        if (shippingConfirmed !== false)
          throw new DafterPayloadValidationError("سعر الشحن مفقود أو غير مؤكد", [path]);
        shippingFee = null;
      } else if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new DafterPayloadValidationError("سعر الشحن غير صالح", [path]);
      } else shippingFee = value;
      break;
    }
  }
  if (shippingConfirmed === true && (!shippingFound || shippingFee == null))
    throw new DafterPayloadValidationError("سعر الشحن غير موجود رغم تأكيده", ["shipping_fee"]);

  const statusValue = payload["status"];
  const dafterStatusValue = payload["dafter_status"];
  const hasStatus = statusValue !== undefined && statusValue !== null;
  const hasDafterStatus = dafterStatusValue !== undefined && dafterStatusValue !== null;
  let mappedStatus: ReturnType<typeof mapDafterStatus> = null;
  if (hasStatus || hasDafterStatus) {
    if ((hasStatus && typeof statusValue !== "string") || (hasDafterStatus && typeof dafterStatusValue !== "string"))
      throw new DafterPayloadValidationError("حالة Dafter غير صالحة", ["status", "dafter_status"]);
    mappedStatus = mapDafterStatus(
      hasStatus ? statusValue as string : null,
      hasDafterStatus ? dafterStatusValue as string : null,
    );
    if (!mappedStatus)
      throw new DafterPayloadValidationError("حالة Dafter غير مدعومة أو غير متوافقة", ["status", "dafter_status"]);
  }

  const rawItems = payload["items"];
  let items: DafterInboundWebhookPayload["items"];
  if (rawItems !== undefined) {
    if (!Array.isArray(rawItems) || rawItems.length === 0)
      throw new DafterPayloadValidationError("قائمة المنتجات غير صالحة أو فارغة", ["items"]);
    items = rawItems.map((raw, index) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw))
        throw new DafterPayloadValidationError("بيانات المنتج غير صالحة", [`items[${index}]`]);
      const item = raw as Record<string, unknown>;
      const idKeys = ["modrator_product_id", "item_id", "product_id"];
      let productId: string | undefined;
      for (const key of idKeys) {
        if (Object.prototype.hasOwnProperty.call(item, key)) {
          if (typeof item[key] !== "string" || !(item[key] as string).trim())
            throw new DafterPayloadValidationError("معرّف المنتج مفقود أو غير صالح", [`items[${index}].modrator_product_id`]);
          productId ??= (item[key] as string).trim();
        }
      }
      if (!productId)
        throw new DafterPayloadValidationError("معرّف المنتج مفقود", [`items[${index}].modrator_product_id`]);
      const nameKey = ["name", "item_name", "product_name"].find((key) => Object.prototype.hasOwnProperty.call(item, key));
      const nameValue = nameKey ? item[nameKey] : undefined;
      if (nameKey && (typeof nameValue !== "string" || !nameValue.trim()))
        throw new DafterPayloadValidationError("اسم المنتج غير صالح", [`items[${index}].name`]);
      if (eventType === "order.created" && !productId)
        throw new DafterPayloadValidationError("معرّف المنتج مفقود", [`items[${index}].modrator_product_id`]);
      const result: NonNullable<DafterInboundWebhookPayload["items"]>[number] = { modrator_product_id: productId };
      if (nameKey) result.name = (nameValue as string).trim();
      if (item["quantity"] !== undefined) {
        if (typeof item["quantity"] !== "number" || !Number.isSafeInteger(item["quantity"]) || item["quantity"] < 1)
          throw new DafterPayloadValidationError("كمية الصنف غير صالحة", [`items[${index}].quantity`]);
        result.quantity = item["quantity"];
      }
      for (const [key, outKey] of [["unit_price", "unit_price"], ["cost_price", "cost_price"]] as const) {
        const amount = item[key];
        if (amount !== undefined) {
          if (amount !== null && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0))
            throw new DafterPayloadValidationError("سعر الصنف غير صالح", [`items[${index}].${key}`]);
          result[outKey] = amount as number | null;
        }
      }
      if (item["variant_id"] !== undefined) {
        if (item["variant_id"] !== null && typeof item["variant_id"] !== "string")
          throw new DafterPayloadValidationError("معرّف متغير الصنف غير صالح", [`items[${index}].variant_id`]);
        result.variant_id = item["variant_id"] as string | null;
      }
      return result;
    });
  }

  const customerValue = payload["customer"];
  let customer: DafterInboundWebhookPayload["customer"];
  if (customerValue !== undefined) {
    if (!customerValue || typeof customerValue !== "object" || Array.isArray(customerValue))
      throw new DafterPayloadValidationError("بيانات العميل غير صالحة", ["customer"]);
    customer = {};
    const record = customerValue as Record<string, unknown>;
    for (const key of ["name", "phone", "city", "address"] as const) {
      if (record[key] !== undefined) {
        if (record[key] !== null && typeof record[key] !== "string")
          throw new DafterPayloadValidationError("بيانات العميل غير صالحة", [`customer.${key}`]);
        customer[key] = record[key] as string | null;
      }
    }
  }
  for (const key of ["name", "phone", "city", "address"] as const) {
    if (payload[key] !== undefined && payload[key] !== null && typeof payload[key] !== "string")
      throw new DafterPayloadValidationError("بيانات العميل غير صالحة", [key]);
  }
  if (payload["notes"] !== undefined && payload["notes"] !== null && typeof payload["notes"] !== "string")
    throw new DafterPayloadValidationError("ملاحظات الطلب غير صالحة", ["notes"]);

  const collected = payload["collected_amount"];
  if (collected != null && (typeof collected !== "number" || !Number.isFinite(collected) || collected < 0))
    throw new DafterPayloadValidationError("مبلغ التحصيل غير صالح", ["collected_amount"]);
  const occurred = payload["occurred_at"];
  if (occurred != null && (typeof occurred !== "string" || !Number.isFinite(Date.parse(occurred))))
    throw new DafterPayloadValidationError("توقيت حدث Dafter غير صالح", ["occurred_at"]);

  const identity: { installation_id?: string; event_id?: string; idempotency_key?: string } = {};
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  for (const key of ["installation_id", "event_id"] as const) {
    const identityValue = payload[key];
    if (identityValue != null) {
      if (typeof identityValue !== "string" || !uuid.test(identityValue))
        throw new DafterPayloadValidationError("معرف الحدث أو التثبيت غير صالح", [key]);
      identity[key] = identityValue;
    }
  }
  if (payload["idempotency_key"] != null) {
    const key = payload["idempotency_key"];
    if (typeof key !== "string" || key.length < 1 || key.length > 200)
      throw new DafterPayloadValidationError("مفتاح الحدث غير صالح", ["idempotency_key"]);
    identity.idempotency_key = key;
  }

  const normalizedFinancials: NonNullable<DafterInboundWebhookPayload["financials"]> = { ...(financialRecord as DafterInboundWebhookPayload["financials"] ?? {}) };
  if (!Object.prototype.hasOwnProperty.call(normalizedFinancials, "items_subtotal") && Object.prototype.hasOwnProperty.call(payload, "subtotal"))
    normalizedFinancials.items_subtotal = payload["subtotal"] as number | null;
  if (!Object.prototype.hasOwnProperty.call(normalizedFinancials, "total_cod_amount") && Object.prototype.hasOwnProperty.call(payload, "total"))
    normalizedFinancials.total_cod_amount = payload["total"] as number | null;
  const normalizedCustomer: NonNullable<DafterInboundWebhookPayload["customer"]> = { ...(customer ?? {}) };
  for (const key of ["name", "phone", "city", "address"] as const) {
    if (!Object.prototype.hasOwnProperty.call(normalizedCustomer, key) && Object.prototype.hasOwnProperty.call(payload, key))
      normalizedCustomer[key] = payload[key] as string | null;
  }

  return {
    ...identity,
    event_type: eventType,
    modrator_order_id: id.trim(),
    ...(mappedStatus ? { status: mappedStatus.status, dafter_status: mappedStatus.dafter_status } : {}),
    ...(shippingFound && shippingFee !== undefined ? { shipping_fee: shippingFee } : {}),
    ...(shippingConfirmed !== undefined ? { shipping_cost_confirmed: shippingConfirmed } : {}),
    ...(items !== undefined ? { items } : {}),
    ...(Object.prototype.hasOwnProperty.call(payload, "collected_amount") ? { collected_amount: collected == null ? null : collected } : {}),
    occurred_at: occurred == null ? new Date().toISOString() : occurred as string,
    ...(Object.keys(normalizedCustomer).length ? { customer: normalizedCustomer } : {}),
    ...(financialRecord || Object.keys(normalizedFinancials).length ? { financials: normalizedFinancials } : {}),
    ...(payload["notes"] !== undefined ? { notes: payload["notes"] as string | null } : {}),
  };
}
