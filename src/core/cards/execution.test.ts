import { describe, expect, it, vi } from "vitest";
import { executeDecision, reconcileOriginStatus, type ExecutionStore } from "./execution";
import { normalizeItem, type Decision, type DecisionKind, type ExistingEntry } from "./pipeline";

const item = normalizeItem({ section_name: "الشحن", section_id: "shipping", info_name: "شحن القاهرة", info_id: "cairo", info_value: "50" });
const old: ExistingEntry = { ...item, id: "old", info_value: "40", updated_at: "2026-11-26T00:00:00Z" };
function setup() {
  const entries = new Map<string, ExistingEntry>([[old.id, { ...old }]]);
  const issues = new Map<string, { kind: string; new_info: unknown; old_entry_id: string | null }>();
  const store: ExecutionStore = {
    read: vi.fn(async (id: string) => entries.get(id) ?? null),
    create: vi.fn(async (value) => { entries.set("new", { ...value, id: "new" }); return "new"; }),
    update: vi.fn(async (previous, changes) => { entries.set(previous.id, { ...previous, ...changes }); }),
    issue: vi.fn(async (kind, value, previous) => { issues.set("issue", { kind, new_info: value, old_entry_id: previous?.id ?? null }); return "issue"; }),
    readIssue: vi.fn(async (id) => issues.get(id) ?? null),
  };
  return { store, entries, issues };
}
const decision = (kind: DecisionKind): Decision => ({ index: 0, type: kind, kind, target_id: ["update", "ignore", "conflict"].includes(kind) ? old.id : null, changes: kind === "update" ? { info_value: "50" } : {}, reason: "", match: "" });

describe("verified guidance-card decisions", () => {
  it("creates full information and verifies the saved row", async () => {
    const { store, entries } = setup();
    const r = await executeDecision(decision("create"), item, [], store);
    expect(r.status).toBe("success"); expect(r.verified).toBe(true);
    expect(entries.get("new")).toEqual({ ...item, id: "new" });
    expect(store.read).toHaveBeenCalledWith("new");
  });
  it("updates the existing information without making a duplicate", async () => {
    const { store, entries } = setup();
    const r = await executeDecision(decision("update"), item, [old], store);
    expect(r.verified).toBe(true); expect(entries.get(old.id)?.info_value).toBe("50");
    expect(entries.size).toBe(1); expect(store.create).not.toHaveBeenCalled();
  });
  it("ignores a duplicate and verifies the unchanged old row", async () => {
    const { store, entries } = setup();
    const r = await executeDecision(decision("ignore"), item, [old], store);
    expect(r.verified).toBe(true); expect(entries.get(old.id)?.info_value).toBe("40");
    expect(store.create).not.toHaveBeenCalled(); expect(store.update).not.toHaveBeenCalled();
  });
  it("persists and reads back a conflict without modifying old information", async () => {
    const { store, entries, issues } = setup();
    const r = await executeDecision(decision("conflict"), item, [old], store);
    expect(r.verified).toBe(true); expect(issues.get("issue")?.kind).toBe("conflict");
    expect(entries.get(old.id)?.info_value).toBe("40"); expect(store.update).not.toHaveBeenCalled();
  });
  it("persists and verifies an unresolved review request", async () => {
    const { store, issues } = setup();
    const r = await executeDecision(decision("review"), item, [], store);
    expect(r.verified).toBe(true); expect(issues.get("issue")?.kind).toBe("review");
    expect(store.create).not.toHaveBeenCalled();
  });
  it("never reports a write as successful when read-back differs", async () => {
    const { store } = setup();
    store.read = vi.fn(async () => ({ ...item, id: "new", info_value: "wrong" }));
    const r = await executeDecision(decision("create"), item, [], store);
    expect(r.status).toBe("partial"); expect(r.verified).toBe(false);
  });
  it("stops before writing when the matched old record changed", async () => {
    const { store, entries } = setup();
    entries.set(old.id, { ...old, info_value: "60" });
    const r = await executeDecision(decision("update"), item, [old], store);
    expect(r.status).toBe("stopped"); expect(store.update).not.toHaveBeenCalled();
  });
  it("updates by bare id or unambiguous name and preserves every immutable identifier", async () => {
    for (const target of ["cairo", "info_cairo", "شحن القاهرة"]) {
      const { store, entries } = setup();
      const d = { ...decision("update"), target_id: target, changes: { info_value: "50", info_id: "replacement", section_id: "replacement_section" } };
      const r = await executeDecision(d, item, [old], store);
      expect(r.verified).toBe(true);
      expect(entries.get(old.id)).toMatchObject({ id: old.id, info_id: old.info_id, section_id: old.section_id, info_value: "50" });
    }
  });
  it("keeps the reprocessed origin active after it is itself updated", async () => {
    const { store, entries } = setup();
    const result = await executeDecision(decision("update"), item, [old], store);
    await reconcileOriginStatus([result], old.id, store);
    expect(entries.get(old.id)).toMatchObject({ status: "active", info_value: "50" });
  });
  it("deactivates the origin after a verified new replacement is created", async () => {
    const { store, entries } = setup();
    const result = await executeDecision(decision("create"), item, [], store);
    await reconcileOriginStatus([result], old.id, store);
    expect(entries.get(old.id)?.status).toBe("inactive");
    expect(entries.get("new")?.status).toBe("active");
  });
  it("deactivates the origin only after another information update is verified", async () => {
    const { store, entries } = setup();
    const other = { ...old, id: "other", info_id: "other_info", info_name: "معلومة أخرى" };
    entries.set(other.id, other);
    const result = await executeDecision({ ...decision("update"), target_id: other.id }, item, [other], store);
    await reconcileOriginStatus([result], old.id, store);
    expect(entries.get(old.id)?.status).toBe("inactive");
    expect(entries.get(other.id)?.info_value).toBe("50");
  });
  it("does not change the origin when execution was not verified", async () => {
    const { store, entries } = setup();
    const result = await executeDecision(decision("review"), item, [], store);
    await reconcileOriginStatus([result], old.id, store);
    expect(entries.get(old.id)?.status).toBe("active");
  });
});