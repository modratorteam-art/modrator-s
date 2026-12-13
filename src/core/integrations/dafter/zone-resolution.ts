export type DafterZoneLocation = {
  governorate?: string | null;
  city?: string | null;
  address?: string | null;
};

export type DafterResolvableZone = {
  delivery_zone_id: string;
  name: string;
  is_active: boolean;
  governorate: { name: string; is_active: boolean };
};

export type DafterZoneResolution = {
  zoneId: string;
  strategy: "exact" | "nearest" | "default";
};

/** Arabic spelling differences must not prevent an otherwise exact governorate match. */
export function normalizeArabicLocation(value: string | null | undefined): string {
  return (value ?? "")
    .normalize("NFKD")
    .replace(/[\u064B-\u065F\u0670]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/[ىة]/g, "ه")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .toLowerCase()
    .split(" ")
    .filter((part) => part && part !== "محافظه")
    .join(" ");
}

// Representative city coordinates are used only when Dafter has no exact governorate match.
const GOVERNORATE_COORDINATES: ReadonlyArray<readonly [string, number, number]> = [
  ["القاهرة", 30.0444, 31.2357], ["الجيزة", 30.0131, 31.2089],
  ["الإسكندرية", 31.2001, 29.9187], ["القليوبية", 30.3298, 31.2168],
  ["البحيرة", 30.8481, 30.3436], ["الشرقية", 30.5871, 31.5020],
  ["الدقهلية", 31.0409, 31.3785], ["الغربية", 30.7865, 31.0004],
  ["المنوفية", 30.4658, 30.9316], ["كفر الشيخ", 31.1107, 30.9388],
  ["دمياط", 31.4165, 31.8144], ["بورسعيد", 31.2653, 32.3019],
  ["الإسماعيلية", 30.5965, 32.2715], ["السويس", 29.9668, 32.5498],
  ["شمال سيناء", 31.1260, 33.8030], ["جنوب سيناء", 28.5330, 33.9740],
  ["الفيوم", 29.3084, 30.8428], ["بني سويف", 29.0661, 31.0994],
  ["المنيا", 28.1099, 30.7503], ["أسيوط", 27.1810, 31.1837],
  ["سوهاج", 26.5591, 31.6957], ["قنا", 26.1551, 32.7160],
  ["الأقصر", 25.6872, 32.6396], ["أسوان", 24.0889, 32.8998],
  ["البحر الأحمر", 27.2579, 33.8116], ["الوادي الجديد", 25.4550, 30.5460],
  ["مطروح", 31.3525, 27.2373],
];

const coordinates = new Map(
  GOVERNORATE_COORDINATES.map(([name, latitude, longitude]) => [
    normalizeArabicLocation(name),
    { latitude, longitude },
  ]),
);

function containsLocation(haystack: string, needle: string): boolean {
  return !!needle && ` ${haystack} `.includes(` ${needle} `);
}

function distanceSquared(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }) {
  // Local equirectangular distance is sufficient for ranking Egyptian governorates.
  const lat = (a.latitude - b.latitude) * 111;
  const lon = (a.longitude - b.longitude) * 111 * Math.cos(((a.latitude + b.latitude) / 2) * Math.PI / 180);
  return lat * lat + lon * lon;
}

function locationCoordinates(location: DafterZoneLocation) {
  const fields = [location.governorate, location.city, location.address];
  for (const field of fields) {
    const text = normalizeArabicLocation(field);
    for (const [name, point] of coordinates) {
      if (containsLocation(text, name)) return point;
    }
  }
  return null;
}

export function resolveDafterZone(
  zones: DafterResolvableZone[],
  location: DafterZoneLocation,
): DafterZoneResolution | null {
  const active = zones
    .filter((zone) => zone.is_active && zone.governorate.is_active)
    .sort((a, b) => a.delivery_zone_id.localeCompare(b.delivery_zone_id));
  if (!active.length) return null;

  const locationText = normalizeArabicLocation(
    [location.governorate, location.city, location.address].filter(Boolean).join(" "),
  );
  const exact = active.filter((zone) =>
    containsLocation(locationText, normalizeArabicLocation(zone.name)) ||
    containsLocation(locationText, normalizeArabicLocation(zone.governorate.name)),
  );
  if (exact.length) {
    exact.sort((a, b) => {
      const aZone = containsLocation(locationText, normalizeArabicLocation(a.name)) ? 0 : 1;
      const bZone = containsLocation(locationText, normalizeArabicLocation(b.name)) ? 0 : 1;
      return aZone - bZone || a.delivery_zone_id.localeCompare(b.delivery_zone_id);
    });
    return { zoneId: exact[0]!.delivery_zone_id, strategy: "exact" };
  }

  const origin = locationCoordinates(location);
  if (origin) {
    let nearest: { zone: DafterResolvableZone; distance: number } | null = null;
    for (const zone of active) {
      const point = coordinates.get(normalizeArabicLocation(zone.governorate.name));
      if (!point) continue;
      const distance = distanceSquared(origin, point);
      if (!nearest || distance < nearest.distance ||
        (distance === nearest.distance && zone.delivery_zone_id.localeCompare(nearest.zone.delivery_zone_id) < 0)) {
        nearest = { zone, distance };
      }
    }
    if (nearest) return { zoneId: nearest.zone.delivery_zone_id, strategy: "nearest" };
  }

  const cairo = active.find((zone) => normalizeArabicLocation(zone.governorate.name) === normalizeArabicLocation("القاهرة"));
  return { zoneId: (cairo ?? active[0]!).delivery_zone_id, strategy: "default" };
}
