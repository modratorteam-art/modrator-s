// Facebook page connection (OAuth → page picker → verified connect), disconnect, and platform Meta settings.
// Tokens are only ever handled server-side and stored encrypted; nothing secret is returned to the browser.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const scopeIn = z.object({ workspaceId: z.string().uuid(), system: z.enum(["services", "ecommerce"]) });
const stateIn = z.object({ state: z.string().regex(/^[a-f0-9]{48}$/) });

async function requireAdmin(db: any, ws: string, userId: string) {
  const r = await db.rpc("has_workspace_role", { _ws: ws, _user: userId, _roles: ["owner", "admin"] });
  if (r.error || !r.data) throw new Error("هذا الإجراء متاح لمالك المساحة أو المدير فقط");
}
async function requirePlatformAdmin(db: any) {
  const r = await db.rpc("is_platform_admin");
  if (r.error || !r.data) throw new Error("هذه الصفحة لمدير المنصة فقط");
}

/** Load an OAuth state that belongs to the caller, is unexpired, unconsumed and has a user token. */
async function loadState(admin: any, state: string, userId: string) {
  const st = (await admin.from("meta_oauth_states").select("*").eq("state", state).maybeSingle()).data;
  if (!st || st.user_id !== userId) throw new Error("جلسة الربط غير موجودة");
  if (st.consumed_at) throw new Error("تم استخدام جلسة الربط هذه بالفعل");
  if (new Date(st.expires_at).getTime() < Date.now()) throw new Error("انتهت مدة جلسة الربط — ابدأ من جديد");
  if (st.error) throw new Error(st.error);
  if (!st.user_token_ciphertext || !st.user_token_iv) throw new Error("لم تكتمل الموافقة على Facebook بعد");
  return st;
}

/** Start: create a CSRF state bound to the user/workspace and return the Facebook consent URL. */
export const startMessengerConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig } = await import("./meta.server");
    const { buildOAuthDialogUrl, newOAuthState, redirectUriFor } = await import("@/core/channels/meta");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { normalizeBaseUrl } = await import("@/core/channels/meta");
    const cfg = await metaConfig(supabaseAdmin);
    // Always use the domain the user is on right now (Lovable, Vercel, Hostinger, custom…); stored URL is only a fallback.
    const req = getRequest();
    const h = req.headers;
    const host = h.get("x-forwarded-host") ?? h.get("host");
    const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(req.url).protocol.replace(":", "");
    const liveBase = normalizeBaseUrl(h.get("origin")) ?? (host ? normalizeBaseUrl(`${proto}://${host.split(",")[0]!.trim()}`) : null);
    const baseUrl = liveBase ?? cfg.baseUrl;
    if (!cfg.appId || !cfg.appSecret || !cfg.verifyTokenSet || !cfg.encReady || !baseUrl) throw new Error("إعدادات تطبيق Meta غير مكتملة على المنصة — تواصل مع مدير المنصة");
    const state = newOAuthState();
    const redirectUri = redirectUriFor(baseUrl);
    const ins = await supabaseAdmin.from("meta_oauth_states").insert({ state, user_id: context.userId, workspace_id: data.workspaceId, system: data.system, redirect_uri: redirectUri });
    if (ins.error) throw new Error(ins.error.message);
    const { metaAudit } = await import("./meta.server");
    await metaAudit(supabaseAdmin, context.userId, "meta.oauth_started", { host: baseUrl, statePrefix: state.slice(0, 6) });
    return { url: buildOAuthDialogUrl({ appId: cfg.appId, redirectUri, state, version: cfg.version }) };
  });

/** Pages the user manages, with what is missing for each (no tokens returned). */
export const listMessengerPages = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(stateIn)
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const st = await loadState(supabaseAdmin, data.state, context.userId);
    await requireAdmin(context.supabase, st.workspace_id, context.userId);
    const { open, metaConfig, graph, graphGet, graphErr } = await import("./meta.server");
    const { missingScopes, missingPageTasks } = await import("@/core/channels/meta");
    const cfg = await metaConfig(supabaseAdmin);
    const userToken = await open({ ciphertext: st.user_token_ciphertext, iv: st.user_token_iv });
    // Follow Graph pagination so accounts beyond the first 100 still appear.
    const allPages: any[] = [];
    let next: string | null = `${graph(cfg.version)}/me/accounts?fields=id,name,tasks&limit=100`;
    while (next) {
      const r: { ok: boolean; status: number; json: any } = await graphGet(next, userToken);
      if (!r.ok) throw new Error(graphErr(r.json, r.status));
      allPages.push(...(r.json?.data ?? []));
      next = r.json?.paging?.next ?? null;
    }
    const missing = missingScopes((st.granted_scopes ?? []).map((p: string) => ({ permission: p, status: "granted" })));
    const ids = allPages.map((p: any) => String(p.id));
    const taken = ids.length ? (await supabaseAdmin.from("channel_connections").select("external_id, workspace_id, system").eq("channel", "messenger").in("external_id", ids)).data ?? [] : [];
    return {
      workspaceId: st.workspace_id as string, system: st.system as "services" | "ecommerce", missingScopes: missing,
      pages: allPages.map((p: any): { id: string; name: string; missingTasks: string[]; takenElsewhere: boolean } => {
        const t = taken.find((x) => x.external_id === String(p.id));
        return { id: String(p.id), name: String(p.name ?? p.id), missingTasks: missingPageTasks(p.tasks), takenElsewhere: !!t && (t.workspace_id !== st.workspace_id || t.system !== st.system) };
      }),
    };
  });

