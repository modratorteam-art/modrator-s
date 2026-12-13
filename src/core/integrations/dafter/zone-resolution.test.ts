import { describe, expect, it } from "vitest";
import { normalizeArabicLocation, resolveDafterZone, type DafterResolvableZone } from "./zone-resolution";

const zone = (id: string, name: string, governorate: string): DafterResolvableZone => ({
  delivery_zone_id: id,
  name,
  is_active: true,
  governorate: { name: governorate, is_active: true },
});

const zones = [
  zone("00000000-0000-4000-8000-000000000001", "القاهرة", "القاهرة"),
  zone("00000000-0000-4000-8000-000000000002", "بني سويف", "بني سويف"),
  zone("00000000-0000-4000-8000-000000000003", "أسوان", "أسوان"),
];

describe("Dafter automatic delivery-zone resolution", () => {
  it("normalizes Arabic hamza, ta marbuta and governorate prefixes", () => {
    expect(normalizeArabicLocation("محافظة الإسكندرية")).toBe(normalizeArabicLocation("الاسكندريه"));
  });

  it("uses an exact governorate match before geographic fallback", () => {
    expect(resolveDafterZone(zones, { governorate: "محافظة القاهرة", city: "مدينة نصر" })).toEqual({
      zoneId: "00000000-0000-4000-8000-000000000001",
      strategy: "exact",
    });
  });

  it("maps Minya to Beni Suef when Minya is absent from the Dafter catalog", () => {
    expect(resolveDafterZone(zones, { governorate: "المنيا", address: "مغاغة البلاعزتين" })).toEqual({
      zoneId: "00000000-0000-4000-8000-000000000002",
      strategy: "nearest",
    });
  });

  it("uses Cairo as the deterministic default when the address is unknown", () => {
    expect(resolveDafterZone(zones, { governorate: null, city: null, address: null })).toEqual({
      zoneId: "00000000-0000-4000-8000-000000000001",
      strategy: "default",
    });
  });

  it("ignores inactive zones and governorates", () => {
    const inactive = zones.map((item) => item.name === "بني سويف"
      ? { ...item, is_active: false }
      : item);
    expect(resolveDafterZone(inactive, { governorate: "المنيا" })?.zoneId)
      .toBe("00000000-0000-4000-8000-000000000001");
    expect(resolveDafterZone([], { governorate: "القاهرة" })).toBeNull();
  });
});
