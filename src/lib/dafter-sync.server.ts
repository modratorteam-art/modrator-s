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

  const source = { ...order, delivery_zone_id: order.delivery_zone_id ?? null } as DafterOrderSource;
  if (order.delivery_zone_id) {
    const { data: region, error: regionError } = await db
      .from("shipping_regions")
      .select("dafter_delivery_zone_id")
      .eq("id", order.delivery_zone_id)
      .eq("workspace_id", order.workspace_id)
      .maybeSingle();
    const dafterZoneId = region?.dafter_delivery_zone_id as string | null | undefined;
    if (regionError) throw new Error("تعذر قراءة منطقة الشحن");
    if (dafterZoneId) {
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
      locked_until: new Date(Date.now() + OUTBOX_LOCK_SECONDS * 1000).toISOString(),
    })
    .select("id")
    .single();
  if (outboxError || !savedEvent) throw new Error("تعذر تسجيل محاولة المزامنة في سجل Dafter");

  const updateOutbox = async (patch: Record<string, unknown>) => {
    const update = {
      ...patch,
      locked_until: null,
      ...(patch["status"] === "failed"
        ? { next_attempt_at: new Date(Date.now() + BACKOFF_BASE_SECONDS * 1000).toISOString() }
        : {}),
    };
    const { error } = await db.from("dafter_outbox_events").update(update).eq("id", savedEvent.id);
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
      last_error: ok ? null : `[${responseStatus}] رفض Dafter الطلب`,
      ...(ok ? { sent_at: new Date().toISOString() } : {}),
    });
    sentSuccessfully = ok;
    if (!ok) throw new Error(`رفض Dafter المزامنة برمز HTTP ${responseStatus}`);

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

const OUTBOX_LOCK_SECONDS = 3600;
const BACKOFF_BASE_SECONDS = 30;
const BACKOFF_MAX_SECONDS = 3600;

function retryDelaySeconds(attempts: number): number {
  const exponent = Math.max(0, Math.min(7, attempts - 1));
  return Math.min(BACKOFF_MAX_SECONDS, BACKOFF_BASE_SECONDS * 2 ** exponent);
}