/** Connect the chosen page: re-verify permissions + page task, subscribe webhooks, store the page token encrypted. */
export const connectMessengerPage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(stateIn.extend({ pageId: z.string().regex(/^\d{5,25}$/) }))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const st = await loadState(supabaseAdmin, data.state, context.userId);
    await requireAdmin(context.supabase, st.workspace_id, context.userId);
    const { open, seal, metaConfig, graph, graphGet, graphSend, graphErr } = await import("./meta.server");
    const { missingScopes, missingPageTasks, grantedScopes } = await import("@/core/channels/meta");
    const { audit } = await import("./channels.server");
    const cfg = await metaConfig(supabaseAdmin);
    const userToken = await open({ ciphertext: st.user_token_ciphertext, iv: st.user_token_iv });
    const G = graph(cfg.version);

    const perms = await graphGet(`${G}/me/permissions`, userToken);
    if (!perms.ok) throw new Error(graphErr(perms.json, perms.status));
    const miss = missingScopes(perms.json?.data);
    if (miss.length) throw new Error(`صلاحيات ناقصة من Facebook: ${miss.join("، ")} — أعد الربط ووافق على كل الصلاحيات`);

    // Follow Graph pagination so a page beyond the first 100 can still be connected.
    let page: any = null;
    let nextAcc: string | null = `${G}/me/accounts?fields=id,name,tasks,access_token&limit=100`;
    while (nextAcc && !page) {
      const acc: { ok: boolean; status: number; json: any } = await graphGet(nextAcc, userToken);
      if (!acc.ok) throw new Error(graphErr(acc.json, acc.status));
      page = (acc.json?.data ?? []).find((p: any) => String(p.id) === data.pageId) ?? null;
      nextAcc = acc.json?.paging?.next ?? null;
    }
    if (!page?.access_token) throw new Error("هذه الصفحة غير متاحة لحسابك على Facebook");
    const mt = missingPageTasks(page.tasks);
    if (mt.length) throw new Error("حسابك لا يملك صلاحية إرسال الرسائل باسم هذه الصفحة");

    const me = await graphGet(`${G}/me?fields=id,name`, page.access_token);
    if (!me.ok || String(me.json?.id) !== data.pageId) throw new Error("تعذر التحقق من رمز الصفحة مع Meta");

    const taken = (await supabaseAdmin.from("channel_connections").select("workspace_id, system").eq("channel", "messenger").eq("external_id", data.pageId).maybeSingle()).data;
    if (taken && (taken.workspace_id !== st.workspace_id || taken.system !== st.system)) throw new Error("هذه الصفحة مربوطة بحساب آخر على المنصة");

    // Consume the state first so a double-click cannot connect twice.
    const cons = await supabaseAdmin.from("meta_oauth_states").update({ consumed_at: new Date().toISOString() }).eq("state", data.state).is("consumed_at", null).select("state");
    if (!cons.data?.length) throw new Error("تم استخدام جلسة الربط هذه بالفعل");

    // Keep fields our app already has on this page, add messages/postbacks/standby. Read failure → required fields only.
    const { mergeSubscribedFields } = await import("@/core/channels/meta");
    const cur = await graphGet(`${G}/${data.pageId}/subscribed_apps`, page.access_token).catch(() => null);
    const ours = cur?.ok ? (cur.json?.data ?? []).find((a: any) => cfg.appId && String(a?.id) === cfg.appId) : null;
    const fields = mergeSubscribedFields(ours?.subscribed_fields);
    const sub = await graphSend("POST", `${G}/${data.pageId}/subscribed_apps?subscribed_fields=${fields.join(",")}`, page.access_token);
    const subscribed = sub.ok && sub.json?.success === true;
    // Comments (feed) need the engagement permissions; added in a separate call so a refusal never breaks messaging.
    const { withFeedField } = await import("@/core/channels/meta");
    const feedFields = subscribed ? withFeedField(fields, grantedScopes(perms.json?.data)) : null;
    const feedSub = feedFields && !fields.includes("feed")
      ? await graphSend("POST", `${G}/${data.pageId}/subscribed_apps?subscribed_fields=${feedFields.join(",")}`, page.access_token).catch(() => null)
      : null;
    const commentsOn = !!feedFields && (fields.includes("feed") || (!!feedSub?.ok && feedSub.json?.success === true));
    const now = new Date().toISOString();
    const up = await supabaseAdmin.from("channel_connections").upsert({
      workspace_id: st.workspace_id, system: st.system, channel: "messenger", external_id: data.pageId, display_name: String(page.name ?? me.json?.name ?? ""),
      status: subscribed ? "needs_setup" : "disconnected", last_error: subscribed ? null : `تعذر اشتراك الصفحة في الرسائل: ${graphErr(sub.json, sub.status)}`,
      granted_scopes: grantedScopes(perms.json?.data), webhook_subscribed: subscribed, token_expires_at: null,
      connected_by: context.userId, connected_at: now, last_checked_at: now,
    }, { onConflict: "workspace_id,system,channel" }).select("id").single();
    if (up.error) throw new Error(up.error.message);
    const box = await seal(String(page.access_token));
    const cr = await supabaseAdmin.from("channel_credentials").upsert({ connection_id: up.data.id, workspace_id: st.workspace_id, channel: "messenger", ciphertext: box.ciphertext, iv: box.iv }, { onConflict: "connection_id" });
    if (cr.error) throw new Error(cr.error.message);
    // The user token is no longer needed.
    await supabaseAdmin.from("meta_oauth_states").update({ user_token_ciphertext: null, user_token_iv: null }).eq("state", data.state);
    await audit(supabaseAdmin, { workspace_id: st.workspace_id, system: st.system, actor_id: context.userId, action: "channel.messenger.connected", target: data.pageId, details: { name: page.name, subscribed, comments: commentsOn } });
    if (!subscribed) throw new Error("تم حفظ الصفحة لكن تعذر اشتراكها في الرسائل — أعد المحاولة");
    return { ok: true, name: String(page.name ?? ""), comments: commentsOn };
  });

