import { describe, expect, it } from "vitest";
import { INBOUND_FIELDS, canRetry, inboundOutcome, outboxHealth, retryPatch } from "./audit";
import { listInbound, listOutbox, retryOutboxEvent } from "@/lib/dafter-audit.server";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const rows: Record<string, Array<Record<string, unknown>>> = {
  dafter_outbox_events: [
    { id: "e-a", workspace_id: A, status: "failed", next_attempt_at: "2027-01-09T19:12:27Z", last_error: "Quarantined: review", created_at: "2026-12-09" },
    { id: "e-b", workspace_id: B, status: "failed", next_attempt_at: "2027-01-09T19:12:27Z", last_error: "Quarantined", created_at: "2026-12-09" },
  ],
  dafter_inbound_events: [
    { id: "i-a", workspace_id: A, status: "applied", received_at: "2026-12-10" },
    { id: "i-b", workspace_id: B, status: "applied", received_at: "2026-12-10" },
  ],
};
const updates: Array<{ table: string; patch: Record<string, unknown>; filters: Record<string, unknown> }> = [];

function fakeDb() {
  return {
    from(table: string) {
      const filters: Record<string, unknown> = {};
      let patch: Record<string, unknown> | null = null;
      let selected = "";
      const pick = () => (rows[table] ?? []).filter((r) => Object.entries(filters).every(([k, v]) => r[k] === v));
      const b: Record<string, unknown> = {
        select: (f: string) => { selected = f; return b; },
        update: (p: Record<string, unknown>) => { patch = p; return b; },
        eq: (k: string, v: unknown) => { filters[k] = v; return b; },
        order: () => b,
        limit: () => Promise.resolve({ data: pick().map((r) => ({ ...r, _fields: selected })), error: null }),
        maybeSingle: () => Promise.resolve({ data: pick()[0] ?? null, error: null }),
        then: (res: (v: unknown) => void) => { if (patch) updates.push({ table, patch, filters: { ...filters } }); res({ error: null }); },
      };
      return b;
    },
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe("Dafter audit & monitoring", () => {
  it("workspace A reads only its own outbox events", async () => {
    const list = await listOutbox(fakeDb(), A);
    expect(list.map((r) => r["id"])).toEqual(["e-a"]);
  });

  it("inbound log is workspace-scoped and never selects the raw payload or secrets", async () => {
    const list = await listInbound(fakeDb(), A);
    expect(list.map((r) => r["id"])).toEqual(["i-a"]);
    expect(INBOUND_FIELDS.split(",")).not.toContain("payload");
    expect(INBOUND_FIELDS).not.toMatch(/secret|token/);
  });

  it("retry returns a quarantined event to the queue with next attempt = now", async () => {
    const now = new Date("2026-12-11T13:00:00Z");
    await retryOutboxEvent(fakeDb(), A, "e-a", now);
    const u = updates.at(-1)!;
    expect(u.patch).toEqual(retryPatch(now));
    expect(u.patch["next_attempt_at"]).toBe(now.toISOString());
    expect(u.filters).toMatchObject({ id: "e-a", workspace_id: A, status: "failed" });
  });

  it("retry cannot touch another workspace's event", async () => {
    await expect(retryOutboxEvent(fakeDb(), A, "e-b")).rejects.toThrow("غير موجود");
  });

  it("classifies event health and inbound outcome", () => {
    const now = Date.parse("2026-12-11T13:00:00Z");
    expect(outboxHealth({ status: "failed", next_attempt_at: "2027-01-09T00:00:00Z", last_error: null }, now)).toBe("quarantined");
    expect(outboxHealth({ status: "failed", next_attempt_at: "2026-12-11T13:05:00Z", last_error: "502" }, now)).toBe("retrying");
    expect(canRetry({ status: "sent", next_attempt_at: null, last_error: null }, now)).toBe(false);
    expect(inboundOutcome("stale")).toBe("stale");
  });
});
