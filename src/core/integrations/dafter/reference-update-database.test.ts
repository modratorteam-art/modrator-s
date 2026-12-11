import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const WS_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WS_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const USER_A = "11111111-1111-4111-8111-111111111111";
type Row = { workspace_id: string; section: string; item_number: number; title: string; ours: string; other: string; external_requirements: string; other_app_requests: string; status: string | null };
let db: PGlite;
let original: Row[];
let sql: string;

beforeAll(async () => {
  db = new PGlite();
  sql = await readFile(resolve(process.cwd(), "supabase/migrations/20261211033737_484d8760-5b11-414c-bfd6-f06ac9529681.sql"), "utf8");
  await db.exec(`
    CREATE ROLE authenticated;
    CREATE TYPE public.data_transfer_reference_status AS ENUM ('complete_ready_for_testing','tested_ready_for_work','incomplete','errors','external_information_needed');
    CREATE TABLE public.data_transfer_reference_items (
      workspace_id uuid, section text, item_number integer, title text,
      ours text NOT NULL DEFAULT '', other text NOT NULL DEFAULT '',
      external_requirements text NOT NULL DEFAULT '', other_app_requests text NOT NULL DEFAULT '',
      status public.data_transfer_reference_status,
      UNIQUE(workspace_id, section, item_number)
    );
    GRANT SELECT, UPDATE ON public.data_transfer_reference_items TO authenticated;
    ALTER TABLE public.data_transfer_reference_items ENABLE ROW LEVEL SECURITY;
    CREATE TABLE public.workspace_members(workspace_id uuid,user_id uuid);
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.user',true),'')::uuid $$;
    CREATE FUNCTION public.is_workspace_member(ws uuid,actor uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=ws AND user_id=actor) $$;
    CREATE POLICY read_workspace ON public.data_transfer_reference_items FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id,auth.uid()));
  `);
  await db.query("INSERT INTO public.workspace_members VALUES($1,$2)", [WS_A, USER_A]);
  for (const workspace of [WS_A, WS_B]) {
    for (const section of ["ours", "exact_match"]) {
      for (let n = 10; n <= 16; n++) {
        await db.query("INSERT INTO public.data_transfer_reference_items VALUES($1,$2,$3,$4,$5,$6,$7,$8,'incomplete')", [workspace, section, n, `title-${n}`, `original-ours-${workspace}-${n}`, `original-other-${workspace}-${n}`, `original-external-${workspace}-${n}`, `original-request-${workspace}-${n}`]);
      }
    }
  }
  original = (await db.query<Row>("SELECT * FROM public.data_transfer_reference_items ORDER BY workspace_id,section,item_number")).rows;
  await db.exec(sql);
}, 30000);
afterAll(async () => { await db?.close(); });

describe("reference update scoped to ours items 11–15", () => {
  it("sets the approved internal readiness states for all existing workspaces", async () => {
    const rows = (await db.query<Row>("SELECT * FROM public.data_transfer_reference_items WHERE section='ours' AND item_number BETWEEN 11 AND 15 ORDER BY workspace_id,item_number")).rows;
    expect(rows).toHaveLength(10);
    for (const row of rows) expect(row.status).toBe(row.item_number === 11 ? "complete_ready_for_testing" : "tested_ready_for_work");
  });
  it("leaves every other section and item unchanged", async () => {
    const rows = (await db.query<Row>("SELECT * FROM public.data_transfer_reference_items WHERE section<>'ours' OR item_number NOT BETWEEN 11 AND 15 ORDER BY workspace_id,section,item_number")).rows;
    expect(rows).toEqual(original.filter(row => row.section !== "ours" || row.item_number < 11 || row.item_number > 15));
  });
  it("retains every original field and title without moving information between workspaces", async () => {
    const rows = (await db.query<Row>("SELECT * FROM public.data_transfer_reference_items WHERE section='ours' AND item_number BETWEEN 11 AND 15")).rows;
    for (const row of rows) {
      const old = original.find(value => value.workspace_id === row.workspace_id && value.section === row.section && value.item_number === row.item_number);
      expect(old).toBeDefined();
      if (!old) throw new Error("original row missing");
      expect(row.title).toBe(old.title);
      for (const field of ["ours", "other", "external_requirements", "other_app_requests"] as const) {
        expect(row[field]).toContain(old[field]);
        expect(row[field]).not.toContain(row.workspace_id === WS_A ? WS_B : WS_A);
      }
    }
  });
  it("is idempotent without duplicating evidence or losing subsequent merchant edits", async () => {
    await db.query("UPDATE public.data_transfer_reference_items SET other_app_requests=other_app_requests || $1 WHERE workspace_id=$2 AND section='ours' AND item_number=11", ["\nmerchant-addendum", WS_A]);
    const before = (await db.query<Row>("SELECT * FROM public.data_transfer_reference_items ORDER BY workspace_id,section,item_number")).rows;
    await db.exec(sql);
    expect((await db.query<Row>("SELECT * FROM public.data_transfer_reference_items ORDER BY workspace_id,section,item_number")).rows).toEqual(before);
  });
  it("keeps reference readback restricted to the signed-in member's workspace", async () => {
    await db.query("SELECT set_config('test.user',$1,false)", [USER_A]);
    await db.exec("SET ROLE authenticated");
    try {
      const rows = (await db.query<Row>("SELECT * FROM public.data_transfer_reference_items WHERE section='ours' AND item_number BETWEEN 11 AND 15 ORDER BY item_number")).rows;
      expect(rows).toHaveLength(5);
      expect(rows.map(row => row.workspace_id)).toEqual(Array(5).fill(WS_A));
      expect((await db.query("SELECT * FROM public.data_transfer_reference_items WHERE workspace_id=$1", [WS_B])).rows).toHaveLength(0);
    } finally { await db.exec("RESET ROLE"); }
  });
  it("does not give ordinary signed-in members reference write access", async () => {
    await db.exec("SET ROLE authenticated");
    try {
      const result = await db.query("UPDATE public.data_transfer_reference_items SET status='errors' WHERE workspace_id=$1 RETURNING item_number", [WS_A]);
      expect(result.rows).toHaveLength(0);
    } finally { await db.exec("RESET ROLE"); }
    expect((await db.query<{ status: string }>("SELECT status FROM public.data_transfer_reference_items WHERE workspace_id=$1 AND section='ours' AND item_number=11", [WS_A])).rows[0]?.status).toBe("complete_ready_for_testing");
  });
});