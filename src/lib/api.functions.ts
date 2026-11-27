// Store API settings page: members read, owner/admin change. Keys are shown once (only a hash is stored);
// the signing secret and the external token are sealed with the shared vault.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { API_EVENTS, API_PERMISSIONS, normalizePermissions, randomToken, sha256Hex, validExternalUrl } from "@/core/api";

const ws = z.object({ workspaceId: z.string().uuid() });
async function admin() { return (await import("@/integrations/supabase/client.server")).supabaseAdmin as any; }
async function requireMember(db: any, w: string, u: string) {
  const r = await db.rpc("is_workspace_member", { _ws: w, _user: u });
  if (r.error || !r.data) throw new Error("لا تملك صلاحية الوصول لهذا الحساب");
}
async function requireManager(db: any, w: string, u: string) {
  const r = await db.rpc("has_workspace_role", { _ws: w, _user: u, _roles: ["owner", "admin"] });
  if (r.error || !r.data) throw new Error("هذا الإجراء لمالك المتجر أو المدير فقط");
}
async function ensureRow(a: any, w: string) {
  await a.from("api_settings").upsert({ workspace_id: w }, { onConflict: "workspace_id", ignoreDuplicates: true });
}

export const getApiPanel = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await requireMember(context.supabase, data.workspaceId, context.userId);
    const a = await admin();
    const s = (await a.from("api_settings").select("*").eq("workspace_id", data.workspaceId).maybeSingle()).data;
    const logs = (await a.from("api_logs").select("id, direction, method, target, status_code, ok, request, response, error, created_at")
      .eq("workspace_id", data.workspaceId).order("created_at", { ascending: false }).limit(100)).data ?? [];
    return {
      enabled: !!s?.enabled,
      permissions: normalizePermissions(s?.permissions),
      keyLast4: (s?.key_last4 as string | null) ?? null,
      hasSigning: !!s?.signing_ciphertext,
      externalName: (s?.external_name as string | null) ?? "",
      externalUrl: (s?.external_url as string | null) ?? "",
      externalTokenLast4: (s?.external_token_last4 as string | null) ?? null,
      externalEvents: ((s?.external_events as string[] | null) ?? []).filter((e) => (API_EVENTS as readonly string[]).includes(e)),
      externalEnabled: !!s?.external_enabled,
      logs: logs.map((l: any) => ({ id: l.id as string, direction: l.direction as "inbound" | "outbound", method: l.method as string, target: l.target as string,
        statusCode: (l.status_code as number | null) ?? null, ok: !!l.ok, request: JSON.stringify(l.request ?? null, null, 2), response: JSON.stringify(l.response ?? null, null, 2),
        error: (l.error as string | null) ?? null, createdAt: l.created_at as string })),
    };
  });

export const saveApiAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ enabled: z.boolean(), permissions: z.object(Object.fromEntries(API_PERMISSIONS.map((p) => [p, z.boolean()]))) }))
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const a = await admin(); await ensureRow(a, data.workspaceId);
    const r = await a.from("api_settings").update({ enabled: data.enabled, permissions: normalizePermissions(data.permissions), updated_by: context.userId }).eq("workspace_id", data.workspaceId);
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });

/** New API key: returned once, only its hash is kept. */
export const rotateApiKey = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const a = await admin(); await ensureRow(a, data.workspaceId);
    const key = randomToken("mk_", 32);
    const r = await a.from("api_settings").update({ key_hash: await sha256Hex(key), key_last4: key.slice(-4), updated_by: context.userId }).eq("workspace_id", data.workspaceId);
    if (r.error) throw new Error(r.error.message);
    return { key };
  });

export const rotateSigningSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const a = await admin(); await ensureRow(a, data.workspaceId);
    const { vaultSeal } = await import("./vault.server");
    const secret = randomToken("whsec_", 32);
    const b = await vaultSeal(secret);
    const r = await a.from("api_settings").update({ signing_ciphertext: b.ciphertext, signing_iv: b.iv, updated_by: context.userId }).eq("workspace_id", data.workspaceId);
    if (r.error) throw new Error(r.error.message);
    return { secret };
  });

export const revealSigningSecret = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const a = await admin();
    const s = (await a.from("api_settings").select("signing_ciphertext, signing_iv").eq("workspace_id", data.workspaceId).maybeSingle()).data;
    const { signingSecret } = await import("./api-connect.server");
    return { secret: s ? await signingSecret(s) : null };
  });

export const saveExternal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ name: z.string().max(80), url: z.string().max(500), token: z.string().max(2000).optional(), clearToken: z.boolean().optional(),
    events: z.array(z.enum(API_EVENTS)).max(10), enabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const url = data.url.trim();
    if (url && !validExternalUrl(url)) throw new Error("الرابط يجب أن يبدأ بـ https ويكون عنوانًا عامًا");
    const a = await admin(); await ensureRow(a, data.workspaceId);
    const patch: Record<string, unknown> = { external_name: data.name.trim() || null, external_url: url || null, external_events: data.events, external_enabled: data.enabled && !!url, updated_by: context.userId };
    if (data.clearToken) Object.assign(patch, { external_token_ciphertext: null, external_token_iv: null, external_token_last4: null });
    else if (data.token?.trim()) {
      const { vaultSeal } = await import("./vault.server");
      const b = await vaultSeal(data.token.trim());
      Object.assign(patch, { external_token_ciphertext: b.ciphertext, external_token_iv: b.iv, external_token_last4: data.token.trim().slice(-4) });
    }
    const r = await a.from("api_settings").update(patch).eq("workspace_id", data.workspaceId);
    if (r.error) throw new Error(r.error.message);
    return { ok: true };
  });

export const testExternal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws)
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const { sendExternal } = await import("./api-connect.server");
    const r = await sendExternal(await admin(), data.workspaceId, "test", { message: "اختبار اتصال من Modrator" }, { force: true });
    return { ok: !!r.ok, status: ("status" in r ? r.status : null) ?? null, error: r.error ?? null };
  });

export const retryOutbound = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(ws.extend({ logId: z.string().uuid() }))
  .handler(async ({ data, context }) => {
    await requireManager(context.supabase, data.workspaceId, context.userId);
    const a = await admin();
    const l = (await a.from("api_logs").select("target, request, direction").eq("id", data.logId).eq("workspace_id", data.workspaceId).maybeSingle()).data;
    if (!l || l.direction !== "outbound") throw new Error("العملية غير موجودة");
    const { sendExternal } = await import("./api-connect.server");
    const r = await sendExternal(a, data.workspaceId, l.target, (l.request as any)?.data ?? null, { force: true });
    return { ok: !!r.ok, error: r.error ?? null };
  });