/** Disconnect: unsubscribe the app from the page (best effort), delete the stored token, clear routing. */
export const disconnectMessenger = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pageTokenForScope, metaConfig, graph, graphSend } = await import("./meta.server");
    const { audit } = await import("./channels.server");
    const { conn, token } = await pageTokenForScope(supabaseAdmin, data.workspaceId, data.system);
    if (!conn) return { ok: true };
    if (token) await graphSend("DELETE", `${graph((await metaConfig(supabaseAdmin)).version)}/${conn.external_id}/subscribed_apps`, token).catch(() => undefined);
    await supabaseAdmin.from("channel_credentials").delete().eq("connection_id", conn.id);
    const r = await supabaseAdmin.from("channel_connections").update({ external_id: null, status: "disconnected", last_error: null, webhook_subscribed: false, granted_scopes: null, display_name: null }).eq("id", conn.id);
    if (r.error) throw new Error(r.error.message);
    await audit(supabaseAdmin, { workspace_id: data.workspaceId, system: data.system, actor_id: context.userId, action: "channel.messenger.disconnected", target: conn.external_id });
    return { ok: true };
  });

/** Platform admin: Meta app settings + safe status of secrets (values never returned). */
export const getMetaSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { secretStatuses, encReady } = await import("./meta.server");
    const { row: r, secrets } = await secretStatuses(supabaseAdmin);
    const row: any = r;
    const { OAUTH_CALLBACK_PATH } = await import("@/core/channels/meta");
    return {
      appId: (row?.app_id as string) ?? "", graphVersion: (row?.graph_version as string) ?? "v21.0", publicBaseUrl: (row?.public_base_url as string) ?? "", updatedAt: (row?.updated_at as string) ?? null,
      waPhoneNumberId: (row?.wa_phone_number_id as string) ?? "", waWabaId: (row?.wa_waba_id as string) ?? "", waConfigId: (row?.wa_config_id as string) ?? "",
      callbackPath: OAUTH_CALLBACK_PATH, webhookPath: "/api/public/messenger/webhook", waWebhookPath: "/api/public/whatsapp/webhook",
      deauthorizePath: "/api/public/meta/deauthorize", dataDeletionPath: "/api/public/meta/data-deletion",
      encReady: encReady(), secrets,
      waWebhookTest: { at: (row?.wa_webhook_test_at as string) ?? null, ok: (row?.wa_webhook_test_ok as boolean | null) ?? null, error: (row?.wa_webhook_test_error as string) ?? null },
      waStatus: await (async () => {
        const { waIntegrationStatus } = await import("@/core/channels/meta-privacy");
        const since = new Date(Date.now() - 7 * 864e5).toISOString();
        const real = await supabaseAdmin.from("channel_webhook_events").select("id", { count: "exact", head: true }).eq("channel", "whatsapp").like("delivery_id", "meta:%").neq("event", "whatsapp.modrator_selftest").gte("received_at", since);
        const conns = await supabaseAdmin.from("channel_connections").select("id", { count: "exact", head: true }).eq("channel", "whatsapp").not("external_id", "is", null).neq("status", "disconnected");
        return waIntegrationStatus({
          appId: !!row?.app_id, appSecret: secrets.appSecret.set, verifyToken: secrets.waVerify.set, configId: !!row?.wa_config_id,
          baseUrl: !!row?.public_base_url, encReady: encReady(), selfTestOk: (row?.wa_webhook_test_ok as boolean | null) ?? null,
          recentRealEvent: (real.count ?? 0) > 0, activeConnections: conns.count ?? 0,
        });
      })(),
      audit: (((await (supabaseAdmin as any).from("meta_admin_audit").select("id, action, created_at").not("action", "like", "meta.oauth_%").order("created_at", { ascending: false }).limit(15)).data) ?? []) as { id: string; action: string; created_at: string }[],
      oauthAttempts: (((await (supabaseAdmin as any).from("meta_admin_audit").select("id, action, details, created_at").like("action", "meta.oauth_%").order("created_at", { ascending: false }).limit(12)).data) ?? []) as { id: string; action: string; details: Record<string, any>; created_at: string }[],
    };
  });

