// Inbound store API: verify key (hash) for this workspace, check the switch + permission, run, archive every call.
import { hasOAuthApiPermission, matchRoute, normalizePermissions, readKey, sha256Hex, ORDER_STATUSES } from "@/core/api";
import { logApi, notifyExternal } from "./api-connect.server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const json = (status: number, body: unknown) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function handleApi(request: Request, workspaceId: string, path: string): Promise<Response> {
  if (!UUID.test(workspaceId)) return json(404, { error: "not_found" });
  const { supabaseAdmin: db } = (await import("@/integrations/supabase/client.server")) as any;
  const method = request.method.toUpperCase();
  let body: unknown = null;
  if (method !== "GET") { try { body = await request.json(); } catch { body = null; } }
  const done = async (status: number, resp: unknown, error: string | null = null) => {
    await logApi(db, { workspace_id: workspaceId, direction: "inbound", method, target: "/" + path, status_code: status, ok: status < 400, request: body, response: resp, error });
    return json(status, resp);
  };
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  const suppliedApiKey = request.headers.get("x-api-key")?.trim() ?? "";
  const bearer = /^Bearer\s+(\S+)$/i.exec(authorization)?.[1] ?? null;
  if (authorization && !bearer) return json(401, { error: "missing_or_invalid_credentials" });
  if (bearer && suppliedApiKey) return json(400, { error: "ambiguous_credentials" });

  let authKind: "api_key" | "oauth";
  let oauthScopes: string[] = [];
  let s: { workspace_id: string; enabled: boolean; permissions: unknown } | null = null;
  if (bearer && !/^mk_[A-Za-z0-9]{20,100}$/.test(bearer)) {
    const { verifyOAuthAccessToken } = await import("./oauth/server.server");
    const verified = await verifyOAuthAccessToken(bearer, db);
    if (!verified.active) return json(401, { error: "invalid_or_expired_token" });
    if (verified.workspaceId !== workspaceId) return json(403, { error: "workspace_mismatch" });
    authKind = "oauth";
    oauthScopes = verified.scopes;
    s = (await db.from("api_settings").select("workspace_id, enabled, permissions").eq("workspace_id", workspaceId).maybeSingle()).data;
  } else {
    const key = readKey(request.headers);
    if (!key) return json(401, { error: "missing_or_invalid_key" });
    authKind = "api_key";
    s = (await db.from("api_settings").select("workspace_id, enabled, permissions").eq("key_hash", await sha256Hex(key)).maybeSingle()).data;
  }
  if (!s || s.workspace_id !== workspaceId) return json(401, { error: "invalid_key" });
  if (!s.enabled) return done(403, { error: "api_disabled" }, "الربط مغلق");
  const route = matchRoute(method, path);
  if (!route) return done(404, { error: "unknown_endpoint" });
  const permissions = normalizePermissions(s.permissions);
  if (!permissions[route.perm] || (authKind === "oauth" && !hasOAuthApiPermission(oauthScopes, route.perm))) {
    return done(403, { error: "permission_denied", permission: route.perm }, `الصلاحية مغلقة: ${route.perm}`);
  }
  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 50, 1), 200);
  const ORDER_COLS = "id, reference, status, total, subtotal, shipping_amount, currency, recipient_name, phone, shipping_address, shipping_city, notes, created_at, updated_at, order_items(item_name, quantity, unit_price, total_price)";
  try {
    if (route.kind === "orders.list") {
      const r = await db.from("orders").select(ORDER_COLS).eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(limit);
      if (r.error) throw new Error(r.error.message);
      return done(200, { data: r.data });
    }
    if (route.kind === "orders.get") {
      const r = await db.from("orders").select(ORDER_COLS).eq("workspace_id", workspaceId).eq("id", route.id).maybeSingle();
      if (!r.data) return done(404, { error: "order_not_found" });
      return done(200, { data: r.data });
    }
    if (route.kind === "orders.status") {
      const status = (body as any)?.status;
      if (!(ORDER_STATUSES as readonly string[]).includes(status)) return done(422, { error: "invalid_status", allowed: ORDER_STATUSES });
      const r = await db.from("orders").update({ status, status_source: "api", status_updated_at: new Date().toISOString() })
        .eq("workspace_id", workspaceId).eq("id", route.id).select("id, reference, status").maybeSingle();
      if (r.error) throw new Error(r.error.message);
      if (!r.data) return done(404, { error: "order_not_found" });
      await notifyExternal(db, workspaceId, "order.status_changed", r.data);
      return done(200, { data: r.data });
    }
    if (route.kind === "catalog.list") {
      const r = await db.from("catalog_items").select("id, name, summary, price, currency, status, updated_at").eq("workspace_id", workspaceId).order("created_at", { ascending: true }).limit(limit);
      if (r.error) throw new Error(r.error.message);
      return done(200, { data: r.data });
    }
    const r = await db.from("customers").select("id, name, phone, email, address, governorate, status, created_at").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(limit);
    if (r.error) throw new Error(r.error.message);
    return done(200, { data: r.data });
  } catch (e) {
    return done(500, { error: "server_error" }, e instanceof Error ? e.message : String(e));
  }
}
