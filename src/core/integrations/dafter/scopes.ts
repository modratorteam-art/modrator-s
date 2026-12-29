export const DAFTER_OAUTH_SCOPES = [
  "user:profile",
  "delivery_catalog:read",
  "orders:write",
  "products:write",
] as const;

export const DAFTER_OAUTH_SCOPE = DAFTER_OAUTH_SCOPES.join(" ");

export function hasDafterOrderWriteScope(scopes: unknown): boolean {
  return Array.isArray(scopes) && scopes.includes("orders:write");
}

export function hasDafterProductWriteScope(scopes: unknown): boolean {
  return Array.isArray(scopes) && scopes.includes("products:write");
}