/** Claims and processes a bounded batch of durable Dafter events. */
export async function processDafterOutboxBatch(
  // The Dafter RPCs are not yet represented in the generated Supabase Database type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any = supabaseAdmin,
  limit = 25,
): Promise<{ claimed: number; sent: number; failed: number }> {
  const claim = await db.rpc("claim_dafter_outbox_batch_v2", {
    p_limit: Math.max(1, Math.min(100, Math.floor(limit))),
    p_lock_seconds: OUTBOX_LOCK_SECONDS,
  });
  if (claim.error) throw new Error("تعذر حجز أحداث Dafter من قائمة الانتظار");

  const events = (claim.data ?? []) as Array<{
    id: string;
    workspace_id: string;
    order_id: string;
    event_type: DafterOutboundEvent;
    attempts: number;
  }>;
  let sent = 0;
  let failed = 0;

  for (const event of events) {
    let responseStatus: number | null = null;
    try {
      if (
        !(["order.created", "order.updated", "order.cancelled"] as string[]).includes(
          event.event_type,
        )
      ) {
        throw new Error("نوع حدث Dafter غير مدعوم");
      }

      const { data: order, error: orderError } = await db
        .from("orders")
        .select(
          "id,reference,delivery_zone_id,total,subtotal,shipping_amount,recipient_name,phone,shipping_address,shipping_city,status,status_source,workspace_id,customer_id,order_items(id,item_id,variant_id,quantity,unit_price,unit_cost),customers(name,phone,alternate_phone,governorate,city,address,landmark)",
        )
        .eq("id", event.order_id)
        .eq("workspace_id", event.workspace_id)
        .maybeSingle();
      if (orderError || !order || order.workspace_id !== event.workspace_id) {
        throw new Error("الطلب غير موجود في مساحة العمل المسجلة للحدث");
      }
      if (order.status_source === "dafter") {
        const settled = await db.rpc("settle_dafter_outbox_event_v2", {
          p_event_id: event.id,
          p_status: "sent",
          p_error: null,
          p_response_status: null,
          p_backoff_seconds: 0,
        });
        if (settled.error || settled.data !== true) throw new Error("تعذر إنهاء حدث منع الصدى");
        sent += 1;
        continue;
      }

      const { data: workspace, error: workspaceError } = await db
        .from("workspaces")
        .select("id,name,owner_id,dafter_merchant_name,dafter_merchant_phone")
        .eq("id", event.workspace_id)
        .maybeSingle();
      if (workspaceError || !workspace?.owner_id)
        throw new Error("تعذر التحقق من مالك مساحة Dafter");

      const [installation, connection] = await Promise.all([
        db
          .from("dafter_workspace_installations")
          .select("id")
          .eq("workspace_id", event.workspace_id)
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
      if (installation.error || !installation.data)
        throw new Error("ربط Dafter لهذه المساحة غير نشط");
      if (connection.error || connection.data?.status !== "connected") {
        throw new Error("اتصال Dafter لمالك المساحة غير نشط");
      }

      const source = { ...order, delivery_zone_id: order.delivery_zone_id ?? null } as DafterOrderSource;
      if (order.delivery_zone_id) {
        const { data: region, error: regionError } = await db
          .from("shipping_regions")
          .select("dafter_delivery_zone_id")
          .eq("id", order.delivery_zone_id)
          .eq("workspace_id", event.workspace_id)
          .maybeSingle();
        const zoneId = region?.dafter_delivery_zone_id as string | null | undefined;
        if (regionError) throw new Error("تعذر قراءة منطقة الشحن");
        if (zoneId) {
        const { data: zone, error: zoneError } = await db
          .from("dafter_delivery_zones")
          .select("id,governorate_id")
          .eq("workspace_id", event.workspace_id)
          .eq("dafter_delivery_zone_id", zoneId)
          .eq("is_active", true)
          .maybeSingle();
        if (zoneError || !zone) throw new Error("منطقة Dafter غير موجودة أو معطلة في مساحة العمل");
        const { data: governorate, error: governorateError } = await db
          .from("dafter_governorates")
          .select("is_active")
          .eq("id", zone.governorate_id)
          .eq("workspace_id", event.workspace_id)
          .maybeSingle();
        if (governorateError || !governorate?.is_active) {
          throw new Error("محافظة منطقة Dafter غير موجودة أو معطلة في مساحة العمل");
        }
        source.shipping_regions = { dafter_delivery_zone_id: zoneId };
        }
      }

      const outboundEvent = order.status === "cancelled" ? "order.cancelled" : event.event_type;
      const payload = toDafterOutboundOrderPayload(source, outboundEvent, {
        workspace_id: workspace.id,
        store_name: workspace.dafter_merchant_name || workspace.name,
        contact_phone: workspace.dafter_merchant_phone ?? null,
      });
      const { error: payloadError } = await db
        .from("dafter_outbox_events")
        .update({ payload })
        .eq("id", event.id)
        .eq("workspace_id", event.workspace_id);
      if (payloadError) throw new Error("تعذر حفظ حمولة حدث Dafter قبل الإرسال");

      const [accessToken, sharedSecret] = await Promise.all([
        dafterAccessTokenForUser(workspace.owner_id),
        getOrGenerateDafterWebhookSecret(),
      ]);
      const response = await postSignedDafterOrder(payload, accessToken, sharedSecret);
      responseStatus = response.responseStatus;
      if (!response.ok) throw new Error(`رفض Dafter الطلب برمز HTTP ${response.responseStatus}`);

      const { error: orderUpdateError } = await db
        .from("orders")
        .update({ dafter_status: "received" })
        .eq("id", order.id)
        .eq("workspace_id", event.workspace_id);
      if (orderUpdateError) throw new Error("تم إرسال الطلب لكن تعذر تحديث حالته محلياً");

      const settled = await db.rpc("settle_dafter_outbox_event_v2", {
        p_event_id: event.id,
        p_status: "sent",
        p_error: null,
        p_response_status: responseStatus,
        p_backoff_seconds: 0,
      });
      if (settled.error || settled.data !== true) throw new Error("تعذر تثبيت نجاح حدث Dafter");
      sent += 1;
    } catch (error) {
      const message = error instanceof Error ? error.message : "فشل إرسال حدث Dafter";
      const { error: settleError } = await db.rpc("settle_dafter_outbox_event_v2", {
        p_event_id: event.id,
        p_status: "failed",
        p_error: message.slice(0, 500),
        p_response_status: responseStatus,
        p_backoff_seconds: retryDelaySeconds(event.attempts),
      });
      if (settleError)
        console.error("Dafter outbox settlement failed", settleError.code ?? "unknown");
      failed += 1;
    }
  }

  return { claimed: events.length, sent, failed };
}