/**
 * Capture the site the admin is using as the platform address, then re-point Meta's webhooks to it
 * through the Graph API (app token), so moving hosts needs no visit to Meta/Vercel/Supabase dashboards.
 */
export const syncMetaBaseUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ origin: z.string().trim().max(300), force: z.boolean().optional() }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { normalizeBaseUrl, isCapturableBase } = await import("@/core/channels/meta");
    const base = normalizeBaseUrl(data.origin);
    if (!base || !isCapturableBase(base)) return { changed: false, base: null, notes: ["هذا العنوان لا يصلح لاستقبال Facebook (معاينة أو تطوير محلي)"] };
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig, metaSecret, metaAudit, graph, graphGet, graphSend, graphErr } = await import("./meta.server");
    const cfg = await metaConfig(supabaseAdmin);
    const changed = cfg.baseUrl !== base;
    if (!changed && !data.force) return { changed: false, base, notes: [] as string[] };
    if (changed) {
      const r = await supabaseAdmin.from("meta_settings").update({ public_base_url: base, updated_by: context.userId }).eq("id", 1).select("id");
      if (r.error) throw new Error(r.error.message);
      if (!r.data?.length) throw new Error("تعذر حفظ رابط المنصة");
    }
    const notes: string[] = [];
    if (cfg.appId && cfg.appSecret) {
      const G = graph(cfg.version), appToken = `${cfg.appId}|${cfg.appSecret}`;
      const current = await graphGet(`${G}/${cfg.appId}/subscriptions`, appToken);
      const subs = ((current.json?.data ?? []) as { object: string; fields?: { name: string }[] }[]);
      const fieldsOf = (obj: string, fallback: string[]) => {
        const f = subs.find((s) => s.object === obj)?.fields?.map((x) => x.name) ?? [];
        return (f.length ? f : fallback).join(",");
      };
      const targets: { object: string; path: string; verify: string | null; fields: string; label: string }[] = [];
      if (cfg.verifyToken) targets.push({ object: "page", path: "/api/public/messenger/webhook", verify: cfg.verifyToken, fields: fieldsOf("page", ["messages", "messaging_postbacks"]), label: "Messenger" });
      const waVerify = await metaSecret(supabaseAdmin, "waVerify");
      if (waVerify && (cfg.waConfigId || subs.some((s) => s.object === "whatsapp_business_account")))
        targets.push({ object: "whatsapp_business_account", path: "/api/public/whatsapp/webhook", verify: waVerify, fields: fieldsOf("whatsapp_business_account", ["messages"]), label: "WhatsApp" });
      for (const t of targets) {
        try {
          const r = await graphSend("POST", `${G}/${cfg.appId}/subscriptions`, appToken, { object: t.object, callback_url: `${base}${t.path}`, verify_token: t.verify, fields: t.fields, include_values: true });
          notes.push(r.ok && r.json?.success ? `تم تحديث رابط ${t.label} في Meta تلقائيًا` : `تعذر تحديث رابط ${t.label} في Meta: ${graphErr(r.json, r.status)}`);
        } catch (e) { notes.push(`تعذر الوصول إلى Meta لتحديث ${t.label}: ${e instanceof Error ? e.message : e}`); }
      }
      // Deauthorize callback is an app field Meta lets the app token update; data-deletion URL is not, so we only report it.
      try {
        const d = await graphSend("POST", `${G}/${cfg.appId}`, appToken, { deauth_callback_url: `${base}/api/public/meta/deauthorize` });
        notes.push(d.ok && d.json?.success !== false ? "تم تحديث رابط إلغاء التفويض في Meta تلقائيًا" : `تعذر تحديث رابط إلغاء التفويض في Meta: ${graphErr(d.json, d.status)}`);
      } catch (e) { notes.push(`تعذر الوصول إلى Meta لتحديث رابط إلغاء التفويض: ${e instanceof Error ? e.message : e}`); }
      if (changed) notes.push(`رابط طلب حذف البيانات لا يمكن تحديثه من التطبيق: ${base}/api/public/meta/data-deletion`);
    } else notes.push("أدخل App ID وApp Secret ليتم تحديث روابط Meta تلقائيًا");
    await metaAudit(supabaseAdmin, context.userId, "meta.base_url_captured", { from: cfg.baseUrl, to: base, notes });
    return { changed, base, notes };
  });

const secretIn = z.string().trim().max(1000).optional();
const NO_SPACE = /^\S{8,}$/;

