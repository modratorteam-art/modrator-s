import {
  buildDafterOrderEnvelope,
  toDafterOutboundOrderPayload,
  toReceiverContract,
} from "@/core/integrations/dafter/mapper";
import type {
  DafterOrderEnvelope,
  DafterOrderSnapshot,
  DafterOutboundEvent,
  DafterOutboundOrderPayload,
} from "@/core/integrations/dafter/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { dafterAccessTokenForUser } from "@/lib/dafter-client.server";
import {
  DAFTER_DEFAULT_ORIGIN,
  getConfiguredDafterWebhookSecret,
} from "@/lib/dafter-config.server";
import { dafterRejectionMessage } from "@/core/integrations/dafter/errors";
import { createDafterSignature } from "@/core/integrations/dafter/signature";
import { hasDafterOrderWriteScope } from "@/core/integrations/dafter/scopes";

export const DAFTER_OUTBOUND_URL = `${DAFTER_DEFAULT_ORIGIN}/api/public/integrations/modrator/orders`;
export const DAFTER_OUTBOX_MAX_ATTEMPTS = 8;
export const FATAL_HTTP_STATUSES = new Set([400, 401, 403, 404, 422]);

export function getDafterOutboundUrl(): string {
  const configured = process.env["DAFTER_OUTBOUND_URL"];
  const url = new URL(configured || DAFTER_OUTBOUND_URL);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    /^(localhost|127\.|\[|10\.|192\.168\.|169\.254\.)/i.test(url.hostname)
  )
    throw new Error("عنوان استقبال دفتر غير آمن");
  return url.toString();
}

export type DafterDispatchResult = {
  skipped?: true;
  reason?: "loop_prevention";
  ok?: true;
  eventId?: string;
  responseStatus?: number;
  responseBody?: string;
};

type OutboxEvent = {
  id: string;
  workspace_id: string;
  order_id: string;
  event_type: DafterOutboundEvent;
  attempts: number;
  payload: DafterOrderSnapshot | DafterOrderEnvelope | null;
  installation_id: string | null;
  idempotency_key: string;
  created_at: string;
};

