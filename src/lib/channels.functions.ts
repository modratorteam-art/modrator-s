// Authenticated server functions for channels, deliveries and integration status.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const scopeIn = z.object({ workspaceId: z.string().uuid(), system: z.enum(["services", "ecommerce"]) });
const channelIn = z.enum(["messenger", "whatsapp"]);

async function requireAdmin(db: any, ws: string, userId: string) {
  const r = await db.rpc("has_workspace_role", { _ws: ws, _user: userId, _roles: ["owner", "admin"] });
  if (r.error || !r.data) throw new Error("هذا الإجراء متاح لمالك المساحة أو المدير فقط");
}

/** Actual status of every integration (computed server-side; secrets are never returned). */
export const getIntegrationStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    const db = context.supabase;
    const member = await db.rpc("is_workspace_member", { _ws: data.workspaceId, _user: context.userId });
    if (!member.data) throw new Error("لا تملك صلاحية الوصول");
    const { ADAPTERS } = await import("./channels.server");
    const { deriveConnectionStatus } = await import("@/core/channels");
    const rows = (await db.from("channel_connections").select("*").eq("workspace_id", data.workspaceId).eq("system", data.system)).data ?? [];
    // Messenger readiness comes from /admin/meta settings (DB first, env fallback), not env only.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig } = await import("./meta.server");
    const mc = await metaConfig(supabaseAdmin);
    const messengerReady = mc.ready;
    // WhatsApp is ready for one-click signup when the Meta app is ready AND a signup Configuration ID is set.
    const waReady = (mc.ready && !!mc.waConfigId) || ADAPTERS.whatsapp.configured();
    const channels = (["messenger", "whatsapp"] as const).map((ch) => {
      const r = rows.find((x) => x.channel === ch);
      const configured = ch === "messenger" ? messengerReady : waReady;
      return {
        channel: ch, configured, externalId: r?.external_id ?? null, displayName: r?.display_name ?? null,
        lastError: r?.last_error ?? null, lastInboundAt: r?.last_inbound_at ?? null, lastOutboundAt: r?.last_outbound_at ?? null, lastCheckedAt: r?.last_checked_at ?? null,
        status: deriveConnectionStatus({ configured, externalId: r?.external_id ?? null, credentialOk: r?.last_checked_at ? r.status !== "disconnected" : null, lastError: r?.status === "disconnected" ? null : r?.last_error ?? null, lastInboundAt: r?.last_inbound_at ?? null, lastOutboundAt: r?.last_outbound_at ?? null }),
      };
    });
    const ai = (await supabaseAdmin.from("ai_usage_charges").select("created_at").eq("workspace_id", data.workspaceId).order("created_at", { ascending: false }).limit(1)).data?.[0];
    // AI is configured when the built-in gateway key exists OR an enabled OpenAI key was saved from /admin/openai.
    const openaiKey = (await supabaseAdmin.from("openai_credentials").select("kind").eq("enabled", true).limit(1)).data?.[0];
    return {
      channels,
      ai: { configured: !!process.env["LOVABLE_API_KEY"] || !!openaiKey, lastSuccessAt: ai?.created_at ?? null },
      payments: { configured: false },
    };
  });

/** Messenger handover conflict status for the caller's own workspace (members only; reads run under RLS). */
export const getMessengerHandoverAlert = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    const member = await context.supabase.rpc("is_workspace_member", { _ws: data.workspaceId, _user: context.userId });
    if (!member.data) throw new Error("لا تملك صلاحية الوصول");
    const { messengerHandoverAlert } = await import("./channels.server");
    return messengerHandoverAlert(context.supabase, data.workspaceId, data.system);
  });