/** Save Messenger section: public fields + optional new secrets (empty = keep current). */
export const saveMessengerSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    appId: z.string().trim().regex(/^\d{5,25}$/, "App ID رقمي فقط"),
    graphVersion: z.string().trim().regex(/^v\d{1,2}\.\d$/, "مثال: v21.0"),
    publicBaseUrl: z.string().trim().url("رابط غير صالح"),
    appSecret: secretIn, verifyToken: secretIn,
  }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { normalizeBaseUrl } = await import("@/core/channels/meta");
    const base = normalizeBaseUrl(data.publicBaseUrl);
    if (!base) throw new Error("يجب أن يبدأ الرابط بـ https://");
    if (data.appSecret && /\s/.test(data.appSecret)) throw new Error("App Secret لا يجب أن يحتوي على مسافات");
    if (data.verifyToken && !NO_SPACE.test(data.verifyToken)) throw new Error("Verify Token: 8 أحرف على الأقل بدون مسافات");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { saveMetaSecret } = await import("./meta.server");
    const r = await supabaseAdmin.from("meta_settings").update({ app_id: data.appId, graph_version: data.graphVersion, public_base_url: base, updated_by: context.userId }).eq("id", 1).select("id");
    if (r.error) throw new Error(r.error.message);
    if (!r.data?.length) throw new Error("تعذر الحفظ");
    if (data.appSecret) await saveMetaSecret(supabaseAdmin, "appSecret", data.appSecret);
    if (data.verifyToken) await saveMetaSecret(supabaseAdmin, "verifyToken", data.verifyToken);
    const { metaAudit } = await import("./meta.server");
    await metaAudit(supabaseAdmin, context.userId, "meta.messenger_saved", { appId: data.appId, graphVersion: data.graphVersion, baseUrl: base, appSecretChanged: !!data.appSecret, verifyTokenChanged: !!data.verifyToken });
    return { ok: true };
  });

/** Save WhatsApp section. */
export const saveWhatsAppSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({
    configId: z.string().trim().regex(/^(\d{5,25})?$/, "Configuration ID رقمي فقط"),
    phoneNumberId: z.string().trim().regex(/^(\d{5,25})?$/, "Phone Number ID رقمي فقط"),
    wabaId: z.string().trim().regex(/^(\d{5,25})?$/, "WABA ID رقمي فقط"),
    accessToken: secretIn, verifyToken: secretIn,
  }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    if (data.accessToken && !/^\S{20,}$/.test(data.accessToken)) throw new Error("Access Token غير صالح");
    if (data.verifyToken && !NO_SPACE.test(data.verifyToken)) throw new Error("Verify Token: 8 أحرف على الأقل بدون مسافات");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { saveMetaSecret } = await import("./meta.server");
    const r = await supabaseAdmin.from("meta_settings").update({ wa_config_id: data.configId || null, wa_phone_number_id: data.phoneNumberId || null, wa_waba_id: data.wabaId || null, updated_by: context.userId } as any).eq("id", 1).select("id");
    if (r.error) throw new Error(r.error.message);
    if (data.accessToken) await saveMetaSecret(supabaseAdmin, "waToken", data.accessToken);
    if (data.verifyToken) await saveMetaSecret(supabaseAdmin, "waVerify", data.verifyToken);
    const { audit } = await import("./channels.server");
    const ws = (await supabaseAdmin.from("workspace_members").select("workspace_id").eq("user_id", context.userId).limit(1)).data?.[0]?.workspace_id;
    if (ws) await audit(supabaseAdmin, { workspace_id: ws, actor_id: context.userId, action: "admin.meta.whatsapp_saved", details: { configId: !!data.configId, token: !!data.accessToken, verify: !!data.verifyToken } });
    const { metaAudit } = await import("./meta.server");
    await metaAudit(supabaseAdmin, context.userId, "meta.whatsapp_saved", { configId: data.configId || null, legacyPhoneNumberId: data.phoneNumberId || null, legacyWabaId: data.wabaId || null, accessTokenChanged: !!data.accessToken, verifyTokenChanged: !!data.verifyToken });
    return { ok: true };
  });

/** Delete one stored secret (env fallback, if any, applies again). */
export const deleteMetaSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ slot: z.enum(["appSecret", "verifyToken", "waToken", "waVerify"]) }))
  .handler(async ({ data, context }) => {
    await requirePlatformAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { saveMetaSecret } = await import("./meta.server");
    await saveMetaSecret(supabaseAdmin, data.slot, null);
    const { metaAudit } = await import("./meta.server");
    await metaAudit(supabaseAdmin, context.userId, "meta.secret_deleted", { slot: data.slot });
    return { ok: true };
  });

/** Verify App ID + App Secret against Meta (app access token → /app). */
export const testMessengerConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig, graph, graphGet, graphErr } = await import("./meta.server");
    const cfg = await metaConfig(supabaseAdmin);
    const missing = [!cfg.appId && "App ID", !cfg.appSecret && "App Secret", !cfg.verifyTokenSet && "Verify Token", !cfg.baseUrl && "رابط المنصة", !cfg.encReady && "مفتاح التشفير"].filter(Boolean);
    if (!cfg.appId || !cfg.appSecret) return { ok: false, message: `ناقص: ${missing.join("، ")}` };
    try {
      const r = await graphGet(`${graph(cfg.version)}/app?fields=id,name`, `${cfg.appId}|${cfg.appSecret}`);
      if (!r.ok) return { ok: false, message: graphErr(r.json, r.status) };
      if (String(r.json?.id) !== cfg.appId) return { ok: false, message: "المفتاح لا يخص هذا التطبيق" };
      return { ok: missing.length === 0, message: missing.length ? `المفاتيح صحيحة (${r.json?.name}) — ناقص: ${missing.join("، ")}` : `متصل بنجاح: ${r.json?.name}` };
    } catch (e) { return { ok: false, message: `تعذر الوصول إلى Meta: ${e instanceof Error ? e.message : e}` }; }
  });

