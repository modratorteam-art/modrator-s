import { afterEach, describe, expect, it, vi } from "vitest";
import { DAFTER_DEFAULT_ORIGIN, getDafterDeliveryCatalogUrl } from "./dafter-config.server";

afterEach(() => vi.unstubAllEnvs());

describe("Dafter delivery catalog URL", () => {
  it("works without any manual URL setting", () => {
    vi.stubEnv("DAFTER_DELIVERY_CATALOG_URL", "");
    vi.stubEnv("DAFTER_OUTBOUND_URL", "");
    expect(getDafterDeliveryCatalogUrl().toString()).toBe(
      `${DAFTER_DEFAULT_ORIGIN}/api/public/integrations/modrator/delivery-catalog`,
    );
  });

  it("derives the catalog from a custom order receiver", () => {
    vi.stubEnv("DAFTER_DELIVERY_CATALOG_URL", "");
    vi.stubEnv("DAFTER_OUTBOUND_URL", "https://dafter.example/api/public/integrations/modrator/orders");
    expect(getDafterDeliveryCatalogUrl().toString()).toBe(
      "https://dafter.example/api/public/integrations/modrator/delivery-catalog",
    );
  });

  it("keeps an exact HTTPS override and rejects unsafe URLs", () => {
    vi.stubEnv("DAFTER_DELIVERY_CATALOG_URL", "https://dafter.example/api/public/integrations/modrator/delivery-catalog");
    expect(getDafterDeliveryCatalogUrl().hostname).toBe("dafter.example");
    vi.stubEnv("DAFTER_DELIVERY_CATALOG_URL", "http://localhost/api/public/integrations/modrator/delivery-catalog");
    expect(getDafterDeliveryCatalogUrl).toThrow("HTTPS");
  });
});
