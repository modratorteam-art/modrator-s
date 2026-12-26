import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const WORKSPACE_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const WORKSPACE_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OWNER_A = "11111111-1111-4111-8111-111111111111";
const OWNER_B = "22222222-2222-4222-8222-222222222222";
const ORDER_A = "aaaaaaaa-0000-4000-8000-000000000001";
const ORDER_B = "bbbbbbbb-0000-4000-8000-000000000002";
const INSTALL_A = "aaaaaaaa-0000-4000-8000-000000000010";
const HASH_A = "a".repeat(64);

let db: PGlite;

async function applyUpdate(orderId: string, hash: string) {
  return db.query(
    `select public.apply_dafter_order_status_update_v2(
      $1::uuid, 'delivered', 'delivered', 42.50, now(), $2, '{"event_type":"order.status_changed"}'::jsonb
    ) as result`,
    [orderId, hash],
  );
}

describe("Dafter queue and order-update database functions", () => {
  beforeEach(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create type public.order_status as enum ('pending','confirmed','review','deferred','shipped','delivered','partially_delivered','partially_returned','returned','cancelled');
      create type public.workspace_role as enum ('owner','admin','member');
      create table public.workspaces(id uuid primary key, owner_id uuid not null);
      create table public.orders(
        id uuid primary key,
        workspace_id uuid not null references public.workspaces(id),
        status public.order_status not null,
        dafter_status text,
        collected_amount numeric,
        dafter_occurred_at timestamptz,
        status_source text,
        status_updated_at timestamptz,
        total numeric, subtotal numeric, shipping_amount numeric, recipient_name text, phone text,
        shipping_address text, shipping_city text, notes text,
        last_sync_status text, last_sync_app text, last_sync_at timestamptz, last_sync_error text
      );
      create table public.oauth_connections(
        id uuid primary key,
        user_id uuid not null,
        provider text not null,
        status text not null
      );
      create table public.dafter_workspace_installations(
        id uuid primary key,
        workspace_id uuid not null,
        user_id uuid not null,
        status text not null
      );
      create table public.dafter_inbound_events(
        id uuid primary key default gen_random_uuid(),
        order_id uuid,
        workspace_id uuid,
        installation_id uuid,
        event_type text not null,
        status text,
        dafter_status text,
        collected_amount numeric,
        occurred_at timestamptz,
        payload_hash text,
        payload jsonb,
        received_at timestamptz default now(), event_id uuid, idempotency_key text
      );
      create table public.order_items(
        id uuid primary key default gen_random_uuid(), order_id uuid, workspace_id uuid, item_id uuid,
        variant_id uuid, quantity integer, unit_price numeric, unit_cost numeric, item_name text
      );
      create table public.dafter_item_mappings(
        id uuid primary key default gen_random_uuid(), workspace_id uuid, modrator_item_id uuid,
        modrator_variant_id uuid, dafter_product_id text, dafter_variant_id text
      );
      create function public.has_workspace_role(_ws uuid,_user uuid,_roles public.workspace_role[])
      returns boolean language sql stable as $$ select exists(select 1 from public.workspaces w where w.id=_ws and w.owner_id=_user and 'owner'::public.workspace_role=any(_roles)) $$;

    `);
    const migrationPath = resolve(
      process.cwd(),
      "supabase/migrations/20261210170000_dafter_worker_and_order_update.sql",
    );
    await db.exec(await readFile(migrationPath, "utf8"));
    await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations/20261226060000_dafter_bidirectional_sync_v2.sql"), "utf8"));
    await db.query("insert into public.workspaces(id,owner_id) values ($1,$2),($3,$4)", [
      WORKSPACE_A,
      OWNER_A,
      WORKSPACE_B,
      OWNER_B,
    ]);
    await db.query(
      "insert into public.orders(id,workspace_id,status) values ($1,$2,'pending'),($3,$4,'pending')",
      [ORDER_A, WORKSPACE_A, ORDER_B, WORKSPACE_B],
    );
  });

  afterEach(async () => db.close());

  it("claims a pending event once and locks it against a competing worker", async () => {
    await db.query(
      `insert into public.dafter_outbox_events(workspace_id,order_id,event_type,status)
       values ($1,$2,'order.created','pending')`,
      [WORKSPACE_A, ORDER_A],
    );
    const first = await db.query<{ id: string; attempts: number; locked_until: string | null }>(
      "select id,attempts,locked_until from public.claim_dafter_outbox_batch_v2(10,300)",
    );
    expect(first.rows).toHaveLength(1);
    expect(first.rows[0]?.attempts).toBe(1);
    expect(first.rows[0]?.locked_until).not.toBeNull();

    const competing = await db.query("select id from public.claim_dafter_outbox_batch_v2(10,300)");
    expect(competing.rows).toHaveLength(0);
  });

  it("settles failed attempts with backoff and reclaims only after the retry becomes due", async () => {
    const created = await db.query<{ id: string }>(
      `insert into public.dafter_outbox_events(workspace_id,order_id,event_type,status)
       values ($1,$2,'order.created','pending') returning id`,
      [WORKSPACE_A, ORDER_A],
    );
    const id = created.rows[0]!.id;
    await db.query("select * from public.claim_dafter_outbox_batch_v2(1,300)");
    const settled = await db.query<{ value: boolean }>(
      "select public.settle_dafter_outbox_event_v2($1,'failed','temporary error',503,600) as value",
      [id],
    );
    expect(settled.rows[0]?.value).toBe(true);
    const delayed = await db.query<{
      status: string;
      next_attempt_at: string;
      locked_until: string | null;
    }>(
      "select status,next_attempt_at,locked_until from public.dafter_outbox_events where id=$1 limit 1",
      [id],
    );
    expect(delayed.rows[0]?.status).toBe("failed");
    expect(delayed.rows[0]?.locked_until).toBeNull();

    const notDue = await db.query("select id from public.claim_dafter_outbox_batch_v2(1,300)");
    expect(notDue.rows).toHaveLength(0);
    await db.query("update public.dafter_outbox_events set next_attempt_at=now() where id=$1", [
      id,
    ]);
    const retried = await db.query<{ id: string; attempts: number }>(
      "select id,attempts from public.claim_dafter_outbox_batch_v2(1,300)",
    );
    expect(retried.rows).toEqual([{ id, attempts: 2 }]);
  });

  it("never claims an event quarantined at infinity", async () => {
    await db.query(
      `insert into public.dafter_outbox_events(
        workspace_id,order_id,event_type,status,attempts,next_attempt_at,last_error
       ) values ($1,$2,'order.created','failed',8,'infinity','Quarantined (DLQ): permanent rejection')`,
      [WORKSPACE_A, ORDER_A],
    );
    const claimed = await db.query("select id from public.claim_dafter_outbox_batch_v2(10,300)");
    expect(claimed.rows).toHaveLength(0);
    const stored = await db.query<{ attempts: number; last_error: string }>(
      "select attempts,last_error from public.dafter_outbox_events where workspace_id=$1",
      [WORKSPACE_A],
    );
    expect(stored.rows[0]).toEqual({
      attempts: 8,
      last_error: "Quarantined (DLQ): permanent rejection",
    });
  });

  it("updates an order and records workspace and installation in one atomic RPC", async () => {
    await db.query(
      "insert into public.dafter_workspace_installations(id,workspace_id,user_id,status) values ($1,$2,$3,'active')",
      [INSTALL_A, WORKSPACE_A, OWNER_A],
    );
    await db.query(
      "insert into public.oauth_connections(id,user_id,provider,status) values (gen_random_uuid(),$1,'dafter','connected')",
      [OWNER_A],
    );
    const applied = (await applyUpdate(ORDER_A, HASH_A)) as {
      rows: Array<{ result: Record<string, unknown> }>;
    };
    expect(applied.rows[0]?.result).toMatchObject({
      accepted: true,
      duplicate: false,
      order_id: ORDER_A,
      workspace_id: WORKSPACE_A,
      installation_id: INSTALL_A,
    });
    const order = await db.query<{ status: string; status_source: string }>(
      "select status,status_source from public.orders where id=$1 limit 1",
      [ORDER_A],
    );
    expect(order.rows[0]).toEqual({ status: "delivered", status_source: "dafter" });
    const events = await db.query<{ workspace_id: string; installation_id: string }>(
      "select workspace_id,installation_id from public.dafter_inbound_events where payload_hash=$1 limit 2",
      [HASH_A],
    );
    expect(events.rows).toEqual([{ workspace_id: WORKSPACE_A, installation_id: INSTALL_A }]);
  });

  it("deduplicates the same signed payload without applying it twice", async () => {
    await db.query(
      "insert into public.dafter_workspace_installations(id,workspace_id,user_id,status) values ($1,$2,$3,'active')",
      [INSTALL_A, WORKSPACE_A, OWNER_A],
    );
    await db.query(
      "insert into public.oauth_connections(id,user_id,provider,status) values (gen_random_uuid(),$1,'dafter','connected')",
      [OWNER_A],
    );
    await applyUpdate(ORDER_A, HASH_A);
    const duplicate = (await applyUpdate(ORDER_A, HASH_A)) as {
      rows: Array<{ result: Record<string, unknown> }>;
    };
    expect(duplicate.rows[0]?.result).toMatchObject({ accepted: true, duplicate: true });
    const count = await db.query<{ count: number }>(
      "select count(*)::int as count from public.dafter_inbound_events where payload_hash=$1",
      [HASH_A],
    );
    expect(count.rows[0]?.count).toBe(1);
  });


  it("applies v3 partial fields in the worker test schema while leaving retry/DLQ behavior unchanged", async () => {
    await db.query(
      "insert into public.dafter_workspace_installations(id,workspace_id,user_id,status) values ($1,$2,$3,'active')",
      [INSTALL_A, WORKSPACE_A, OWNER_A],
    );
    await db.query(
      "insert into public.oauth_connections(id,user_id,provider,status) values (gen_random_uuid(),$1,'dafter','connected')",
      [OWNER_A],
    );
    await db.query("update public.orders set status='returned',status_updated_at=null,total=42,subtotal=32,shipping_amount=10,recipient_name='قديم',notes='قديم' where id=$1", [ORDER_A]);
    const raw = { event_type: "order.updated", installation_id: INSTALL_A, customer: { name: "جديد" }, notes: "حديث" };
    await db.query(
      "select public.apply_dafter_order_event_v3($1,'redispatch','redispatch',null,'2026-12-12T10:00:00Z',$2,$3::jsonb)",
      [ORDER_A, "c".repeat(64), JSON.stringify(raw)],
    );
    const order = await db.query<{ status: string; total: string; subtotal: string; shipping_amount: string; recipient_name: string; notes: string }>(
      "select status,total,subtotal,shipping_amount,recipient_name,notes from public.orders where id=$1 limit 1", [ORDER_A],
    );
    expect(order.rows[0]).toEqual({ status: "redispatch", total: "42", subtotal: "32", shipping_amount: "10", recipient_name: "جديد", notes: "حديث" });
  });

  it("rejects an order whose workspace has no active Dafter binding", async () => {
    await expect(applyUpdate(ORDER_B, "b".repeat(64))).rejects.toThrow("installation_not_active");
    const order = await db.query<{ status: string }>(
      "select status from public.orders where id=$1 limit 1",
      [ORDER_B],
    );
    expect(order.rows[0]?.status).toBe("pending");
    const eventCount = await db.query<{ count: number }>(
      "select count(*)::int as count from public.dafter_inbound_events where order_id=$1",
      [ORDER_B],
    );
    expect(eventCount.rows[0]?.count).toBe(0);
  });

  it("rejects invalid outbox claim bounds", async () => {
    await expect(
      db.query("select * from public.claim_dafter_outbox_batch_v2(0,300)"),
    ).rejects.toThrow("invalid_outbox_claim_parameters");
    await expect(
      db.query("select * from public.claim_dafter_outbox_batch_v2(1,5)"),
    ).rejects.toThrow("invalid_outbox_claim_parameters");
  });
});