/** Verify WhatsApp token + phone number + WABA against Meta. */
export const testWhatsAppConnection = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig, metaSecret, graph, graphGet, graphErr } = await import("./meta.server");
    const cfg = await metaConfig(supabaseAdmin);
    const row: any = (await supabaseAdmin.from("meta_settings").select("*").eq("id", 1).maybeSingle()).data;
    const token = await metaSecret(supabaseAdmin, "waToken", row);
    const pid = row?.wa_phone_number_id, waba = row?.wa_waba_id;
    if (!token || !pid || !waba) return { ok: false, message: `ناقص: ${[!pid && "Phone Number ID", !waba && "WABA ID", !token && "Access Token"].filter(Boolean).join("، ")}` };
    try {
      const p = await graphGet(`${graph(cfg.version)}/${pid}?fields=display_phone_number,verified_name,quality_rating`, token);
      if (!p.ok) return { ok: false, message: graphErr(p.json, p.status) };
      const w = await graphGet(`${graph(cfg.version)}/${waba}/phone_numbers?fields=id`, token);
      if (!w.ok) return { ok: false, message: graphErr(w.json, w.status) };
      if (!(w.json?.data ?? []).some((x: any) => String(x.id) === String(pid))) return { ok: false, message: "رقم الهاتف لا يتبع حساب WABA هذا" };
      return { ok: true, message: `متصل بنجاح: ${p.json?.display_phone_number ?? ""} ${p.json?.verified_name ?? ""}`.trim() };
    } catch (e) { return { ok: false, message: `تعذر الوصول إلى Meta: ${e instanceof Error ? e.message : e}` }; }
  });

// ---------------- WhatsApp Embedded Signup (per-business numbers, Coexistence aware) ----------------

/** Public, non-secret values the browser needs to open Meta's signup popup. */
export const getWhatsAppSignupConfig = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig } = await import("./meta.server");
    const c = await metaConfig(supabaseAdmin);
    return { appId: c.appId, configId: c.waConfigId, version: c.version, ready: c.ready && !!c.waConfigId };
  });

const digits = z.string().trim().regex(/^\d{5,25}$/);

/** Finish signup: exchange the code server-side, verify ownership with Meta, subscribe webhooks, store the token encrypted. */
export const completeWhatsAppSignup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn.extend({ code: z.string().min(10).max(2000), phoneNumberId: digits, wabaId: digits, coexistence: z.boolean() }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig, graph, graphGet, graphSend, graphErr, seal } = await import("./meta.server");
    const { audit } = await import("./channels.server");
    const cfg = await metaConfig(supabaseAdmin);
    if (!cfg.appId || !cfg.appSecret || !cfg.waConfigId) throw new Error("إعدادات واتساب على المنصة غير مكتملة — تواصل مع مدير المنصة");
    const G = graph(cfg.version);

    const tok = await graphGet(`${G}/oauth/access_token?client_id=${cfg.appId}&client_secret=${encodeURIComponent(cfg.appSecret)}&code=${encodeURIComponent(data.code)}`);
    if (!tok.ok || !tok.json?.access_token) throw new Error(`تعذر إتمام التفويض مع Meta: ${graphErr(tok.json, tok.status)}`);
    const token = String(tok.json.access_token);

    // The token must actually grant access to this WABA (prevents spoofed IDs from the browser).
    const dbg = await graphGet(`${G}/debug_token?input_token=${encodeURIComponent(token)}`, `${cfg.appId}|${cfg.appSecret}`);
    const d = dbg.json?.data;
    if (!dbg.ok || !d?.is_valid || String(d.app_id) !== cfg.appId) throw new Error("رمز التفويض غير صالح لهذا التطبيق");
    const wabas = new Set<string>((d.granular_scopes ?? []).filter((g: any) => String(g.scope).startsWith("whatsapp_business")).flatMap((g: any) => (g.target_ids ?? []).map(String)));
    if (wabas.size && !wabas.has(data.wabaId)) throw new Error("حساب واتساب للأعمال المختار لا يطابق التفويض");

    const nums = await graphGet(`${G}/${data.wabaId}/phone_numbers?fields=id,display_phone_number,verified_name,platform_type`, token);
    if (!nums.ok) throw new Error(graphErr(nums.json, nums.status));
    const num = (nums.json?.data ?? []).find((x: any) => String(x.id) === data.phoneNumberId);
    if (!num) throw new Error("رقم الهاتف لا يتبع حساب واتساب للأعمال هذا");

    const taken = (await supabaseAdmin.from("channel_connections").select("workspace_id, system").eq("channel", "whatsapp").eq("external_id", data.phoneNumberId).maybeSingle()).data;
    if (taken && (taken.workspace_id !== data.workspaceId || taken.system !== data.system)) throw new Error("هذا الرقم مربوط بحساب آخر على المنصة");

    const sub = await graphSend("POST", `${G}/${data.wabaId}/subscribed_apps`, token);
    const subscribed = sub.ok && sub.json?.success === true;
    // Cloud-API-only numbers must be registered; Coexistence numbers stay on the phone app and must NOT be re-registered.
    let regError: string | null = null;
    if (!data.coexistence) {
      const pin = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 900000));
      const reg = await graphSend("POST", `${G}/${data.phoneNumberId}/register`, token, { messaging_product: "whatsapp", pin });
      if (!reg.ok && !/already registered/i.test(reg.text)) {
        const { coexistenceErrorHint } = await import("@/core/channels/whatsapp");
        regError = coexistenceErrorHint(reg.text) ?? graphErr(reg.json, reg.status);
      }
    }
    const now = new Date().toISOString();
    const lastError = !subscribed ? `تعذر الاشتراك في الرسائل: ${graphErr(sub.json, sub.status)}` : regError ? `تعذر تفعيل الرقم: ${regError}` : null;
    const up = await supabaseAdmin.from("channel_connections").upsert({
      workspace_id: data.workspaceId, system: data.system, channel: "whatsapp", external_id: data.phoneNumberId,
      display_name: `${num.display_phone_number ?? ""} ${num.verified_name ?? ""}`.trim(),
      status: lastError ? "disconnected" : "needs_setup", last_error: lastError,
      granted_scopes: [`waba:${data.wabaId}`, data.coexistence ? "coexistence" : "cloud_api"], webhook_subscribed: subscribed, token_expires_at: null,
      connected_by: context.userId, connected_at: now, last_checked_at: now, meta_user_id: d?.user_id ? String(d.user_id) : null,
    } as any, { onConflict: "workspace_id,system,channel" }).select("id").single();
    if (up.error) throw new Error(up.error.message);
    const box = await seal(token);
    const cr = await supabaseAdmin.from("channel_credentials").upsert({ connection_id: up.data.id, workspace_id: data.workspaceId, channel: "whatsapp", ciphertext: box.ciphertext, iv: box.iv }, { onConflict: "connection_id" });
    if (cr.error) throw new Error(cr.error.message);

    // Coexistence: ask Meta to send contacts + chat history (allowed only within 24h of linking).
    let historyRequested = false;
    if (data.coexistence && subscribed) {
      const a = await graphSend("POST", `${G}/${data.phoneNumberId}/smb_app_data`, token, { messaging_product: "whatsapp", sync_type: "smb_app_state_sync" });
      const b = await graphSend("POST", `${G}/${data.phoneNumberId}/smb_app_data`, token, { messaging_product: "whatsapp", sync_type: "history" });
      historyRequested = a.ok && b.ok;
    }
    await audit(supabaseAdmin, { workspace_id: data.workspaceId, system: data.system, actor_id: context.userId, action: "channel.whatsapp.connected", target: data.phoneNumberId, details: { waba: data.wabaId, coexistence: data.coexistence, subscribed, regError, historyRequested } });
    if (lastError) throw new Error(lastError);
    return { ok: true, name: String(num.display_phone_number ?? ""), coexistence: data.coexistence, historyRequested };
  });

