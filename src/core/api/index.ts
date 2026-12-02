// Store API rules (pure): permissions, key format, request → permission mapping, outbound events, signing.
import { ALL_ORDER_STATUSES } from '@/core/orders/lifecycle';
export const API_PERMISSIONS = ["orders_read", "orders_write", "catalog_read", "customers_read"] as const;
export type ApiPermission = (typeof API_PERMISSIONS)[number];
export type Permissions = Record<ApiPermission, boolean>;

const OAUTH_SCOPE_FOR_PERMISSION: Record<ApiPermission, string> = {
  orders_read: "orders.read",
  orders_write: "orders.write",
  catalog_read: "products.read",
  customers_read: "customers.read",
};

/** Maps OAuth scopes to the legacy API permission model without widening access. */
export function hasOAuthApiPermission(scopes: readonly string[], permission: ApiPermission): boolean {
  return scopes.includes(OAUTH_SCOPE_FOR_PERMISSION[permission]);
}

export const API_EVENTS = ["order.created", "order.status_changed"] as const;
export type ApiEvent = (typeof API_EVENTS)[number];

export const ORDER_STATUSES = ALL_ORDER_STATUSES;

export function normalizePermissions(raw: unknown): Permissions {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return Object.fromEntries(API_PERMISSIONS.map((p) => [p, o[p] === true])) as Permissions;
}

export type ApiRoute =
  | { kind: "orders.list"; perm: "orders_read" }
  | { kind: "orders.get"; perm: "orders_read"; id: string }
  | { kind: "orders.status"; perm: "orders_write"; id: string }
  | { kind: "catalog.list"; perm: "catalog_read" }
  | { kind: "customers.list"; perm: "customers_read" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Maps "GET orders/<id>" etc. to the action and the permission it needs; null = unknown endpoint. */
export function matchRoute(method: string, path: string): ApiRoute | null {
  const p = path.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean);
  const m = method.toUpperCase();
  if (m === "GET" && p.length === 1 && p[0] === "orders") return { kind: "orders.list", perm: "orders_read" };
  if (m === "GET" && p.length === 2 && p[0] === "orders" && UUID.test(p[1]!)) return { kind: "orders.get", perm: "orders_read", id: p[1]! };
  if ((m === "POST" || m === "PATCH") && p.length === 3 && p[0] === "orders" && UUID.test(p[1]!) && p[2] === "status") return { kind: "orders.status", perm: "orders_write", id: p[1]! };
  if (m === "GET" && p.length === 1 && p[0] === "catalog") return { kind: "catalog.list", perm: "catalog_read" };
  if (m === "GET" && p.length === 1 && p[0] === "customers") return { kind: "customers.list", perm: "customers_read" };
  return null;
}

/** Reads the key from `Authorization: Bearer` or `x-api-key`. */
export function readKey(headers: { get(n: string): string | null }): string | null {
  const a = headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(a.trim());
  const k = (m?.[1] ?? headers.get("x-api-key") ?? "").trim();
  return /^mk_[A-Za-z0-9]{20,100}$/.test(k) ? k : null;
}

export function randomToken(prefix: string, bytes = 24): string {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return prefix + Array.from(b, (x) => abc[x % abc.length]).join("");
}

const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (x) => x.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(s: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

/** HMAC-SHA256 hex of `${timestamp}.${body}` — sent as x-signature so the receiver can verify. */
export async function signBody(secret: string, timestamp: string, body: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${timestamp}.${body}`)));
}

export function validExternalUrl(u: string): boolean {
  try { const x = new URL(u); return x.protocol === "https:" && !!x.hostname && !/^(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(x.hostname); } catch { return false; }
}
