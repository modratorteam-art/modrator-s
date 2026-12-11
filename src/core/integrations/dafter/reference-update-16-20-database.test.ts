import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const WS_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WS_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
type Row = {
  workspace_id: string;
  section: string;
  item_number: number;
  title: string;
  ours: string;
  other: string;
  external_requirements: string;
  other_app_requests: string;
  status: string | null;
};

let db: PGlite;
let original: Row[];
let sql: string;

beforeAll(async () => {
  db = new PGlite();
  sql = await readFile(
    resolve(process.cwd(), "supabase/migrations/20261211114615_16d02ef9-d703-4bf5-a102-8455238ab284.sql"),
    "utf8",
  );
  await db.exec(`
    CREATE TYPE public.data_transfer_reference_status AS ENUM (
      'complete_ready_for_testing','tested_ready_for_work','incomplete','errors','external_information_needed'
    );
    CREATE TABLE public.data_transfer_reference_items (
      workspace_id uuid, section text, item_number integer, title text,
      ours text NOT NULL DEFAULT '', other text NOT NULL DEFAULT '',
      external_requirements text NOT NULL DEFAULT '', other_app_requests text NOT NULL DEFAULT '',
      status public.data_transfer_reference_status,
      UNIQUE(workspace_id, section, item_number)
    );
  `);
  for (const workspace of [WS_A, WS_B]) {
    for (const section of ["ours", "exact_match"]) {
      for (let itemNumber = 15; itemNumber <= 21; itemNumber++) {
        await db.query(
          "INSERT INTO public.data_transfer_reference_items VALUES($1,$2,$3,$4,$5,$6,$7,$8,'incomplete')",
          [
            workspace,
            section,
            itemNumber,
            `title-${itemNumber}`,
            `original-ours-${workspace}-${itemNumber}`,
            `original-other-${workspace}-${itemNumber}`,
            `original-external-${workspace}-${itemNumber}`,
            `original-request-${workspace}-${itemNumber}`,
          ],
        );
      }
    }
  }
  original = (await db.query<Row>(
    "SELECT * FROM public.data_transfer_reference_items ORDER BY workspace_id,section,item_number",
  )).rows;
  await db.exec(sql);
}, 30000);

afterAll(async () => { await db?.close(); });

describe("reference update scoped to ours items 16–20", () => {
  it("sets tested internal readiness for every existing workspace", async () => {
    const rows = (await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items WHERE section='ours' AND item_number BETWEEN 16 AND 20",
    )).rows;
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row.status).toBe("tested_ready_for_work");
      expect(row.ours).toContain("[reference-audit-16-20-v1]");
    }
  });

  it("leaves every other section and item unchanged", async () => {
    const rows = (await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items WHERE section<>'ours' OR item_number NOT BETWEEN 16 AND 20 ORDER BY workspace_id,section,item_number",
    )).rows;
    expect(rows).toEqual(original.filter((row) =>
      row.section !== "ours" || row.item_number < 16 || row.item_number > 20
    ));
  });

  it("retains original evidence without moving information between workspaces", async () => {
    const rows = (await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items WHERE section='ours' AND item_number BETWEEN 16 AND 20",
    )).rows;
    for (const row of rows) {
      const old = original.find((value) =>
        value.workspace_id === row.workspace_id && value.section === row.section && value.item_number === row.item_number
      );
      if (!old) throw new Error("original row missing");
      expect(row.title).toBe(old.title);
      expect(row.other).toBe(old.other);
      for (const field of ["ours", "external_requirements", "other_app_requests"] as const) {
        expect(row[field]).toContain(old[field]);
        expect(row[field]).not.toContain(row.workspace_id === WS_A ? WS_B : WS_A);
      }
    }
  });

  it("is idempotent and preserves subsequent merchant edits", async () => {
    await db.query(
      "UPDATE public.data_transfer_reference_items SET other_app_requests=other_app_requests || $1 WHERE workspace_id=$2 AND section='ours' AND item_number=20",
      ["\nmerchant-addendum", WS_A],
    );
    const before = (await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items ORDER BY workspace_id,section,item_number",
    )).rows;
    await db.exec(sql);
    expect((await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items ORDER BY workspace_id,section,item_number",
    )).rows).toEqual(before);
  });
});