export const disconnectWhatsApp = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn)
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { pageTokenForScope, metaConfig, graph, graphSend } = await import("./meta.server");
    const { audit } = await import("./channels.server");
    const { conn, token } = await pageTokenForScope(supabaseAdmin, data.workspaceId, data.system, "whatsapp");
    if (!conn) return { ok: true };
    const row = (await supabaseAdmin.from("channel_connections").select("granted_scopes").eq("id", conn.id).single()).data;
    const waba = (row?.granted_scopes ?? []).find((s) => s.startsWith("waba:"))?.slice(5);
    if (token && waba) await graphSend("DELETE", `${graph((await metaConfig(supabaseAdmin)).version)}/${waba}/subscribed_apps`, token).catch(() => undefined);
    await supabaseAdmin.from("channel_credentials").delete().eq("connection_id", conn.id);
    const r = await supabaseAdmin.from("channel_connections").update({ external_id: null, status: "disconnected", last_error: null, webhook_subscribed: false, granted_scopes: null, display_name: null }).eq("id", conn.id);
    if (r.error) throw new Error(r.error.message);
    await audit(supabaseAdmin, { workspace_id: data.workspaceId, system: data.system, actor_id: context.userId, action: "channel.whatsapp.disconnected", target: conn.external_id });
    return { ok: true };
  });

/**
 * Platform admin: end-to-end self-test of the WhatsApp webhook on the saved stable backend URL.
 * GET handshake with the saved verify token, POST signed with the App Secret (must be stored),
 * POST with a forged signature (must be rejected). Secrets never leave the server.
 */
