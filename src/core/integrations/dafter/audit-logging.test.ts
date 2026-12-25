import { describe, expect, it } from "vitest";
import { INBOUND_FIELDS, canRetry, inboundOutcome, outboxAlertSummary, outboxHealth } from "./audit";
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
const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];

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
        then: (res: (v: unknown) => void) => { if (patch) res({ error: null }); },
      };
      return b;
    },
    async rpc(name: string, args: Record<string, unknown>) {
      rpcCalls.push({ name, args });
      return { data: 1, error: null };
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

  it("retries a quarantined event through the workspace-scoped RPC", async () => {
    await retryOutboxEvent(fakeDb(), A, "e-a");
    expect(rpcCalls.at(-1)).toEqual({ name: "retry_dafter_outbox_events", args: { p_workspace_id: A, p_event_id: "e-a" } });
  });

  it("retry cannot touch another workspace's event", async () => {
    await expect(retryOutboxEvent(fakeDb(), A, "e-b")).rejects.toThrow("غير موجود");
  });

  it("classifies event health and inbound outcome", () => {
    const now = Date.parse("2026-12-11T13:00:00Z");
    expect(outboxHealth({ status: "failed", next_attempt_at: "2027-01-09T00:00:00Z", last_error: null }, now)).toBe("quarantined");
    expect(outboxHealth({ status: "dead_letter", next_attempt_at: null, last_error: null }, now)).toBe("quarantined");
    expect(outboxHealth({ status: "failed", next_attempt_at: "2026-12-11T13:05:00Z", last_error: "502" }, now)).toBe("retrying");
    expect(canRetry({ status: "sent", next_attempt_at: null, last_error: null }, now)).toBe(false);
    expect(inboundOutcome("stale")).toBe("stale");
  });

  it("shows no alert for a healthy outbox", () => {
    expect(outboxAlertSummary([], 1_000_000)).toEqual({ showAlert: false, failedCount: 0, deadLetterCount: 0, stalePendingCount: 0, stuckProcessingCount: 0, totalAffected: 0 });
  });

  it("counts failed and dead-letter events", () => {
    expect(outboxAlertSummary([
      { status: "failed", next_attempt_at: null, last_error: "temporary", created_at: "2026-12-11T13:00:00Z" },
      { status: "dead_letter", next_attempt_at: "infinity", last_error: "Quarantined", created_at: "2026-12-11T13:00:00Z" },
    ], Date.parse("2026-12-11T13:01:00Z"))).toMatchObject({ showAlert: true, failedCount: 1, deadLetterCount: 1 });
  });

  it("alerts on a pending event older than two minutes", () => {
    expect(outboxAlertSummary([{ status: "pending", next_attempt_at: null, last_error: null, created_at: "2026-12-11T12:57:59Z" }], Date.parse("2026-12-11T13:00:00Z"))).toMatchObject({ showAlert: true, stalePendingCount: 1 });
  });

  it("alerts on processing events stuck for more than two minutes", () => {
    expect(outboxAlertSummary([{ status: "processing", next_attempt_at: null, last_error: null, created_at: "2026-12-11T12:00:00Z", updated_at: "2026-12-11T12:57:59Z" }], Date.parse("2026-12-11T13:00:00Z"))).toMatchObject({ showAlert: true, stuckProcessingCount: 1 });
  });
});
