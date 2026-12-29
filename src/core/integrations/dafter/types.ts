export type DafterOutboundEvent = "order.created" | "order.updated" | "order.cancelled";

export type ModratorOrderStatus =
  | "pending" | "confirmed" | "review" | "deferred" | "shipped" | "delivered"
  | "partially_delivered" | "partially_returned" | "returned" | "cancelled" | "redispatch";

export type DafterStatus =
  | "new" | "confirmed" | "review" | "postponed" | "assigned" | "received" | "delivered"
  | "partially_delivered" | "returned_partial" | "returned_full" | "cancelled" | "redispatch";

export type DafterGeneralStatus =
  | "pending" | "new" | "confirmed" | "review" | "deferred" | "postponed" | "in_delivery"
  | "shipped" | "delivered" | "partially_delivered" | "partially_returned" | "returned" | "cancelled" | "redispatch";

export type DafterInboundEventType = "order.created" | "order.updated" | "order.cancelled" | "order.status_changed";

export type OrderSyncStatus =
  | "send_succeeded"
  | "send_failed"
  | "update_succeeded"
  | "update_failed";

export interface DafterOutboundOrderPayload {
  event: DafterOutboundEvent;
  modrator_order_id: string;
  order_reference?: string;
  status?: ModratorOrderStatus;
  notes?: string | null;
  delivery_zone_id: string | null;
  customer: {
    name: string | null;
    phone: string | null;
    alternate_phone: string | null;
    governorate: string | null;
    city: string | null;
    address: string | null;
    landmark: string | null;
  };
  merchant: {
    workspace_id: string;
    store_name: string;
    contact_phone: string | null;
    merchant_id?: string;
    name?: string;
    phone?: string | null;
  };
  items: Array<{
    item_id: string;
    modrator_product_id?: string;
    modrator_variant_id?: string;
    name?: string;
    unit_price?: number;
    total_price?: number;
    variant_id?: string;
    quantity: number;
    sale_price: number | null;
    cost_price: number | null;
    dafter_product_id?: string | null;
    dafter_variant_id?: string | null;
  }>;
  financials: {
    items_subtotal: number | null;
    shipping_fee: number | null;
    total_cod_amount: number;
  };
}

/** Additive envelope retains the existing order contract at the top level. */
export type DafterOrderEnvelope = DafterOutboundOrderPayload & {
  schema_version: 1;
  event_id: string;
  event_type: DafterOutboundEvent;
  installation_id: string;
  idempotency_key: string;
  occurred_at: string;
  data: DafterOutboundOrderPayload;
};

export type DafterOrderSnapshot = {
  snapshot_version: 1;
  installation_id: string | null;
  order: DafterOrderSource & { workspace_id: string; status: string; status_source: string | null };
  merchant: DafterMerchantSource;
};

export interface DafterInboundWebhookPayload {
  event_type: DafterInboundEventType;
  modrator_order_id: string;
  status?: DafterGeneralStatus | null;
  dafter_status?: DafterStatus | null;
  shipping_fee?: number | null;
  shipping_cost_confirmed?: boolean;
  items?: Array<{
    modrator_product_id: string;
    name?: string;
    quantity?: number;
    unit_price?: number | null;
    cost_price?: number | null;
    variant_id?: string | null;
  }>;
  collected_amount?: number | null;
  occurred_at: string;
  customer?: { name?: string | null; phone?: string | null; city?: string | null; address?: string | null };
  financials?: { items_subtotal?: number | null; total_cod_amount?: number | null; shipping_fee?: number | null };
  notes?: string | null;
  installation_id?: string;
  event_id?: string;
  idempotency_key?: string;
}

export interface DafterOrderSource {
  id: string;
  reference: string | null;
  status?: string;
  notes?: string | null;
  delivery_zone_id?: string | null;
  total: number | string | null;
  subtotal: number | string | null;
  shipping_amount: number | string | null;
  recipient_name: string | null;
  phone: string | null;
  shipping_address: string | null;
  shipping_city: string | null;
  shipping_regions?: { dafter_delivery_zone_id: string | null } | null;
  customers?: {
    name: string;
    phone: string | null;
    alternate_phone?: string | null;
    governorate?: string | null;
    city?: string | null;
    address?: string | null;
    landmark?: string | null;
  } | null;
  order_items: Array<{
    id: string;
    item_id: string | null;
    variant_id: string | null;
    quantity: number;
    unit_price: number | string | null;
    unit_cost: number | string | null;
    item_name?: string | null;
    dafter_product_id?: string | null;
    dafter_variant_id?: string | null;
  }>;
}

export interface DafterMerchantSource {
  workspace_id: string;
  store_name: string;
  contact_phone: string | null;
}
