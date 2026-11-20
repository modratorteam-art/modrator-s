import { describe, it, expect } from "vitest";
import { policiesFor, policyAllowed } from ".";

describe("account policies per account type", () => {
  it("store accounts get only the shipping & return policy", () => {
    expect(policiesFor("ecommerce").map((p) => p.key)).toEqual(["shipping_and_return_policy"]);
    expect(policyAllowed("ecommerce", "privacy_policy")).toBe(false);
  });
  it("service accounts get only the privacy policy", () => {
    expect(policiesFor("services").map((p) => p.key)).toEqual(["privacy_policy"]);
    expect(policyAllowed("services", "shipping_and_return_policy")).toBe(false);
  });
});