export async function postSignedDafterOrder(
  payload: DafterOutboundOrderPayload | DafterOrderEnvelope,
  accessToken: string,
  sharedSecret: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; responseStatus: number; responseBody: string }> {
  const rawBody = JSON.stringify(payload);
  const signature = await createDafterSignature(rawBody, sharedSecret);
  const envelope = "schema_version" in payload ? payload : null;
  const response = await fetcher(getDafterOutboundUrl(), {
    method: "POST",
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
      "x-modrator-signature": signature,
      ...(envelope
        ? {
            "Idempotency-Key": envelope.idempotency_key,
            "x-dafter-installation-id": envelope.installation_id,
          }
        : {}),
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

const OUTBOX_LOCK_SECONDS = 120;
const PERMANENT_LOCAL_ERROR_HINTS = [
  "بلا أصناف",
  "إجمالي التحصيل غير محفوظ",
  "معرّف الصنف غير محفوظ",
  "معرّف الطلب غير محفوظ",
  "كمية الصنف غير صالحة",
  "لا تطابق مساحة الحدث",
  "نوع حدث Dafter غير مدعوم",
  "بلا لقطة محفوظة",
  "صيغة لقطة دفتر غير مدعومة",
  "غلاف الطلب لا يطابق الحدث",
  "رسوم الشحن غير محفوظة",
];

export function isPermanentDafterError(
  message: string,
  responseStatus: number | null,
  attempts: number,
): boolean {
  const temporary =
    message.includes("اتصال Dafter لصاحب التثبيت غير نشط") ||
    message.includes("تعذر تجديد اتصال Dafter مؤقتاً");
  if (temporary) return false;
  return (
    PERMANENT_LOCAL_ERROR_HINTS.some((hint) => message.includes(hint)) ||
    (responseStatus !== null && FATAL_HTTP_STATUSES.has(responseStatus)) ||
    attempts >= DAFTER_OUTBOX_MAX_ATTEMPTS
  );
}

function retryDelaySeconds(attempts: number): number {
  return Math.min(3600, 30 * 2 ** Math.max(0, Math.min(7, attempts - 1)));
}

// The database integration is ahead of the generated client in some imported deployments.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function sendEvent(db: any, event: OutboxEvent): Promise<DafterDispatchResult> {
  let responseStatus: number | null = null;
  try {
    if (!["order.created", "order.updated", "order.cancelled"].includes(event.event_type))
      throw new Error("نوع حدث Dafter غير مدعوم");
    const stored = event.payload;
    if (!stored)
      throw new Error("حدث قديم بلا لقطة محفوظة؛ يلزم مراجعة الحدث ولا يجوز اختلاق بياناته");
    const snapshot = "snapshot_version" in stored ? stored : null;
    const frozen = "schema_version" in stored ? stored : null;
    if (
      snapshot &&
      (snapshot.snapshot_version !== 1 ||
        snapshot.order.id !== event.order_id ||
        snapshot.order.workspace_id !== event.workspace_id ||
        snapshot.merchant.workspace_id !== event.workspace_id)
    )
      throw new Error("لقطة الطلب لا تطابق مساحة الحدث");
    if (
      frozen &&
      (frozen.schema_version !== 1 ||
        frozen.modrator_order_id !== event.order_id ||
        frozen.merchant.workspace_id !== event.workspace_id ||
        frozen.event_id !== event.id ||
        frozen.idempotency_key !== event.idempotency_key ||
        frozen.event_type !== event.event_type)
    )
      throw new Error("غلاف الطلب لا يطابق الحدث");
    if (!snapshot && !frozen) throw new Error("صيغة لقطة دفتر غير مدعومة");

    if (snapshot?.order.status_source === "dafter") {
      const settled = await db.rpc("settle_dafter_outbox_event_v2", {
        p_event_id: event.id,
        p_status: "sent",
        p_error: null,
        p_response_status: null,
        p_backoff_seconds: 0,
      });
      if (settled.error || settled.data !== true) throw new Error("تعذر إنهاء حدث منع الصدى");
      return { skipped: true, reason: "loop_prevention" };
    }
    const pinned = frozen?.installation_id ?? snapshot?.installation_id ?? event.installation_id;
    let installationQuery = db
      .from("dafter_workspace_installations")
      .select("id,user_id,status")
      .eq("workspace_id", event.workspace_id)
      .eq("status", "active");
    if (pinned) installationQuery = installationQuery.eq("id", pinned);
    const { data: installation, error: installationError } = await installationQuery.maybeSingle();
    if (installationError || !installation?.user_id)
      throw new Error("ربط Dafter لهذه المساحة غير نشط");
    const [role, connection] = await Promise.all([
      db.rpc("has_workspace_role", {
        _ws: event.workspace_id,
        _user: installation.user_id,
        _roles: ["owner", "admin"],
      }),
      db
        .from("oauth_connections")
        .select("status,scopes")
        .eq("user_id", installation.user_id)
        .eq("provider", "dafter")
        .maybeSingle(),
    ]);
    if (role.error || role.data !== true)
      throw new Error("صاحب تثبيت دفتر لم يعد مديراً لهذه المساحة");
    if (connection.error || connection.data?.status !== "connected")
      throw new Error("اتصال Dafter لصاحب التثبيت غير نشط");
    if (!hasDafterOrderWriteScope(connection.data.scopes))
      throw new Error("اتصال Dafter يحتاج إعادة الربط بصلاحية orders:write");

    let envelope =
      frozen ??
      (snapshot
        ? buildDafterOrderEnvelope(
            toDafterOutboundOrderPayload(snapshot.order, event.event_type, snapshot.merchant),
            {
              id: event.id,
              installation_id: installation.id,
              idempotency_key: event.idempotency_key,
              created_at: event.created_at,
            },
          )
        : null);
    if (!envelope) throw new Error("لا توجد حمولة صالحة للإرسال");
    let resolvedZone = false;
    if (!envelope.delivery_zone_id) {
      const { resolveDafterOrderZone } = await import("@/lib/dafter-zone-resolver.server");
      const deliveryZoneId = await resolveDafterOrderZone(
        db,
        event.workspace_id,
        installation.user_id,
        envelope.customer,
      );
      envelope = {
        ...envelope,
        delivery_zone_id: deliveryZoneId,
        data: { ...envelope.data, delivery_zone_id: deliveryZoneId },
      };
      resolvedZone = true;
    } else {
      const { data: zone, error } = await db
        .from("dafter_delivery_zones")
        .select("id,governorate_id")
        .eq("workspace_id", event.workspace_id)
        .eq("dafter_delivery_zone_id", envelope.delivery_zone_id)
        .eq("is_active", true)
        .maybeSingle();
      if (error || !zone) throw new Error("منطقة Dafter غير موجودة أو معطلة في مساحة العمل");
      const governorate = await db
        .from("dafter_governorates")
        .select("is_active")
        .eq("id", zone.governorate_id)
        .eq("workspace_id", event.workspace_id)
        .maybeSingle();
      if (governorate.error || !governorate.data?.is_active)
        throw new Error("محافظة منطقة Dafter غير نشطة");
    }
    if (!frozen || resolvedZone) {
      const saved = await db
        .from("dafter_outbox_events")
        .update({ payload: envelope, installation_id: installation.id })
        .eq("id", event.id)
        .eq("workspace_id", event.workspace_id);
      if (saved.error) throw new Error("تعذر تثبيت غلاف الحدث قبل الإرسال");
    }
    // A locally generated replacement cannot match Dafter's secret and must never be used implicitly.
    const [token, secret] = await Promise.all([
      dafterAccessTokenForUser(installation.user_id),
      getConfiguredDafterWebhookSecret(),
    ]);
    // Frozen envelopes from before the contract fix are normalized at send time; business values are unchanged.
    const response = await postSignedDafterOrder(toReceiverContract(envelope), token, secret);
    responseStatus = response.responseStatus;
    if (!response.ok) {
      if (response.responseStatus === 404 && event.event_type !== "order.created") {
        const created = await db
          .from("dafter_outbox_events")
          .select("id")
          .eq("workspace_id", event.workspace_id)
          .eq("order_id", event.order_id)
          .eq("event_type", "order.created")
          .eq("status", "sent")
          .limit(1)
          .maybeSingle();
        if (
          !created.error &&
          !created.data &&
          snapshot?.order.total != null &&
          snapshot.order.order_items?.length &&
          snapshot.order.shipping_amount != null
        ) {
          const queued = await db.rpc("enqueue_dafter_order_event", {
            _order_id: event.order_id,
            _event_type: "order.created",
          });
          if (queued.error)
            console.error("Dafter create recovery enqueue failed", queued.error.code ?? "unknown");
        }
      }
      throw new Error(dafterRejectionMessage(response.responseStatus, response.responseBody));
    }
    const settled = await db.rpc("settle_dafter_outbox_event_v2", {
      p_event_id: event.id,
      p_status: "sent",
      p_error: null,
      p_response_status: responseStatus,
      p_backoff_seconds: 0,
    });
    if (settled.error || settled.data !== true) throw new Error("تعذر تثبيت نجاح حدث Dafter");
    const syncStatus = await db.rpc("record_order_sync_status", {
      p_order_id: event.order_id,
      p_status: "send_succeeded",
      p_app: "Dafter",
      p_occurred_at: new Date().toISOString(),
      p_error: null,
    });
    if (syncStatus.error)
      console.error("Dafter sync status recording failed", syncStatus.error.code ?? "unknown");
    // Transport acknowledgement must not alter business state or create a new outbound event.
    return { ok: true, eventId: event.id, responseStatus, responseBody: response.responseBody };
  } catch (error) {
    const message = error instanceof Error ? error.message : "فشل إرسال حدث Dafter";
    const quarantined = isPermanentDafterError(message, responseStatus, event.attempts);
    const settled = await db.rpc("settle_dafter_outbox_event_v2", {
      p_event_id: event.id,
      p_status: quarantined ? "dead_letter" : "failed",
      p_error: (quarantined ? `Quarantined (DLQ): ${message}` : message).slice(0, 500),
      p_response_status: responseStatus,
      p_backoff_seconds: quarantined ? 0 : retryDelaySeconds(event.attempts),
    });
    if (settled.error || settled.data !== true) {
      console.error("Dafter outbox settlement failed", settled.error?.code ?? "lease expired");
    }
    try {
      const syncStatus = await db.rpc("record_order_sync_status", {
        p_order_id: event.order_id,
        p_status: "send_failed",
        p_app: "Dafter",
        p_occurred_at: new Date().toISOString(),
        p_error: message,
      });
      if (syncStatus.error)
        console.error("Dafter sync status recording failed", syncStatus.error.code ?? "unknown");
    } catch (statusError) {
      console.error(
        "Dafter sync status recording failed",
        statusError instanceof Error ? statusError.message : "unknown",
      );
    }
    throw new Error(message);
  }
}

export async function dispatchOrderToDafter(
  orderId: string,
  event: DafterOutboundEvent,
): Promise<DafterDispatchResult> {
  const { data: order, error } = await supabaseAdmin
    .from("orders")
    .select("id,status_source")
    .eq("id", orderId)
    .maybeSingle();
  if (error || !order) throw new Error("الطلب غير موجود");
  if (order.status_source === "dafter") return { skipped: true, reason: "loop_prevention" };
  // Database triggers capture changes at transaction end. Reuse their newest ready event
  // rather than creating a duplicate in this follow-up request.
  const existing = await supabaseAdmin
    .from("dafter_outbox_events")
    .select("id")
    .eq("order_id", orderId)
    .eq("event_type", event)
    .in("status", ["pending", "processing", "failed"])
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (existing.error) throw new Error("تعذر قراءة حدث الطلب المحفوظ");
  if (!existing.data) {
    const queued = await supabaseAdmin.rpc("enqueue_dafter_order_event", {
      _order_id: orderId,
      _event_type: event,
    });
    if (queued.error) throw new Error("تعذر تسجيل لقطة الطلب");
  }
  const claim = await supabaseAdmin.rpc("claim_dafter_order_event", { p_order_id: orderId });
  const claimed = claim.data?.[0] as OutboxEvent | undefined;
  if (claim.error || !claimed) throw new Error("الطلب قيد المزامنة؛ حاول لاحقاً");
  return sendEvent(supabaseAdmin, claimed);
}

export async function processDafterOutboxBatch(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  db: any = supabaseAdmin,
  limit = 25,
): Promise<{ claimed: number; sent: number; failed: number }> {
  const claim = await db.rpc("claim_dafter_outbox_batch_v2", {
    p_limit: Number.isFinite(limit) ? Math.max(1, Math.min(100, Math.floor(limit))) : 25,
    p_lock_seconds: OUTBOX_LOCK_SECONDS,
  });
  if (claim.error) throw new Error("تعذر حجز أحداث Dafter من قائمة الانتظار");
  const events = (claim.data ?? []) as OutboxEvent[];
  let sent = 0;
  let failed = 0;
  for (let i = 0; i < events.length; i += 5) {
    const results = await Promise.allSettled(
      events.slice(i, i + 5).map((event) => sendEvent(db, event)),
    );
    for (const result of results) {
      if (result.status === "fulfilled") sent++;
      else failed++;
    }
  }
  return { claimed: events.length, sent, failed };
}
