// Runs the real approval/rollback SQL (knowledge_apply_proposal, knowledge_rollback) in PGlite.
import { describe, it, expect, beforeEach } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { knowledgeDb } from "./sql-harness";

const WS = "11111111-1111-1111-1111-111111111111";
const OTHER_WS = "22222222-2222-2222-2222-222222222222";
const OWNER = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const MEMBER = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
let db: PGlite;

const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0] as T;
const as = (uid: string) => db.query("SELECT set_config('test.uid', $1, false)", [uid]);
const card = async (title: string, description: string, ws = WS) =>
  (await one<{ id: string }>("INSERT INTO guidance_cards (workspace_id, system, title, description) VALUES ($1,'ecommerce',$2,$3) RETURNING id", [ws, title, description])).id;
const propose = async (action: string, type: string, record: string | null, payload: unknown, base: unknown = null) =>
  (await one<{ id: string }>("INSERT INTO knowledge_proposals (workspace_id, system, action_type, target_source_type, target_record_id, proposed_payload, base_snapshot) VALUES ($1,'ecommerce',$2,$3,$4,$5,$6) RETURNING id",
    [WS, action, type, record, JSON.stringify(payload), base == null ? null : JSON.stringify(base)])).id;
/** Approval and rollback run as the signed-in app role, exactly like the server functions call them. */
const asApp = async <T,>(sql: string, params: unknown[]) => {
  await db.exec("SET ROLE authenticated");
  try { return (await db.query<T>(sql, params)).rows[0] as T; } finally { await db.exec("RESET ROLE"); }
};
const approve = async (id: string) => (await asApp<{ r: Record<string, unknown> }>("SELECT knowledge_apply_proposal($1) r", [id])).r;
const rollback = (versionId: string) => asApp("SELECT knowledge_rollback($1)", [versionId]);
const cardRow = (id: string) => one<{ title: string; description: string; status: string }>("SELECT title, description, status FROM guidance_cards WHERE id = $1", [id]);

beforeEach(async () => {
  db = await knowledgeDb();
  await db.query("INSERT INTO workspaces VALUES ($1,'ecommerce'), ($2,'ecommerce')", [WS, OTHER_WS]);
  await db.query("INSERT INTO workspace_members VALUES ($1,$2,'owner'), ($1,$3,'member')", [WS, OWNER, MEMBER]);
  await as(OWNER);
}, 30_000);

