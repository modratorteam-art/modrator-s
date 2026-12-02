import { describe, expect, it } from "vitest";
import { hasOAuthApiPermission, matchRoute, normalizePermissions, readKey, signBody, validExternalUrl } from "./index";

const id = "11111111-2222-3333-4444-555555555555";
const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });

describe("store api", () => {
  it("permissions default to closed", () => {
    expect(normalizePermissions({ orders_read: true, x: true })).toEqual({ orders_read: true, orders_write: false, catalog_read: false, customers_read: false });
  });
  it("maps endpoints to the permission they need", () => {
    expect(matchRoute("GET", "orders")?.perm).toBe("orders_read");
    expect(matchRoute("POST", `orders/${id}/status`)?.perm).toBe("orders_write");
    expect(matchRoute("GET", "catalog")?.perm).toBe("catalog_read");
    expect(matchRoute("DELETE", "orders")).toBeNull();
    expect(matchRoute("GET", "orders/abc")).toBeNull();
  });
  it("maps OAuth scopes to the compatible API permissions", () => {
    expect(hasOAuthApiPermission(["orders.read"], "orders_read")).toBe(true);
    expect(hasOAuthApiPermission(["products.read"], "catalog_read")).toBe(true);
    expect(hasOAuthApiPermission(["orders.read"], "orders_write")).toBe(false);
    expect(hasOAuthApiPermission(["integration.connect"], "customers_read")).toBe(false);
  });
  it("reads the key from either header", () => {
    const k = "mk_" + "a".repeat(30);
    expect(readKey(h({ authorization: `Bearer ${k}` }))).toBe(k);
    expect(readKey(h({ "x-api-key": k }))).toBe(k);
    expect(readKey(h({ "x-api-key": "wrong" }))).toBeNull();
  });
  it("signature is stable", async () => {
    expect(await signBody("s", "1", "{}")).toBe(await signBody("s", "1", "{}"));
    expect(await signBody("s", "1", "{}")).not.toBe(await signBody("t", "1", "{}"));
  });
  it("only public https links for the other system", () => {
    expect(validExternalUrl("https://erp.example.com/hook")).toBe(true);
    expect(validExternalUrl("http://erp.example.com")).toBe(false);
    expect(validExternalUrl("https://localhost/x")).toBe(false);
  });
});
