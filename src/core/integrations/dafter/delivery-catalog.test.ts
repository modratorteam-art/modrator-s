import { describe, expect, it } from "vitest";
import {
  parseDafterDeliveryCatalogEvent,
  parseDafterDeliveryCatalogPage,
} from "./delivery-catalog";

const installationId = "44444444-4444-4444-8444-444444444444";
const eventId = "55555555-5555-4555-8555-555555555555";
const governorateId = "11111111-1111-4111-8111-111111111111";
const zoneId = "22222222-2222-4222-8222-222222222222";
const updatedAt = "2026-12-06T18:00:00.000Z";

function governorateEvent(overrides: Record<string, unknown> = {}) {
  return {
    event_type: "governorate.upsert",
    installation_id: installationId,
    event_id: eventId,
    idempotency_key: `modrator:governorate:${governorateId}:1`,
    governorate: {
      governorate_id: governorateId,
      name: "القاهرة",
      is_active: true,
      version: 1,
      updated_at: updatedAt,
    },
    ...overrides,
  };
}

describe("parseDafterDeliveryCatalogEvent", () => {
  it("accepts a governorate event and preserves the Dafter UUID", () => {
    const event = parseDafterDeliveryCatalogEvent(governorateEvent());
    expect(event.event_type).toBe("governorate.upsert");
    if (event.event_type !== "governorate.upsert") throw new Error("wrong event type");
    expect(event.governorate.governorate_id).toBe(governorateId);
    expect(event.governorate.version).toBe("1");
  });

  it("accepts a delivery zone only with its explicit governorate relation", () => {
    const event = parseDafterDeliveryCatalogEvent({
      event_type: "delivery_zone.upsert",
      installation_id: installationId,
      event_id: eventId,
      idempotency_key: `modrator:delivery-zone:${zoneId}:z2:g1`,
      delivery_zone: {
        delivery_zone_id: zoneId,
        name: "مدينة نصر",
        governorate_id: governorateId,
        is_active: true,
        version: 2,
        updated_at: updatedAt,
        governorate: {
          governorate_id: governorateId,
          name: "القاهرة",
          is_active: true,
          version: 1,
          updated_at: updatedAt,
        },
      },
    });
    expect(event.event_type).toBe("delivery_zone.upsert");
    if (event.event_type !== "delivery_zone.upsert") throw new Error("wrong event type");
    expect(event.delivery_zone.governorate.governorate_id).toBe(governorateId);
    expect(event.delivery_zone.governorate_id).toBe(governorateId);
  });

  it("rejects missing installation binding", () => {
    expect(() =>
      parseDafterDeliveryCatalogEvent({ ...governorateEvent(), installation_id: undefined }),
    ).toThrow("invalid_uuid");
  });

  it("rejects events whose idempotency key does not match entity versions", () => {
    expect(() =>
      parseDafterDeliveryCatalogEvent(
        governorateEvent({ idempotency_key: `modrator:governorate:${governorateId}:9` }),
      ),
    ).toThrow("invalid_idempotency_key");
  });

  it("rejects invalid versions and unsupported events", () => {
    expect(() =>
      parseDafterDeliveryCatalogEvent(
        governorateEvent({
          governorate: {
            governorate_id: governorateId,
            name: "القاهرة",
            is_active: true,
            version: 0,
            updated_at: updatedAt,
          },
        }),
      ),
    ).toThrow("invalid_version");
    expect(() =>
      parseDafterDeliveryCatalogEvent({ ...governorateEvent(), event_type: "order.updated" }),
    ).toThrow("unsupported_event_type");
  });

  it("preserves bigint versions without rounding and rejects unsafe JSON numbers", () => {
    const exact = "9007199254740993";
    const event = parseDafterDeliveryCatalogEvent(
      governorateEvent({
        idempotency_key: `modrator:governorate:${governorateId}:${exact}`,
        governorate: {
          governorate_id: governorateId,
          name: "القاهرة",
          is_active: true,
          version: exact,
          updated_at: updatedAt,
        },
      }),
    );
    expect(event.event_type === "governorate.upsert" && event.governorate.version).toBe(exact);
    expect(() =>
      parseDafterDeliveryCatalogEvent(
        governorateEvent({
          governorate: {
            governorate_id: governorateId,
            name: "القاهرة",
            is_active: true,
            version: Number.MAX_SAFE_INTEGER + 1,
            updated_at: updatedAt,
          },
        }),
      ),
    ).toThrow("invalid_version_precision");
  });

  it("rejects a zone whose flat governorate_id disagrees with the explicit parent object", () => {
    expect(() =>
      parseDafterDeliveryCatalogEvent({
        event_type: "delivery_zone.upsert",
        installation_id: installationId,
        event_id: eventId,
        idempotency_key: `modrator:delivery-zone:${zoneId}:z2:g1`,
        delivery_zone: {
          delivery_zone_id: zoneId,
          name: "مدينة نصر",
          governorate_id: "33333333-3333-4333-8333-333333333333",
          is_active: true,
          version: 2,
          updated_at: updatedAt,
          governorate: {
            governorate_id: governorateId,
            name: "القاهرة",
            is_active: true,
            version: 1,
            updated_at: updatedAt,
          },
        },
      }),
    ).toThrow("governorate_id_mismatch");
  });
});

describe("parseDafterDeliveryCatalogPage", () => {
  it("preserves bigint versions and explicit governorate relations in a page", () => {
    const exact = "9223372036854775807";
    const page = parseDafterDeliveryCatalogPage({
      schema_version: 1,
      source: "dafter",
      complete: true,
      governorates: [
        {
          governorate_id: governorateId,
          name: "القاهرة",
          is_active: true,
          version: exact,
          updated_at: updatedAt,
        },
      ],
      delivery_zones: [
        {
          delivery_zone_id: zoneId,
          name: "مدينة نصر",
          governorate_id: governorateId,
          governorate: {
            governorate_id: governorateId,
            name: "القاهرة",
            is_active: true,
            version: exact,
            updated_at: updatedAt,
          },
          is_active: true,
          version: exact,
          updated_at: updatedAt,
        },
      ],
      total_delivery_zones: 1,
      offset: 0,
      limit: 100,
      next_offset: null,
    });
    expect(page.governorates[0]?.version).toBe(exact);
    expect(page.delivery_zones[0]?.governorate_id).toBe(governorateId);
    expect(page.delivery_zones[0]?.governorate.version).toBe(exact);
  });

  it("rejects inconsistent pagination and a zone-parent mismatch", () => {
    const base = {
      schema_version: 1,
      source: "dafter",
      complete: true,
      governorates: [],
      delivery_zones: [],
      total_delivery_zones: 1,
      offset: 0,
      limit: 100,
      next_offset: 0,
    };
    expect(() => parseDafterDeliveryCatalogPage(base)).toThrow("invalid_catalog_pagination");
    expect(() =>
      parseDafterDeliveryCatalogPage({
        ...base,
        delivery_zones: [
          {
            delivery_zone_id: zoneId,
            name: "منطقة",
            governorate_id: "33333333-3333-4333-8333-333333333333",
            governorate: {
              governorate_id: governorateId,
              name: "القاهرة",
              is_active: true,
              version: 1,
              updated_at: updatedAt,
            },
            is_active: true,
            version: 1,
            updated_at: updatedAt,
          },
        ],
        next_offset: 1,
      }),
    ).toThrow("governorate_id_mismatch");
  });
});
