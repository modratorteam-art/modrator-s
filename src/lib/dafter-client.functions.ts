import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  DAFTER_OAUTH_SCOPE,
  DAFTER_OAUTH_SCOPES,
  hasDafterOrderWriteScope,
} from "@/core/integrations/dafter/scopes";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { randomBase64Url, sha256Base64Url, sha256Hex } from "@/lib/oauth-core";
import { oauthDb } from "@/lib/oauth-provider.server";

export const getDafterConnection = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    let configured = false;
    try {
      const dafterConfig = await import("@/lib/dafter-config.server");
      configured = !!(await dafterConfig.getDafterConfig());
    } catch {
      configured = false;
    }
    const db = await oauthDb();
    const { data, error } = await db
      .from("oauth_connections")
      .select("status,scopes,expires_at,remote_account_label,created_at,updated_at")
      .eq("user_id", context.userId)
      .eq("provider", "dafter")
      .maybeSingle();
    if (error) throw new Error("تعذر تحميل حالة اتصال Dafter");
    return {
      configured,
      connection: data?.status === "revoked" ? null : (data ?? null),
    };
  });

export const startDafterConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ workspaceId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const config = await (await import("@/lib/dafter-config.server")).getDafterConfig();
    if (!config) throw new Error("تكامل Dafter غير مهيأ بعد؛ يجب إعداد بيانات OAuth الخادمية");
    const { data: canManage, error: roleError } = await context.supabase.rpc("has_workspace_role", {
      _ws: data.workspaceId,
      _user: context.userId,
      _roles: ["owner", "admin"],
    });
    if (roleError || !canManage) throw new Error("يتطلب ربط Dafter دور المالك أو المدير");

    const db = await oauthDb();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = db as any;
    const { data: existing, error: installationReadError } = await admin
      .from("dafter_workspace_installations")
      .select("id,user_id,status")
      .eq("workspace_id", data.workspaceId)
      .maybeSingle();
    if (installationReadError) throw new Error("تعذر فحص ربط مساحة العمل");
    if (existing && existing.user_id !== context.userId) {
      throw new Error("ربط Dafter لهذه المساحة مملوك لحساب آخر؛ يجب أن يجدده صاحبه");
    }
    let installationId = existing?.id as string | undefined;
    if (!installationId) {
      const { data: created, error: installationCreateError } = await admin
        .from("dafter_workspace_installations")
        .insert({ workspace_id: data.workspaceId, user_id: context.userId, status: "pending" })
        .select("id")
        .single();
      if (installationCreateError || !created) throw new Error("تعذر إنشاء معرّف تثبيت Dafter");
      installationId = created.id as string;
    } else if (existing.status === "revoked") {
      const { error: reopenError } = await admin
        .from("dafter_workspace_installations")
        .update({ status: "pending", updated_at: new Date().toISOString() })
        .eq("id", installationId)
        .eq("user_id", context.userId);
      if (reopenError) throw new Error("تعذر إعادة فتح ربط Dafter للمساحة");
    }

    const state = randomBase64Url(32);
    const verifier = randomBase64Url(32);
    const challenge = await sha256Base64Url(verifier);
    const { vaultSeal } = await import("@/lib/vault.server");
    const verifierBox = await vaultSeal(verifier);
    const now = Date.now();
    const { error } = await db.from("oauth_client_states").insert({
      state_hash: await sha256Hex(state),
      user_id: context.userId,
      code_verifier_ciphertext: verifierBox.ciphertext,
      code_verifier_iv: verifierBox.iv,
      requested_scopes: [...DAFTER_OAUTH_SCOPES],
      expires_at: new Date(now + 15 * 60_000).toISOString(),
    });
    if (error) throw new Error("تعذر بدء جلسة الربط؛ أعد المحاولة");
    await db.from("oauth_client_states").delete().lt("expires_at", new Date(now).toISOString());
    const authorize = new URL(config.authorizeUrl);
    authorize.searchParams.set("client_id", config.clientId);
    authorize.searchParams.set("redirect_uri", config.redirectUri);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("scope", DAFTER_OAUTH_SCOPE);
    authorize.searchParams.set("installation_id", installationId);
    authorize.searchParams.set("code_challenge", challenge);
    authorize.searchParams.set("code_challenge_method", "S256");
    return { authorizeUrl: authorize.toString() };
  });