/** Save the page id (Messenger) or phone_number_id (WhatsApp) that routes inbound messages to this workspace/system. */
export const saveChannelConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn.extend({ channel: channelIn, externalId: z.string().trim().regex(/^\d{5,25}$/, "معرّف رقمي فقط") }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { audit } = await import("./channels.server");
    const taken = (await supabaseAdmin.from("channel_connections").select("workspace_id, system").eq("channel", data.channel).eq("external_id", data.externalId).maybeSingle()).data;
    if (taken && (taken.workspace_id !== data.workspaceId || taken.system !== data.system)) throw new Error("هذا الحساب مربوط بمساحة عمل أو نظام آخر");
    const r = await supabaseAdmin.from("channel_connections").upsert({
      workspace_id: data.workspaceId, system: data.system, channel: data.channel, external_id: data.externalId,
      status: "needs_setup", last_error: null, last_checked_at: null, last_inbound_at: null, last_outbound_at: null,
    }, { onConflict: "workspace_id,system,channel" });
    if (r.error) throw new Error(r.error.message);
    await audit(supabaseAdmin, { workspace_id: data.workspaceId, system: data.system, actor_id: context.userId, action: "channel.configured", target: data.channel, details: { external_id: data.externalId } });
    return { ok: true };
  });

/** Real credential check against the platform. Does not by itself mark the channel "connected and tested". */
export const checkChannel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn.extend({ channel: channelIn }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { checkCredentials, audit } = await import("./channels.server");
    const row = (await supabaseAdmin.from("channel_connections").select("*").eq("workspace_id", data.workspaceId).eq("system", data.system).eq("channel", data.channel).maybeSingle()).data;
    let pageToken: string | null = null;
    if (row) { const { pageTokenFor } = await import("./meta.server"); pageToken = await pageTokenFor(supabaseAdmin, row.id); }
    const res = await checkCredentials(data.channel, row?.external_id ?? null, pageToken);
    if (row) await supabaseAdmin.from("channel_connections").update({ status: res.ok ? "needs_setup" : "disconnected", last_error: res.error, display_name: res.name ?? row.display_name, last_checked_at: new Date().toISOString() }).eq("id", row.id);
    await audit(supabaseAdmin, { workspace_id: data.workspaceId, system: data.system, actor_id: context.userId, action: "channel.checked", target: data.channel, details: { ok: res.ok, error: res.error } });
    return res;
  });

/** Send an approved reply through its conversation's channel (idempotent per draft). */
export const sendReplyDraft = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ draftId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    // RLS read proves the caller is a member of the draft's workspace.
    const d = (await context.supabase.from("manual_outbox").select("id, status").eq("id", data.draftId).maybeSingle()).data;
    if (!d) throw new Error("الرد غير موجود");
    if (d.status !== "approved") throw new Error("يجب اعتماد الرد قبل إرساله");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { deliverDraft } = await import("./channels.server");
    return deliverDraft(supabaseAdmin, d.id, { actorId: context.userId });
  });

/** Operator decision on a delivery that needs review (unknown result / exhausted / failed). */
export const resolveDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ deliveryId: z.string().uuid(), action: z.enum(["resend", "mark_failed"]) }))
  .handler(async ({ data, context }) => {
    const del = (await context.supabase.from("outbound_deliveries").select("id, workspace_id, system, status, manual_reply_id").eq("id", data.deliveryId).maybeSingle()).data;
    if (!del) throw new Error("العملية غير موجودة");
    await requireAdmin(context.supabase, del.workspace_id, context.userId);
    if (!["unknown", "exhausted", "failed"].includes(del.status)) throw new Error("هذه العملية لا تحتاج مراجعة");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { attemptDelivery, audit } = await import("./channels.server");
    await audit(supabaseAdmin, { workspace_id: del.workspace_id, system: del.system, actor_id: context.userId, action: `delivery.review.${data.action}`, target: del.id, details: { from: del.status } });
    if (data.action === "mark_failed") {
      await supabaseAdmin.from("outbound_deliveries").update({ status: "failed" }).eq("id", del.id);
      await supabaseAdmin.from("manual_outbox").update({ status: "send_failed" }).eq("id", del.manual_reply_id);
      return { status: "failed" };
    }
    // Explicit human decision to resend (operator accepts duplicate risk for "unknown").
    await supabaseAdmin.from("outbound_deliveries").update({ status: "retry", next_attempt_at: new Date().toISOString(), max_attempts: 99 }).eq("id", del.id).eq("status", del.status);
    await supabaseAdmin.from("manual_outbox").update({ status: "approved" }).eq("id", del.manual_reply_id);
    return attemptDelivery(supabaseAdmin, del.id);
  });

/** Run bounded recovery now (due webhook events + scheduled retries). */
export const runRecovery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { recoverDue } = await import("./channels.server");
    return recoverDue(supabaseAdmin, 10);
  });
