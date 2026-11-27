import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const db = new PGlite();
const workspace = "00000000-0000-0000-0000-000000000001";
async function insert(name: string, id = "", section = "sec_test") {
  const result = await db.query<{ subsection_id: string }>(
    "INSERT INTO public.merge_info_entries (workspace_id, system, section_id, subsection_name, subsection_id) VALUES ($1, 'ecommerce', $2, $3, $4) RETURNING subsection_id",
    [workspace, section, name, id],
  );
  const row = result.rows[0];
  if (!row) throw new Error("Missing saved row");
  return row.subsection_id;
}

beforeAll(async () => {
  await db.exec(`CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE TABLE public.merge_info_entries (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system text NOT NULL,
      section_id text NOT NULL, subsection_name text NOT NULL DEFAULT '', subsection_id text NOT NULL DEFAULT '',
      info_value text NOT NULL DEFAULT 'محتوى محفوظ', created_at timestamptz NOT NULL DEFAULT now()
    );`);
  await insert("تحيات", "sub_existing", "sec_legacy");
  await insert("تحيات", "", "sec_legacy");
  await insert("جديد", "", "sec_legacy");
  const sql = await readFile("supabase/migrations/20261127125004_209d3c32-1fa1-4f9b-88ca-e83c04bbaaad.sql", "utf8");
  await db.exec(sql);
});
afterAll(async () => { await db.close(); });

describe("database subsection identifier enforcement", () => {
  it("backfills legacy rows using a known id without changing content", async () => {
    const result = await db.query<{ subsection_id: string; info_value: string }>("SELECT subsection_id, info_value FROM public.merge_info_entries WHERE subsection_name = 'تحيات'");
    expect(result.rows).toHaveLength(2);
    for (const row of result.rows) expect(row).toEqual({ subsection_id: "sub_existing", info_value: "محتوى محفوظ" });
    const missing = await db.query<{ count: number }>("SELECT count(*)::integer AS count FROM public.merge_info_entries WHERE btrim(subsection_name) <> '' AND btrim(subsection_id) = ''");
    expect(missing.rows[0]?.count).toBe(0);
  });
  it("generates ids for named inserts", async () => {
    expect(await insert("تحيات")).toMatch(/^sub_[a-f0-9]{8}$/);
  });
  it("reuses the same name within the same section", async () => {
    const first = await insert("متابعة");
    expect(await insert("متابعة", "sub_different")).toBe(first);
  });
  it("keeps sibling identifiers distinct", async () => {
    const first = await insert("شحن");
    expect(await insert("استرجاع", first)).not.toBe(first);
  });
  it("does not borrow another section's identifier", async () => {
    const first = await insert("قسم مستقل", "", "sec_one");
    expect(await insert("قسم مستقل", "", "sec_two")).not.toBe(first);
  });
  it("clears ids when a subsection is removed", async () => {
    const result = await db.query<{ subsection_id: string }>("UPDATE public.merge_info_entries SET subsection_name = '' WHERE subsection_name = 'شحن' RETURNING subsection_id");
    expect(result.rows[0]?.subsection_id).toBe("");
  });
});