export const disconnectDafter = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await (await import("@/lib/dafter-client.server")).disconnectDafterForUser(context.userId);
    return { ok: true };
  });

export const listGrantedOAuthApps = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const db = await oauthDb();
    const { data: grants, error } = await db
      .from("oauth_issued_user_tokens")
      .select("id,client_id,scopes,expires_at,refresh_expires_at,revoked_at,created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new Error("تعذر تحميل التطبيقات المصرح لها");
    const clientIds = [...new Set((grants ?? []).map((grant) => grant.client_id))];
    const names = new Map<string, string>();
    if (clientIds.length) {
      const { data: clients } = await db
        .from("oauth_clients")
        .select("client_id,name")
        .in("client_id", clientIds);
      for (const client of clients ?? []) names.set(client.client_id, client.name);
    }
    return (grants ?? []).map((grant) => ({
      ...grant,
      client_name: names.get(grant.client_id) ?? "تطبيق غير معروف",
      active: !grant.revoked_at && Date.parse(grant.expires_at) > Date.now(),
    }));
  });

export const revokeGrantedOAuthApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ grantId: z.string().uuid() }))
  .handler(async ({ context, data }) => {
    const db = await oauthDb();
    const { data: row, error } = await db
      .from("oauth_issued_user_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", data.grantId)
      .eq("user_id", context.userId)
      .is("revoked_at", null)
      .select("id")
      .maybeSingle();
    if (error || !row) throw new Error("التفويض غير موجود أو سبق إلغاؤه");
    return { ok: true };
  });

const deliveryWorkspaceInput = z.object({ workspaceId: z.string().uuid() });

export const getDafterDeliveryWorkspaceSetup = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(deliveryWorkspaceInput)
  .handler(async ({ context, data }) => {
    const { data: isMember, error: memberError } = await context.supabase.rpc(
      "is_workspace_member",
      {
        _ws: data.workspaceId,
        _user: context.userId,
      },
    );
    if (memberError || !isMember) throw new Error("لا تملك صلاحية الوصول إلى مساحة العمل");

    const db = await oauthDb();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = db as any;
    const [connection, installation, governorates, zones, shippingRegions, outbox, inbound] =
      await Promise.all([
        db
          .from("oauth_connections")
          .select("scopes,status,remote_account_label")
          .eq("user_id", context.userId)
          .eq("provider", "dafter")
          .maybeSingle(),
        admin
          .from("dafter_workspace_installations")
          .select(
            "id,status,created_at,initial_sync_offset,initial_sync_complete,initial_sync_updated_at",
          )
          .eq("workspace_id", data.workspaceId)
          .maybeSingle(),
        admin
          .from("dafter_governorates")
          .select("id,dafter_governorate_id,name,is_active,version,source_updated_at")
          .eq("workspace_id", data.workspaceId)
          .order("name")
          .limit(500),
        admin
          .from("dafter_delivery_zones")
          .select(
            "id,dafter_delivery_zone_id,dafter_governorate_id,governorate_id,name,is_active,version,source_updated_at",
          )
          .eq("workspace_id", data.workspaceId)
          .order("name")
          .limit(2000),
        admin
          .from("shipping_regions")
          .select("id,name,dafter_delivery_zone_id")
          .eq("workspace_id", data.workspaceId)
          .order("name")
          .limit(1000),
        admin
          .from("dafter_outbox_events")
          .select("status,sent_at")
          .eq("workspace_id", data.workspaceId)
          .limit(5000),
        admin
          .from("dafter_inbound_events")
          .select("created_at")
          .eq("workspace_id", data.workspaceId)
          .order("created_at", { ascending: false })
          .limit(1),
      ]);
    if (
      connection.error ||
      installation.error ||
      governorates.error ||
      zones.error ||
      shippingRegions.error ||
      outbox.error ||
      inbound.error
    ) {
      throw new Error("تعذر تحميل إعداد مزامنة المناطق");
    }
    const scopes = (connection.data?.scopes ?? []) as string[];
    const outboxRows = (outbox.data ?? []) as Array<{ status: string; sent_at: string | null }>;
    const outboxSummary = {
      pending: outboxRows.filter((row) => row.status === "pending").length,
      failed: outboxRows.filter((row) => row.status === "failed").length,
      dead_letter: outboxRows.filter((row) => row.status === "dead_letter").length,
      sent: outboxRows.filter((row) => row.status === "sent").length,
      lastSentAt:
        outboxRows
          .map((row) => row.sent_at)
          .filter(Boolean)
          .sort()
          .at(-1) ?? null,
      lastInboundAt: (inbound.data?.[0] as { created_at?: string } | undefined)?.created_at ?? null,
    };
    return {
      connected: connection.data?.status === "connected",
      connectionMismatch:
        installation.data?.status === "active" && connection.data?.status !== "connected",
      outboxSummary,
      hasDeliveryScope: scopes.includes("delivery_catalog:read"),
      hasOrdersScope: hasDafterOrderWriteScope(scopes),
      accountLabel: connection.data?.remote_account_label ?? null,
      installation: installation.data,
      governorates: governorates.data ?? [],
      zones: zones.data ?? [],
      shippingRegions: shippingRegions.data ?? [],
    };
  });