describe("knowledge approval SQL", () => {
  it("merge: the target absorbs the content and the other cards are archived, each with its own version", async () => {
    const a = await card("سؤال عن الشحن", "الشحن 3 أيام"), b = await card("مدة التوصيل", "التوصيل 3 أيام");
    const r = await approve(await propose("merge", "guidance", a, { description: "الشحن والتوصيل خلال 3 أيام", merge_ids: [b] }));
    expect(r["status"]).toBe("approved");
    expect(await cardRow(a)).toMatchObject({ description: "الشحن والتوصيل خلال 3 أيام", status: "active" });
    expect((await cardRow(b)).status).toBe("archived");
    expect((await one<{ n: number }>("SELECT count(*)::int n FROM knowledge_source_versions")).n).toBe(2);
  });

  it("split: every part becomes a new active card and the original is archived", async () => {
    const a = await card("الشحن والاسترجاع", "الشحن 3 أيام والاسترجاع 14 يوم");
    const r = await approve(await propose("split", "guidance", a, { parts: [{ title: "الشحن", description: "3 أيام" }, { title: "الاسترجاع", description: "14 يوم" }] }));
    const created = r["created"] as string[];
    expect(created).toHaveLength(2);
    expect(await cardRow(created[0]!)).toMatchObject({ title: "الشحن", description: "3 أيام", status: "active" });
    expect(await cardRow(created[1]!)).toMatchObject({ title: "الاسترجاع", status: "active" });
    expect((await cardRow(a)).status).toBe("archived");
  });

  it("merge without another card and split with fewer than two parts are refused, nothing changes", async () => {
    const a = await card("بطاقة", "نص");
    await expect(approve(await propose("merge", "guidance", a, { description: "x", merge_ids: [] }))).rejects.toThrow("الدمج يحتاج");
    await expect(approve(await propose("split", "guidance", a, { parts: [{ title: "واحد" }] }))).rejects.toThrow("التقسيم يحتاج");
    expect(await cardRow(a)).toMatchObject({ description: "نص", status: "active" });
  });

  it("schema_change create adds a data field with a generated key", async () => {
    const r = await approve(await propose("schema_change", "field", null, { scope: "item", label: "الخامة", data_type: "text", description: "نوع القماش" }));
    const f = await one<{ scope: string; label: string; field_key: string; active: boolean }>("SELECT scope, label, field_key, active FROM data_fields WHERE id = $1", [r["record_id"]]);
    expect(f).toMatchObject({ scope: "item", label: "الخامة", active: true });
    expect(f.field_key).toMatch(/^f_[a-z0-9]+$/);
  });

  it("schema_change update renames a field but never changes its scope", async () => {
    const id = (await one<{ id: string }>("INSERT INTO data_fields (workspace_id, system, scope, field_key, label) VALUES ($1,'ecommerce','item','f_abc123','اللون') RETURNING id", [WS])).id;
    await approve(await propose("schema_change", "field", id, { label: "اللون المتاح", scope: "order" }, { label: "اللون" }));
    expect(await one("SELECT label, scope FROM data_fields WHERE id = $1", [id])).toEqual({ label: "اللون المتاح", scope: "item" });
  });

  it("a proposal whose base changed since it was made becomes a conflict and changes nothing", async () => {
    const a = await card("الشحن", "قديم");
    await db.query("UPDATE guidance_cards SET description = 'عدّله المالك' WHERE id = $1", [a]);
    const id = await propose("update", "guidance", a, { description: "جديد" }, { description: "قديم" });
    expect((await approve(id))["status"]).toBe("conflict");
    expect((await cardRow(a)).description).toBe("عدّله المالك");
    expect((await one<{ status: string }>("SELECT status FROM knowledge_proposals WHERE id = $1", [id])).status).toBe("conflict");
  });

  it("only the owner/admin of the proposal's own store can approve or roll back", async () => {
    const a = await card("الشحن", "قديم");
    const id = await propose("update", "guidance", a, { description: "جديد" });
    await as(MEMBER);
    await expect(approve(id)).rejects.toThrow("لمالك المتجر أو المدير فقط");
    await as(OWNER);
    await approve(id);
    const v = await one<{ id: string }>("SELECT id FROM knowledge_source_versions");
    await as(MEMBER);
    await expect(rollback(v.id)).rejects.toThrow("لمالك المتجر أو المدير فقط");
    expect((await cardRow(a)).description).toBe("جديد");
  });

  it("rollback after an approved update restores the previous content and records a new version", async () => {
    const a = await card("الشحن", "قديم");
    await approve(await propose("update", "guidance", a, { description: "جديد" }, { description: "قديم" }));
    const v = await one<{ id: string }>("SELECT id FROM knowledge_source_versions");
    await rollback(v.id);
    expect((await cardRow(a)).description).toBe("قديم");
    expect((await one<{ n: number }>("SELECT count(*)::int n FROM knowledge_source_versions")).n).toBe(2);
  });

  it("rollback after a split re-activates the original and archives a created part", async () => {
    const a = await card("الشحن والاسترجاع", "نص مركب");
    const r = await approve(await propose("split", "guidance", a, { parts: [{ title: "الشحن" }, { title: "الاسترجاع" }] }));
    const part = (r["created"] as string[])[0]!;
    const vOrig = await one<{ id: string }>("SELECT v.id FROM knowledge_source_versions v JOIN knowledge_sources s ON s.id = v.source_id WHERE s.record_id = $1", [a]);
    const vPart = await one<{ id: string }>("SELECT v.id FROM knowledge_source_versions v JOIN knowledge_sources s ON s.id = v.source_id WHERE s.record_id = $1", [part]);
    await rollback(vOrig.id);
    await rollback(vPart.id);
    expect(await cardRow(a)).toMatchObject({ description: "نص مركب", status: "active" });
    expect((await cardRow(part)).status).toBe("archived");
  });
});

describe("catalog proposals SQL", () => {
  const item = async (ws = WS) => (await one<{ id: string }>("INSERT INTO catalog_items (workspace_id, system, name) VALUES ($1,'ecommerce','شنطة باسوورد') RETURNING id", [ws])).id;
  it("approving a variant price update changes the real option price", async () => {
    const i = await item();
    const v = (await one<{ id: string }>("INSERT INTO item_variants (workspace_id, system, item_id, name, price) VALUES ($1,'ecommerce',$2,'جملة',120) RETURNING id", [WS, i])).id;
    expect((await approve(await propose("update", "variant", v, { price: 130 })))["status"]).toBe("approved");
    expect(Number((await one<{ price: string }>("SELECT price FROM item_variants WHERE id = $1", [v])).price)).toBe(130);
  });
  it("approving a new product creates it; a new variant on another store's product is refused", async () => {
    const r = await approve(await propose("create", "item", null, { name: "شنطة جديدة", price: 300 }));
    expect((await one<{ name: string }>("SELECT name FROM catalog_items WHERE id = $1", [r["record_id"]])).name).toBe("شنطة جديدة");
    const foreign = await item(OTHER_WS);
    await expect(approve(await propose("create", "variant", null, { name: "قطاعي", price: 200, item_id: foreign }))).rejects.toThrow();
  });
  it("deprecating a product archives it", async () => {
    const i = await item();
    await approve(await propose("deprecate", "item", i, {}));
    expect((await one<{ status: string }>("SELECT status FROM catalog_items WHERE id = $1", [i])).status).toBe("archived");
  });
});
