import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeEach, afterEach, describe, expect, it } from "vitest";
let db: PGlite;
const oldKey = "fixture-old-material-01234567890123456789";
const newKey = "fixture-new-material-01234567890123456789";
const patch = { table: "oauth_connections", idColumn: "id", id: "00000000-0000-4000-8000-000000000001",
  ciphertextColumn: "access_token_ciphertext", ivColumn: "access_token_iv",
  oldCiphertext: "old-box", oldIv: "old-iv", ciphertext: "new-box", iv: "new-iv" };
async function rotate(patches: unknown[] = [patch], expected = oldKey) {
  return db.query<{ rotated: number }>("select public.rotate_platform_vault($1,$2,'ring-box','ring-iv',$3::jsonb) as rotated", [expected, newKey, JSON.stringify(patches)]);
}
beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.dafter_outbox_events(id uuid primary key,status text,locked_until timestamptz,next_attempt_at timestamptz,last_error text,updated_at timestamptz);
    create table public.platform_vault(id integer primary key,master_key text,previous_master_key text,updated_at timestamptz);
    create table public.oauth_connections(id uuid primary key,access_token_ciphertext text,access_token_iv text);
    insert into public.oauth_connections values ('00000000-0000-4000-8000-000000000001','old-box','old-iv');
    insert into public.dafter_outbox_events values ('89adfb57-4b98-4936-b913-eef105b738f3','processing',now()-interval '1 day',now(),null,now());
  `);
  await db.query("insert into public.platform_vault(id,master_key) values (1,$1)", [oldKey]);
  await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations/20261210203514_21f16067-c020-442e-be8a-50c7e5fa8bc2.sql"), "utf8"));
});
afterEach(async () => db.close());
describe("atomic vault commit and outbox repair", () => {
  it("changes the credential and vault key in one committed operation", async () => {
    expect((await rotate()).rows[0]?.rotated).toBe(1);
    const stored = await db.query<{ changed: boolean; ring: boolean }>("select master_key=$1 as changed,retired_keys_ciphertext='ring-box' as ring from public.platform_vault", [newKey]);
    expect(stored.rows[0]).toEqual({ changed: true, ring: true });
    expect((await db.query<{ ciphertext: string }>("select access_token_ciphertext as ciphertext from public.oauth_connections")).rows[0]?.ciphertext).toBe("new-box");
  });
  it("rolls back all earlier patches when a later snapshot changed", async () => {
    await expect(rotate([patch, { ...patch, oldCiphertext: "concurrent-change" }])).rejects.toThrow("vault_rotation_conflict");
    expect((await db.query<{ unchanged: boolean }>("select master_key=$1 as unchanged from public.platform_vault", [oldKey])).rows[0]?.unchanged).toBe(true);
    expect((await db.query<{ ciphertext: string }>("select access_token_ciphertext as ciphertext from public.oauth_connections")).rows[0]?.ciphertext).toBe("old-box");
  });
  it("rejects a rotation based on a stale master key", async () => {
    await expect(rotate([patch], "stale-material-012345678901234567890")).rejects.toThrow("vault_rotation_conflict");
  });
  it("rejects an unapproved table target", async () => {
    await expect(rotate([{ ...patch, table: "orders" }])).rejects.toThrow("invalid_vault_rotation_target");
  });
  it("allows only service-role execution and denies clients vault access", async () => {
    const privileges = await db.query<{ anon: boolean; authenticated: boolean; service: boolean; read: boolean }>(`
      select has_function_privilege('anon','public.rotate_platform_vault(text,text,text,text,jsonb)','EXECUTE') as anon,
      has_function_privilege('authenticated','public.rotate_platform_vault(text,text,text,text,jsonb)','EXECUTE') as authenticated,
      has_function_privilege('service_role','public.rotate_platform_vault(text,text,text,text,jsonb)','EXECUTE') as service,
      has_table_privilege('authenticated','public.platform_vault','SELECT') as read`);
    expect(privileges.rows[0]).toEqual({ anon: false, authenticated: false, service: true, read: false });
  });
  it("quarantines the expired specified event without making it due for resend", async () => {
    const row = await db.query<{ status: string; locked: boolean; due: boolean }>("select status,locked_until is not null as locked,next_attempt_at<=now() as due from public.dafter_outbox_events");
    expect(row.rows[0]).toEqual({ status: "failed", locked: false, due: false });
  });
  it("accepts failed settlement and rejects unsupported statuses", async () => {
    await db.exec("update public.dafter_outbox_events set status='failed'");
    await expect(db.exec("update public.dafter_outbox_events set status='unknown'")).rejects.toThrow();
  });
});
