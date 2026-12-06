export type DafterGovernorate = {
  governorate_id: string;
  name: string;
  is_active: boolean;
  version: string;
  updated_at: string;
};

export type DafterDeliveryZone = {
  delivery_zone_id: string;
  name: string;
  governorate_id: string;
  is_active: boolean;
  version: string;
  updated_at: string;
  governorate: DafterGovernorate;
};

export type DafterDeliveryCatalogEvent =
  | {
      event_type: "governorate.upsert";
      installation_id: string;
      event_id: string;
      idempotency_key: string;
      governorate: DafterGovernorate;
    }
  | {
      event_type: "delivery_zone.upsert";
      installation_id: string;
      event_id: string;
      idempotency_key: string;
      delivery_zone: DafterDeliveryZone;
    };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_NAME_LENGTH = 255;
const MAX_BIGINT = 9_223_372_036_854_775_807n;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("invalid_payload");
  }
  return value as Record<string, unknown>;
}

function uuid(value: unknown): string {
  if (typeof value !== "string" || !UUID.test(value)) throw new Error("invalid_uuid");
  return value.toLowerCase();
}

function version(value: unknown): string {
  let exact: bigint;
  if (typeof value === "number") {
    if (!Number.isSafeInteger(value) || value < 1) throw new Error("invalid_version_precision");
    exact = BigInt(value);
  } else if (typeof value === "string" && /^[1-9][0-9]*$/.test(value)) {
    try {
      exact = BigInt(value);
    } catch {
      throw new Error("invalid_version");
    }
  } else {
    throw new Error("invalid_version");
  }
  if (exact < 1n || exact > MAX_BIGINT) throw new Error("invalid_version");
  return exact.toString();
}

function name(value: unknown): string {
  if (typeof value !== "string") throw new Error("invalid_name");
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_NAME_LENGTH) throw new Error("invalid_name");
  return trimmed;
}

function timestamp(value: unknown): string {
  if (typeof value !== "string" || !Number.isFinite(Date.parse(value))) {
    throw new Error("invalid_updated_at");
  }
  return value;
}

function isActive(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("invalid_is_active");
  return value;
}

function governorate(value: unknown): DafterGovernorate {
  const item = record(value);
  return {
    governorate_id: uuid(item["governorate_id"]),
    name: name(item["name"]),
    is_active: isActive(item["is_active"]),
    version: version(item["version"]),
    updated_at: timestamp(item["updated_at"]),
  };
}

export function parseDafterDeliveryCatalogEvent(value: unknown): DafterDeliveryCatalogEvent {
  const payload = record(value);
  const eventId = uuid(payload["event_id"]);
  const installationId = uuid(payload["installation_id"]);
  const eventType = payload["event_type"];
  const key = payload["idempotency_key"];
  if (typeof key !== "string" || key.length > 256) throw new Error("invalid_idempotency_key");

  if (eventType === "governorate.upsert") {
    const source = governorate(payload["governorate"]);
    const expected = `modrator:governorate:${source.governorate_id}:${source.version}`;
    if (key !== expected) throw new Error("invalid_idempotency_key");
    return {
      event_type: eventType,
      installation_id: installationId,
      event_id: eventId,
      idempotency_key: key,
      governorate: source,
    };
  }

  if (eventType === "delivery_zone.upsert") {
    const item = record(payload["delivery_zone"]);
    const parent = governorate(item["governorate"]);
    const parentId = uuid(item["governorate_id"]);
    if (parentId !== parent.governorate_id) throw new Error("governorate_id_mismatch");
    const source: DafterDeliveryZone = {
      delivery_zone_id: uuid(item["delivery_zone_id"]),
      name: name(item["name"]),
      governorate_id: parentId,
      is_active: isActive(item["is_active"]),
      version: version(item["version"]),
      updated_at: timestamp(item["updated_at"]),
      governorate: parent,
    };
    const expected = `modrator:delivery-zone:${source.delivery_zone_id}:z${source.version}:g${source.governorate.version}`;
    if (key !== expected) throw new Error("invalid_idempotency_key");
    return {
      event_type: eventType,
      installation_id: installationId,
      event_id: eventId,
      idempotency_key: key,
      delivery_zone: source,
    };
  }

  throw new Error("unsupported_event_type");
}

export type DafterDeliveryCatalogPage = {
  governorates: DafterGovernorate[];
  delivery_zones: Array<
    Omit<DafterDeliveryZone, "governorate"> & { governorate: DafterGovernorate }
  >;
  total_delivery_zones: number;
  offset: number;
  limit: number;
  next_offset: number | null;
};

export function parseDafterDeliveryCatalogPage(value: unknown): DafterDeliveryCatalogPage {
  const page = record(value);
  if (page["schema_version"] !== 1 || page["source"] !== "dafter" || page["complete"] !== true) {
    throw new Error("invalid_catalog_page");
  }
  const offset = page["offset"];
  const limit = page["limit"];
  const total = page["total_delivery_zones"];
  const next = page["next_offset"];
  if (
    !Number.isSafeInteger(offset) ||
    (offset as number) < 0 ||
    !Number.isSafeInteger(limit) ||
    (limit as number) < 1 ||
    (limit as number) > 200 ||
    !Number.isSafeInteger(total) ||
    (total as number) < 0 ||
    !(next === null || (Number.isSafeInteger(next) && (next as number) > (offset as number)))
  ) {
    throw new Error("invalid_catalog_pagination");
  }
  if (!Array.isArray(page["governorates"]) || !Array.isArray(page["delivery_zones"])) {
    throw new Error("invalid_catalog_page");
  }
  const governorates = page["governorates"].map(governorate);
  const delivery_zones = page["delivery_zones"].map((value) => {
    const item = record(value);
    const parent = governorate(item["governorate"]);
    const parentId = uuid(item["governorate_id"]);
    if (parentId !== parent.governorate_id) throw new Error("governorate_id_mismatch");
    return {
      delivery_zone_id: uuid(item["delivery_zone_id"]),
      name: name(item["name"]),
      governorate_id: parentId,
      is_active: isActive(item["is_active"]),
      version: version(item["version"]),
      updated_at: timestamp(item["updated_at"]),
      governorate: parent,
    };
  });
  return {
    governorates,
    delivery_zones,
    total_delivery_zones: total as number,
    offset: offset as number,
    limit: limit as number,
    next_offset: next as number | null,
  };
}