export const testWhatsAppWebhook = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await requirePlatformAdmin(context.supabase);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig, metaSecret, metaAudit } = await import("./meta.server");
    const cfg = await metaConfig(supabaseAdmin);
    const verify = await metaSecret(supabaseAdmin, "waVerify");
    const finish = async (ok: boolean, message: string) => {
      await supabaseAdmin.from("meta_settings").update({ wa_webhook_test_at: new Date().toISOString(), wa_webhook_test_ok: ok, wa_webhook_test_error: ok ? null : message.slice(0, 300) } as any).eq("id", 1);
      await metaAudit(supabaseAdmin, context.userId, "meta.whatsapp_webhook_tested", { ok });
      return { ok, message };
    };
    if (!cfg.baseUrl || !cfg.appSecret || !verify) return finish(false, `ناقص: ${[!cfg.baseUrl && "رابط المنصة (افتح مركز تحكم Meta من موقعك ليُلتقط تلقائيًا)", !cfg.appSecret && "App Secret", !verify && "Verify Token"].filter(Boolean).join("، ")}`);
    const url = `${cfg.baseUrl}/api/public/whatsapp/webhook`;
    try {
      const challenge = crypto.randomUUID();
      const g = await fetch(`${url}?${new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": verify, "hub.challenge": challenge })}`, { signal: AbortSignal.timeout(10_000) });
      const gt = await g.text().catch(() => "");
      if (g.status !== 200 || gt !== challenge) return finish(false, `فشل التحقق (GET) من ${url}: HTTP ${g.status} — تأكد أن التطبيق منشور وأن العنوان صحيح`);
      const nonce = crypto.randomUUID();
      const raw = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "modrator-selftest", changes: [{ field: "modrator_selftest", value: { nonce } }] }] });
      const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(cfg.appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
      const sig = [...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw)))].map((b) => b.toString(16).padStart(2, "0")).join("");
      const bad = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": `sha256=${"0".repeat(64)}` }, body: raw, signal: AbortSignal.timeout(10_000) });
      if (bad.status !== 401) return finish(false, `الخادم لم يرفض توقيعًا مزورًا (HTTP ${bad.status})`);
      const p = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub-Signature-256": `sha256=${sig}` }, body: raw, signal: AbortSignal.timeout(10_000) });
      if (p.status !== 200) return finish(false, `فشل استقبال حدث موقّع (POST): HTTP ${p.status}`);
      const stored = await supabaseAdmin.from("channel_webhook_events").select("id, payload").eq("channel", "whatsapp").eq("event", "whatsapp.modrator_selftest").order("received_at", { ascending: false }).limit(5);
      if (!(stored.data ?? []).some((r: any) => r.payload?.entry?.[0]?.changes?.[0]?.value?.nonce === nonce))
        return finish(false, "الخادم رد بنجاح لكن الحدث لم يُحفظ — تحقق أن هذا العنوان يستخدم نفس قاعدة البيانات");
      return finish(true, `يعمل: التحقق والتوقيع والحفظ ناجحة على ${url}، والتوقيع المزور مرفوض`);
    } catch (e) { return finish(false, `تعذر الوصول إلى ${url}: ${e instanceof Error ? e.message : e}`); }
  });

/**
 * TEMPORARY (remove once Meta app is Live): link a WhatsApp number to this workspace without OAuth,
 * using a permanent System User token.
 */
export const connectWhatsAppManual = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(scopeIn.extend({
    phoneNumberId: digits.optional(), wabaId: digits.optional(), token: z.string().trim().min(20).max(1000).optional(),
  }))
  .handler(async ({ data, context }) => {
    await requireAdmin(context.supabase, data.workspaceId, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { metaConfig, graph, graphGet, graphSend, graphErr, seal } = await import("./meta.server");
    const { audit } = await import("./channels.server");
    const pid = data.phoneNumberId, waba = data.wabaId, token = data.token;
    if (!pid || !waba || !token) throw new Error("أدخل Phone Number ID و WABA ID والرمز الدائم");
    const G = graph((await metaConfig(supabaseAdmin)).version);
    const nums = await graphGet(`${G}/${waba}/phone_numbers?fields=id,display_phone_number,verified_name`, token);
    if (!nums.ok) throw new Error(graphErr(nums.json, nums.status));
    const num = (nums.json?.data ?? []).find((x: any) => String(x.id) === pid);
    if (!num) throw new Error("رقم الهاتف لا يتبع حساب واتساب للأعمال هذا");
    const taken = (await supabaseAdmin.from("channel_connections").select("workspace_id, system").eq("channel", "whatsapp").eq("external_id", pid).maybeSingle()).data;
    if (taken && (taken.workspace_id !== data.workspaceId || taken.system !== data.system)) throw new Error("هذا الرقم مربوط بحساب آخر على المنصة");
    const sub = await graphSend("POST", `${G}/${waba}/subscribed_apps`, token);
    const subscribed = sub.ok && sub.json?.success === true;
    const now = new Date().toISOString();
    const lastError = subscribed ? null : `تعذر الاشتراك في الرسائل: ${graphErr(sub.json, sub.status)}`;
    const up = await supabaseAdmin.from("channel_connections").upsert({
      workspace_id: data.workspaceId, system: data.system, channel: "whatsapp", external_id: pid,
      display_name: `${num.display_phone_number ?? ""} ${num.verified_name ?? ""}`.trim(),
      status: lastError ? "disconnected" : "needs_setup", last_error: lastError,
      granted_scopes: [`waba:${waba}`, "cloud_api", "manual"], webhook_subscribed: subscribed, token_expires_at: null,
      connected_by: context.userId, connected_at: now, last_checked_at: now,
    } as any, { onConflict: "workspace_id,system,channel" }).select("id").single();
    if (up.error) throw new Error(up.error.message);
    const box = await seal(token);
    const cr = await supabaseAdmin.from("channel_credentials").upsert({ connection_id: up.data.id, workspace_id: data.workspaceId, channel: "whatsapp", ciphertext: box.ciphertext, iv: box.iv }, { onConflict: "connection_id" });
    if (cr.error) throw new Error(cr.error.message);
    await audit(supabaseAdmin, { workspace_id: data.workspaceId, system: data.system, actor_id: context.userId, action: "channel.whatsapp.connected_manual", target: pid, details: { waba, subscribed } });
    if (lastError) throw new Error(lastError);
    return { ok: true, name: String(num.display_phone_number ?? "") };
  });
