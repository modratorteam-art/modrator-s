export type DafterOutboundEvent = "order.created" | "order.updated" | "order.cancelled";

export type ModratorOrderStatus =
  "shipped" | "delivered" | "partially_delivered" | "returned" | "cancelled";

export type DafterStatus =
  "assigned" | "delivered" | "returned_partial" | "returned_full" | "cancelled";

export type DafterGeneralStatus =
  "in_delivery" | "delivered" | "partially_delivered" | "returned" | "cancelled";

export interface DafterOutboundOrderPayload {
  event: DafterOutboundEvent;
  modrator_order_id: string;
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
  };
  items: Array<{
    item_id: string;
    variant_id?: string;
    quantity: number;
    sale_price: number | null;
    cost_price: number | null;
  }>;
  financials: {
    items_subtotal: number;
    shipping_fee: number;
    total_cod_amount: number;
  };
}

export interface DafterInboundWebhookPayload {
  event_type: "order.status_changed";
  modrator_order_id: string;
  status: DafterGeneralStatus;
  dafter_status: DafterStatus;
  collected_amount: number;
  occurred_at: string;
}

export interface DafterOrderSource {
  id: string;
  reference: string | null;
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
  }>;
}

export interface DafterMerchantSource {
  workspace_id: string;
  store_name: string;
  contact_phone: string | null;
}
