import { toDafterOutboundOrderPayload } from "@/core/integrations/dafter/mapper";
import type { DafterOutboundEvent, DafterOrderSource } from "@/core/integrations/dafter/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { dafterAccessTokenForUser } from "@/lib/dafter-client.server";
import { getOrGenerateDafterWebhookSecret } from "@/lib/dafter-config.server";
import { createDafterSignature } from "@/core/integrations/dafter/signature";

export const DAFTER_OUTBOUND_URL =
  "https://makhzan-shahn-asaasy.vercel.app/api/public/integrations/modrator/orders";

export type DafterDispatchResult = {
  skipped?: true;
  reason?: "loop_prevention";
  ok?: true;
  eventId?: string;
  responseStatus?: number;
  responseBody?: string;
};

export async function postSignedDafterOrder(
  payload: ReturnType<typeof toDafterOutboundOrderPayload>,
  accessToken: string,
  sharedSecret: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; responseStatus: number; responseBody: string }> {
  const rawBody = JSON.stringify(payload);
  const signature = await createDafterSignature(rawBody, sharedSecret);
  const response = await fetcher(DAFTER_OUTBOUND_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "x-modrator-signature": signature,
    },
    body: rawBody,
    signal: AbortSignal.timeout(15_000),
  });
  return {
    ok: response.ok,
    responseStatus: response.status,
    responseBody: (await response.text()).slice(0, 2_000),
  };
}

/** Sends one real saved order through the connected store owner's Dafter OAuth connection. */
export async function dispatchOrderToDafter(
  orderId: string,
  event: DafterOutboundEvent,
): Promise<DafterDispatchResult> {
  // Dafter tables are already deployed but are not yet present in the checked-in generated Database type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabaseAdmin as any;
  const { data: order, error: orderError } = await db
    .from("orders")
    .select(
      "id,reference,delivery_zone_id,total,subtotal,shipping_amount,recipient_name,phone,shipping_address,shipping_city,status,status_source,workspace_id,customer_id,order_items(id,item_id,variant_id,quantity,unit_price,unit_cost),customers(name,phone,alternate_phone,governorate,city,address,landmark)",
    )
    .eq("id", orderId)
    .maybeSingle();
  if (orderError) throw new Error("تعذر تحميل الطلب لمزامنته مع Dafter");
  if (!order) throw new Error("الطلب غير موجود");

  if (order.status_source === "dafter") {
    return { skipped: true, reason: "loop_prevention" };
  }
  if (order.status === "cancelled" && event !== "order.cancelled") {
    event = "order.cancelled";
  }

  const { data: workspace, error: workspaceError } = await db
    .from("workspaces")
    .select("id,name,owner_id,dafter_merchant_name,dafter_merchant_phone")
    .eq("id", order.workspace_id)
    .maybeSingle();
  if (workspaceError || !workspace) throw new Error("تعذر تحميل بيانات مساحة المتجر");
  if (!workspace.owner_id) throw new Error("لا يوجد مالك لمساحة المتجر");

  const source = order as DafterOrderSource;
  if (order.delivery_zone_id) {
    const { data: region, error: regionError } = await db
      .from("shipping_regions")
      .select("dafter_delivery_zone_id")
      .eq("id", order.delivery_zone_id)
      .eq("workspace_id", order.workspace_id)
      .maybeSingle();
    const dafterZoneId = region?.dafter_delivery_zone_id as string | null | undefined;
    if (regionError || !dafterZoneId) {
      throw new Error("منطقة الشحن غير مربوطة صراحة بمنطقة Dafter في مساحة العمل");
    }
    const [zone, installation, connection] = await Promise.all([
      db
        .from("dafter_delivery_zones")
        .select("id,governorate_id")
        .eq("workspace_id", order.workspace_id)
        .eq("dafter_delivery_zone_id", dafterZoneId)
        .eq("is_active", true)
        .maybeSingle(),
      db
        .from("dafter_workspace_installations")
        .select("id")
        .eq("workspace_id", order.workspace_id)
        .eq("user_id", workspace.owner_id)
        .eq("status", "active")
        .maybeSingle(),
      db
        .from("oauth_connections")
        .select("status,scopes")
        .eq("user_id", workspace.owner_id)
        .eq("provider", "dafter")
        .maybeSingle(),
    ]);
    if (zone.error || !zone.data)
      throw new Error("منطقة Dafter غير موجودة أو معطلة في مساحة العمل");
    const { data: governorate, error: governorateError } = await db
      .from("dafter_governorates")
      .select("is_active")
      .eq("id", zone.data.governorate_id)
      .eq("workspace_id", order.workspace_id)
      .maybeSingle();
    if (governorateError || !governorate?.is_active) {
      throw new Error("محافظة منطقة Dafter غير موجودة أو معطلة في مساحة العمل");
    }
    if (installation.error || !installation.data) {
      throw new Error("ربط Dafter لهذه المساحة غير نشط");
    }
    if (
      connection.error ||
      connection.data?.status !== "connected" ||
      !(connection.data.scopes as string[] | null)?.includes("delivery_catalog:read")
    ) {
      throw new Error("اتصال Dafter لا يملك صلاحية قراءة كتالوج مناطق التوصيل");
    }
    source.shipping_regions = { dafter_delivery_zone_id: dafterZoneId };
  }
  const { data: savedEvent, error: outboxError } = await db
    .from("dafter_outbox_events")
    .insert({
      workspace_id: order.workspace_id,
      order_id: order.id,
      event_type: event,
      status: "pending",
      payload: null,
      attempts: 0,
    })
    .select("id")
    .single();
  if (outboxError || !savedEvent) throw new Error("تعذر تسجيل محاولة المزامنة في سجل Dafter");

  const updateOutbox = async (patch: Record<string, unknown>) => {
    const { error } = await db.from("dafter_outbox_events").update(patch).eq("id", savedEvent.id);
    if (error) console.error("Dafter outbox update failed", error.message);
  };

  let sentSuccessfully = false;
  try {
    const payload = toDafterOutboundOrderPayload(source, event, {
      workspace_id: workspace.id,
      store_name: workspace.dafter_merchant_name || workspace.name,
      contact_phone: workspace.dafter_merchant_phone ?? null,
    });
    const [accessToken, sharedSecret] = await Promise.all([
      dafterAccessTokenForUser(workspace.owner_id),
      getOrGenerateDafterWebhookSecret(),
    ]);
    const { ok, responseStatus, responseBody } = await postSignedDafterOrder(
      payload,
      accessToken,
      sharedSecret,
    );
    await updateOutbox({
      status: ok ? "sent" : "failed",
      attempts: 1,
      payload,
      response_status: responseStatus,
      last_error: ok ? null : `[${responseStatus}] ${responseBody}`.slice(0, 500),
      ...(ok ? { sent_at: new Date().toISOString() } : {}),
    });
    sentSuccessfully = ok;
    if (!ok) throw new Error(`رفض Dafter المزامنة (${responseStatus}): ${responseBody}`);

    const { error: markError } = await db
      .from("orders")
      .update({ dafter_status: "received" })
      .eq("id", order.id)
      .eq("workspace_id", order.workspace_id);
    if (markError) throw new Error("تم الإرسال إلى Dafter لكن تعذر تحديث حالة الطلب محلياً");
    return { ok: true, eventId: savedEvent.id, responseStatus, responseBody };
  } catch (error) {
    if (!sentSuccessfully) {
      await updateOutbox({
        status: "failed",
        attempts: 1,
        last_error: (error instanceof Error ? error.message : String(error)).slice(0, 500),
      });
    }
    throw error;
  }
}
