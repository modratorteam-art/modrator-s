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
    resolve(process.cwd(), "supabase/migrations/20261211143541_3557e3c0-4543-42cb-8652-c2d90ac553b1.sql"),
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
    for (const section of ["ours", "non_matching", "exact_match"]) {
      for (let itemNumber = 1; itemNumber <= 6; itemNumber++) {
        await db.query(
          "INSERT INTO public.data_transfer_reference_items VALUES($1,$2,$3,$4,$5,$6,$7,$8,'incomplete')",
          [
            workspace,
            section,
            itemNumber,
            `title-${itemNumber}`,
            `original-ours-${workspace}-${section}-${itemNumber}`,
            `original-other-${workspace}-${section}-${itemNumber}`,
            `original-external-${workspace}-${section}-${itemNumber}`,
            `original-request-${workspace}-${section}-${itemNumber}`,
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

describe("reference update scoped to non-matching items 1–5", () => {
  it("sets the approved readiness status for every existing workspace", async () => {
    const rows = (await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items WHERE section='non_matching' AND item_number BETWEEN 1 AND 5",
    )).rows;
    expect(rows).toHaveLength(10);
    for (const row of rows) {
      expect(row.status).toBe(row.item_number === 4 ? "incomplete" : "tested_ready_for_work");
      expect(row.ours).toContain("[reference-audit-non-matching-1-5-v1]");
    }
  });

  it("leaves every other section and item unchanged", async () => {
    const rows = (await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items WHERE section<>'non_matching' OR item_number NOT BETWEEN 1 AND 5 ORDER BY workspace_id,section,item_number",
    )).rows;
    expect(rows).toEqual(original.filter((row) =>
      row.section !== "non_matching" || row.item_number < 1 || row.item_number > 5
    ));
  });

  it("retains original evidence without moving information between workspaces", async () => {
    const rows = (await db.query<Row>(
      "SELECT * FROM public.data_transfer_reference_items WHERE section='non_matching' AND item_number BETWEEN 1 AND 5",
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
      "UPDATE public.data_transfer_reference_items SET other_app_requests=other_app_requests || $1 WHERE workspace_id=$2 AND section='non_matching' AND item_number=5",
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