export const createDafterDeliveryWorkspaceInstallation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(deliveryWorkspaceInput)
  .handler(async ({ context, data }) => {
    const { data: canManage, error: roleError } = await context.supabase.rpc("has_workspace_role", {
      _ws: data.workspaceId,
      _user: context.userId,
      _roles: ["owner", "admin"],
    });
    if (roleError || !canManage) throw new Error("يتطلب ربط Dafter دور المالك أو المدير");

    const db = await oauthDb();
    const { data: connection, error: connectionError } = await db
      .from("oauth_connections")
      .select("scopes,status")
      .eq("user_id", context.userId)
      .eq("provider", "dafter")
      .maybeSingle();
    if (connectionError || connection?.status !== "connected") {
      throw new Error("اربط حساب Dafter أولاً");
    }
    if (
      !(connection.scopes as string[] | null)?.includes("delivery_catalog:read") ||
      !hasDafterOrderWriteScope(connection.scopes)
    ) {
      throw new Error("أعد تفويض Dafter بصلاحيتي delivery_catalog:read وorders:write أولاً");
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = db as any;
    const { data: existing, error: readError } = await admin
      .from("dafter_workspace_installations")
      .select("id,status,created_at")
      .eq("workspace_id", data.workspaceId)
      .maybeSingle();
    if (readError) throw new Error("تعذر فحص ربط مساحة العمل");
    if (existing) return existing;
    const { data: created, error } = await admin
      .from("dafter_workspace_installations")
      .insert({ workspace_id: data.workspaceId, user_id: context.userId, status: "pending" })
      .select("id,status,created_at")
      .single();
    if (error || !created) throw new Error("تعذر إنشاء معرّف تثبيت Dafter للمساحة");
    return created;
  });

export const activateDafterDeliveryWorkspaceInstallation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(deliveryWorkspaceInput.extend({ confirmDafterMapping: z.literal(true) }))
  .handler(async ({ context, data }) => {
    const { data: canManage, error: roleError } = await context.supabase.rpc("has_workspace_role", {
      _ws: data.workspaceId,
      _user: context.userId,
      _roles: ["owner", "admin"],
    });
    if (roleError || !canManage) throw new Error("يتطلب تفعيل الربط دور المالك أو المدير");

    // Activation authorizes the one mapped installation; the catalog endpoint is open by default
    // and accepts only signed events of an active installation.
    const db = await oauthDb();
    const { data: connection, error: connectionError } = await db
      .from("oauth_connections")
      .select("status,scopes")
      .eq("user_id", context.userId)
      .eq("provider", "dafter")
      .maybeSingle();
    if (
      connectionError ||
      !connection ||
      connection.status !== "connected" ||
      !hasDafterOrderWriteScope(connection.scopes)
    ) {
      throw new Error("أعد تفويض Dafter بصلاحية orders:write قبل تفعيل إرسال الطلبات");
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = db as any;
    const { data: row, error } = await admin
      .from("dafter_workspace_installations")
      .update({ status: "active", updated_at: new Date().toISOString() })
      .eq("workspace_id", data.workspaceId)
      .eq("user_id", context.userId)
      .eq("status", "pending")
      .select("id,status")
      .maybeSingle();
    if (error || !row) throw new Error("التثبيت غير موجود أو غير مملوك لهذا المستخدم");
    return row;
  });

export const syncDafterDeliveryCatalog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(deliveryWorkspaceInput)
  .handler(async ({ context, data }) => {
    const { data: canManage, error: roleError } = await context.supabase.rpc("has_workspace_role", {
      _ws: data.workspaceId,
      _user: context.userId,
      _roles: ["owner", "admin"],
    });
    if (roleError || !canManage)
      throw new Error("تشغيل مزامنة Dafter متاح لمالك المساحة أو مديرها فقط");
    const { syncDafterDeliveryCatalogForWorkspace } =
      await import("@/lib/dafter-delivery-catalog-sync.server");
    return syncDafterDeliveryCatalogForWorkspace(data.workspaceId, context.userId);
  });

export const mapDafterDeliveryZone = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    deliveryWorkspaceInput.extend({
      shippingRegionId: z.string().uuid(),
      deliveryZoneId: z.string().uuid().nullable(),
    }),
  )
  .handler(async ({ context, data }) => {
    const { data: canManage, error: roleError } = await context.supabase.rpc("has_workspace_role", {
      _ws: data.workspaceId,
      _user: context.userId,
      _roles: ["owner", "admin"],
    });
    if (roleError || !canManage)
      throw new Error("ربط مناطق الشحن متاح لمالك المساحة أو مديرها فقط");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const admin = (await oauthDb()) as any;
    const { data: region, error: regionError } = await admin
      .from("shipping_regions")
      .select("id")
      .eq("id", data.shippingRegionId)
      .eq("workspace_id", data.workspaceId)
      .maybeSingle();
    if (regionError || !region) throw new Error("منطقة الشحن المحلية غير موجودة في مساحة العمل");
    if (data.deliveryZoneId) {
      const { data: zone, error: zoneError } = await admin
        .from("dafter_delivery_zones")
        .select("id,is_active,governorate_id")
        .eq("id", data.deliveryZoneId)
        .eq("workspace_id", data.workspaceId)
        .maybeSingle();
      if (zoneError || !zone) throw new Error("منطقة Dafter غير موجودة في مساحة العمل");
      const { data: governorate, error: governorateError } = await admin
        .from("dafter_governorates")
        .select("is_active")
        .eq("id", zone.governorate_id)
        .eq("workspace_id", data.workspaceId)
        .maybeSingle();
      if (governorateError || !governorate || !zone.is_active || !governorate.is_active) {
        throw new Error("لا يمكن ربط منطقة Dafter غير نشطة أو بمحافظة غير نشطة");
      }
    }
    const { error } = await admin
      .from("shipping_regions")
      .update({
        dafter_delivery_zone_id: data.deliveryZoneId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.shippingRegionId)
      .eq("workspace_id", data.workspaceId);
    if (error) throw new Error("تعذر حفظ ربط منطقة الشحن");
    return { ok: true };
  });
