import { describe, expect, it } from "vitest";
import {
  DAFTER_OAUTH_SCOPE,
  DAFTER_OAUTH_SCOPES,
  hasDafterOrderWriteScope,
} from "./scopes";

describe("Dafter OAuth scopes", () => {
  it("requests profile, delivery-catalog read and order write together", () => {
    expect(DAFTER_OAUTH_SCOPES).toEqual([
      "user:profile",
      "delivery_catalog:read",
      "orders:write",
    ]);
    expect(DAFTER_OAUTH_SCOPE).toBe("user:profile delivery_catalog:read orders:write");
  });

  it("does not treat an older connection without orders:write as order-ready", () => {
    expect(hasDafterOrderWriteScope(["user:profile", "delivery_catalog:read"])).toBe(false);
    expect(hasDafterOrderWriteScope([...DAFTER_OAUTH_SCOPES])).toBe(true);
  });
});
