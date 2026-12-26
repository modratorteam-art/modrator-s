import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADMIN = "11111111-1111-4111-8111-111111111111";
const OWNER = "22222222-2222-4222-8222-222222222222";
const INSTALL = "aaaaaaaa-0000-4000-8000-000000000010";
const ORDER = "aaaaaaaa-0000-4000-8000-000000000001";
const ITEM = "aaaaaaaa-0000-4000-8000-000000000002";
const OTHER_ITEM = "bbbbbbbb-0000-4000-8000-000000000002";
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
    CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.user',true),'')::uuid $$;
    CREATE TYPE public.workspace_role AS ENUM ('owner','admin','member');
    CREATE TYPE public.order_status AS ENUM ('pending','confirmed','shipped','delivered','partially_delivered','returned','cancelled','review','deferred','partially_returned');
    CREATE TABLE public.workspaces(id uuid PRIMARY KEY,owner_id uuid,name text,dafter_merchant_name text,dafter_merchant_phone text);
    CREATE TABLE public.workspace_members(workspace_id uuid,user_id uuid,role public.workspace_role);
    CREATE FUNCTION public.has_workspace_role(_ws uuid,_user uuid,_roles public.workspace_role[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=_ws AND user_id=_user AND role=ANY(_roles)) $$;
    CREATE FUNCTION public.is_workspace_member(_ws uuid,_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$ SELECT EXISTS(SELECT 1 FROM public.workspace_members WHERE workspace_id=_ws AND user_id=_user) $$;
    CREATE TABLE public.catalog_items(id uuid PRIMARY KEY,workspace_id uuid,name text);
    CREATE TABLE public.item_variants(id uuid PRIMARY KEY,item_id uuid,workspace_id uuid);
    CREATE TABLE public.customers(id uuid PRIMARY KEY,workspace_id uuid,name text,phone text,alternate_phone text,governorate text,city text,address text,landmark text);
    CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at=now(); RETURN NEW; END $$;
    CREATE TABLE public.shipping_regions(id uuid PRIMARY KEY,workspace_id uuid,dafter_delivery_zone_id text);
    CREATE TABLE public.orders(id uuid PRIMARY KEY,workspace_id uuid,status public.order_status,status_source text,status_updated_at timestamptz,dafter_status text,collected_amount numeric,dafter_occurred_at timestamptz,
      reference text,total numeric,subtotal numeric,shipping_amount numeric,discount_amount numeric,recipient_name text,phone text,shipping_address text,shipping_city text,delivery_zone_id uuid,customer_id uuid,
      last_sync_status text,last_sync_app text,last_sync_at timestamptz,last_sync_error text,notes text);
    CREATE TABLE public.order_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,workspace_id uuid,item_id uuid,variant_id uuid,quantity integer,unit_price numeric,unit_cost numeric,item_name text,created_at timestamptz DEFAULT now());
    CREATE TABLE public.oauth_connections(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid,provider text,status text);
    CREATE TABLE public.dafter_workspace_installations(id uuid PRIMARY KEY,workspace_id uuid UNIQUE,user_id uuid,status text);
    CREATE TABLE public.dafter_inbound_events(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,workspace_id uuid,installation_id uuid,event_type text,status text,dafter_status text,collected_amount numeric,occurred_at timestamptz,payload_hash text UNIQUE,payload jsonb,received_at timestamptz DEFAULT now(),event_id uuid,idempotency_key text);
    CREATE FUNCTION public.capture_dafter_order_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
      IF TG_OP='UPDATE' AND NEW.status_source='dafter' AND (to_jsonb(NEW)-ARRAY['status','status_source','status_updated_at','dafter_status','collected_amount','dafter_occurred_at','last_sync_status','last_sync_app','last_sync_at','last_sync_error']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','status_source','status_updated_at','dafter_status','collected_amount','dafter_occurred_at','last_sync_status','last_sync_app','last_sync_at','last_sync_error']) THEN RETURN NEW; END IF;
      PERFORM public.enqueue_dafter_order_event(NEW.id,CASE WHEN TG_OP='INSERT' THEN 'order.created' ELSE 'order.updated' END); RETURN NEW; END $$;
  `);
  for (const file of [
    "20261210050000_data_transfer_reference.sql",
    "20261210170000_dafter_worker_and_order_update.sql",
    "20261211012158_8f63cdc0-c9b4-4816-87b2-c7828317696b.sql",
    "20261211012638_1d1363df-41a5-4871-8d12-fe95dc0ddd09.sql",
    "20261211013002_1b91cc33-8e37-4bd6-a2fa-202730181af8.sql",
    "20261211022418_1d696512-bf8b-41a4-9d76-cbf109fd9389.sql",
    "20261211022756_fd076997-5d05-4d58-8265-6f56e10f2be1.sql",
    "20261213222118_f6b26546-fb82-4e43-abcc-06d27dde490b.sql",
    "20261225190000_dafter_sync_rules_and_order_status.sql",
    "20261226060000_dafter_bidirectional_sync_v2.sql",
  ]) await db.exec(await readFile(resolve(process.cwd(), "supabase/migrations", file), "utf8"));
  await db.query("INSERT INTO public.workspaces(id,owner_id,name) VALUES($1,$2,'Store'),($3,$2,'Other')", [WS,OWNER,OTHER]);
  await db.query("INSERT INTO public.workspace_members VALUES($1,$2,'admin'),($1,$3,'owner')", [WS,ADMIN,OWNER]);
  await db.query("INSERT INTO public.catalog_items VALUES($1,$2),($3,$4)", [ITEM,WS,OTHER_ITEM,OTHER]);
  await db.query("INSERT INTO public.dafter_workspace_installations VALUES($1,$2,$3,'active')", [INSTALL,WS,ADMIN]);
  await db.query("INSERT INTO public.oauth_connections(user_id,provider,status) VALUES($1,'dafter','connected')", [ADMIN]);
}, 30000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec("RESET ROLE; DELETE FROM public.dafter_inbound_events; DELETE FROM public.dafter_outbox_events; DELETE FROM public.order_items; DELETE FROM public.orders; DELETE FROM public.dafter_item_mappings;");
});
async function createOrder() {
  await db.exec("BEGIN");
  await db.query("INSERT INTO public.orders(id,workspace_id,status,status_source,total,subtotal,shipping_amount,discount_amount) VALUES($1,$2,'pending','manual',60,50,10,0)",[ORDER,WS]);
  await db.query("INSERT INTO public.order_items(order_id,workspace_id,item_id,quantity,unit_price,unit_cost,item_name) VALUES($1,$2,$3,2,25,10,'حقيبة')",[ORDER,WS,ITEM]);
  await db.exec("COMMIT");
}
async function apply(time: string, hash = "a".repeat(64), install = INSTALL, collected: number | null = 60) {
  return db.query<{ result: Record<string, unknown> }>("SELECT public.apply_dafter_order_status_update_v2($1,'delivered','delivered',$2,$3,$4,$5::jsonb) AS result",[ORDER,collected,time,hash,JSON.stringify({ event_type: "order.status_changed", installation_id: install })]);
}
async function applyPartial(raw: Record<string, unknown>, hash = "d".repeat(64), status: string | null = null, dafterStatus: string | null = null) {
  const payload: Record<string, unknown> = { event_type: "order.updated", installation_id: INSTALL, ...raw };
  return db.query<{ result: Record<string, unknown> }>("SELECT public.apply_dafter_order_event_v3($1,$2,$3,$4,$5,$6,$7::jsonb) AS result", [ORDER, status, dafterStatus, payload["collected_amount"] ?? null, payload["occurred_at"] ?? "2026-12-12T10:00:00Z", hash, JSON.stringify(payload)]);
}
describe("items 6–10 real SQL acceptance", () => {
  it("backfills a current complete snapshot once without rebuilding existing events", async () => {
    await createOrder();
    await db.query("DELETE FROM public.dafter_outbox_events WHERE order_id=$1", [ORDER]);
    const first = await db.query<{ count: number }>("SELECT public.backfill_dafter_order_events($1,100,$2) AS count", [WS, ADMIN]);
    expect(first.rows[0]?.count).toBe(1);
    const original = await db.query("SELECT id,payload FROM public.dafter_outbox_events");
    const second = await db.query<{ count: number }>("SELECT public.backfill_dafter_order_events($1,100,$2) AS count", [WS, ADMIN]);
    expect(second.rows[0]?.count).toBe(0);
    expect((await db.query("SELECT id,payload FROM public.dafter_outbox_events")).rows).toEqual(original.rows);
  });
  it("rejects backfill batches above 500", async () => {
    await expect(db.query("SELECT public.backfill_dafter_order_events($1,501,$2)", [WS, ADMIN])).rejects.toThrow("invalid_backfill_limit");
  });
  it("bounds a backfill batch to the requested number of orders", async () => {
    await createOrder();
    await db.query("INSERT INTO public.orders(id,workspace_id,status,status_source) VALUES($1,$2,'pending','manual')", ["aaaaaaaa-0000-4000-8000-000000000099", WS]);
    await db.query("DELETE FROM public.dafter_outbox_events WHERE workspace_id=$1", [WS]);
    expect((await db.query<{ count: number }>("SELECT public.backfill_dafter_order_events($1,1,$2) AS count", [WS, ADMIN])).rows[0]?.count).toBe(1);
    expect((await db.query("SELECT id FROM public.dafter_outbox_events")).rows).toHaveLength(1);
  });
  it("requires an active authorized installation before queuing old orders", async () => {
    await db.query("UPDATE public.dafter_workspace_installations SET status='pending' WHERE id=$1", [INSTALL]);
    try { await expect(db.query("SELECT public.backfill_dafter_order_events($1,100,$2)", [WS, ADMIN])).rejects.toThrow("installation_not_active"); }
    finally { await db.query("UPDATE public.dafter_workspace_installations SET status='active' WHERE id=$1", [INSTALL]); }
  });
  it("rejects backfill outside the actor's workspace", async () => {
    await expect(db.query("SELECT public.backfill_dafter_order_events($1,100,$2)", [OTHER, ADMIN])).rejects.toThrow("access_denied_workspace_admin_required");
  });
  it("does not backfill Dafter-origin orders", async () => {
    await createOrder(); await apply("2026-12-11T10:00:00Z");
    await db.query("DELETE FROM public.dafter_outbox_events WHERE order_id=$1", [ORDER]);
    expect((await db.query<{ count: number }>("SELECT public.backfill_dafter_order_events($1,100,$2) AS count", [WS, ADMIN])).rows[0]?.count).toBe(0);
  });
  it("allows an admin to save, update and remove an exact product mapping", async () => {
    const sql = "SELECT public.save_dafter_item_mapping($1,$2,NULL,$3,NULL,$4)";
    await db.query(sql, [WS, ITEM, "remote-one", ADMIN]);
    await db.query(sql, [WS, ITEM, "remote-two", ADMIN]);
    expect((await db.query<{ dafter_product_id: string }>("SELECT dafter_product_id FROM public.dafter_item_mappings")).rows).toEqual([{ dafter_product_id: "remote-two" }]);
    await db.query(sql, [WS, ITEM, null, ADMIN]);
    expect((await db.query("SELECT id FROM public.dafter_item_mappings")).rows).toHaveLength(0);
  });
  it("rejects mapping writes outside the actor's workspace", async () => {
    await expect(db.query("SELECT public.save_dafter_item_mapping($1,$2,NULL,'remote',NULL,$3)", [OTHER, OTHER_ITEM, ADMIN])).rejects.toThrow("access_denied_workspace_admin_required");
  });
  it("prevents direct browser calls to privileged mapping and backfill tools", async () => {
    await db.exec("SET ROLE authenticated");
    await expect(db.query("SELECT public.backfill_dafter_order_events($1,100,$2)", [WS, ADMIN])).rejects.toThrow("permission denied");
    await expect(db.query("SELECT public.save_dafter_item_mapping($1,$2,NULL,'remote',NULL,$3)", [WS, ITEM, ADMIN])).rejects.toThrow("permission denied");
    await db.exec("RESET ROLE");
  });
  it("freezes each line's name, falling back to the catalog name, so Dafter can create the product", async () => {
    await createOrder();
    const name = () => db.query<{ name: string | null }>("SELECT payload->'order'->'order_items'->0->>'item_name' AS name FROM public.dafter_outbox_events ORDER BY created_at DESC,id LIMIT 1");
    expect((await name()).rows[0]?.name).toBe("حقيبة");
    await db.query("UPDATE public.catalog_items SET name='اسم الكتالوج' WHERE id=$1", [ITEM]);
    await db.query("DELETE FROM public.dafter_outbox_events WHERE order_id=$1", [ORDER]);
    await db.query("UPDATE public.order_items SET item_name='' WHERE order_id=$1", [ORDER]);
    expect((await name()).rows[0]?.name).toBe("اسم الكتالوج");
    await db.query("UPDATE public.catalog_items SET name=NULL WHERE id=$1", [ITEM]);
  });
  it("captures complete lines at transaction commit, not the initial empty order", async () => {
    await createOrder(); const result = await db.query<{ payload: { order: { order_items: { quantity: number }[] }; installation_id: string }; idempotency_key: string }>("SELECT payload,idempotency_key FROM public.dafter_outbox_events ORDER BY created_at");
    expect(result.rows).toHaveLength(1); expect(result.rows[0]?.payload.order.order_items[0]?.quantity).toBe(2); expect(result.rows[0]?.payload.installation_id).toBe(INSTALL); expect(result.rows[0]?.idempotency_key).toMatch(/^modrator:order-event:/);
  });
  it("keeps distinct immutable snapshots across separate edits", async () => {
    await createOrder(); await db.query("UPDATE public.order_items SET quantity=3 WHERE order_id=$1",[ORDER]);
    const result = await db.query<{ qty: number }>("SELECT (payload->'order'->'order_items'->0->>'quantity')::int AS qty FROM public.dafter_outbox_events ORDER BY created_at,id");
    expect(result.rows.map(row => row.qty).sort()).toEqual([2,3]);
  });
  it("preserves an item deletion as a new full snapshot", async () => {
    await createOrder(); await db.query("DELETE FROM public.order_items WHERE order_id=$1",[ORDER]);
    const result = await db.query<{ count: number }>("SELECT jsonb_array_length(payload->'order'->'order_items') AS count FROM public.dafter_outbox_events");
    expect(result.rows.map(row => row.count).sort()).toEqual([0,1]);
  });
  it("uses the admin's active installation for inbound processing", async () => {
    await createOrder(); const result = await apply("2026-12-11T10:00:00Z"); expect(result.rows[0]?.result).toMatchObject({ accepted:true, updated:true, installation_id:INSTALL });
    const orders = await db.query<{ status: string }>("SELECT status FROM public.orders WHERE id=$1",[ORDER]); expect(orders.rows[0]?.status).toBe("delivered");
  });
  it("accepts null collected_amount and records a successful inbound sync", async () => {
    await createOrder();
    const result = await apply("2026-12-11T01:00:00Z", "e".repeat(64), INSTALL, null);
    expect(result.rows[0]?.result).toMatchObject({ updated: true, duplicate: false });
    const order = await db.query("SELECT collected_amount,last_sync_status,last_sync_app FROM public.orders WHERE id=$1", [ORDER]);
    expect(order.rows[0]).toMatchObject({ collected_amount: null, last_sync_status: "update_succeeded", last_sync_app: "Dafter" });
  });
  it("archives an older event without regressing order status or collected money", async () => {
    await createOrder(); await apply("2026-12-11T10:00:00Z"); const stale = await apply("2026-12-11T09:00:00Z","b".repeat(64));
    expect(stale.rows[0]?.result).toMatchObject({ accepted:true,updated:false,reason:"stale_event" });
    const result = await db.query<{ time: string; count: number }>("SELECT status_updated_at::text AS time,(SELECT count(*)::int FROM public.dafter_inbound_events) AS count FROM public.orders WHERE id=$1",[ORDER]);
    expect(result.rows[0]?.time).toContain("10:00:00"); expect(result.rows[0]?.count).toBe(2);
  });
  it("does not overwrite an equal-timestamp update", async () => {
    await createOrder(); await apply("2026-12-11T10:00:00Z"); expect((await apply("2026-12-11T10:00:00Z","c".repeat(64))).rows[0]?.result).toMatchObject({ updated:false,reason:"stale_event" });
  });
  it("deduplicates concurrent identical callbacks", async () => {
    await createOrder(); const results = await Promise.all([apply("2026-12-11T10:00:00Z"),apply("2026-12-11T10:00:00Z")]);
    expect(results.map(result => result.rows[0]?.result["duplicate"]).sort()).toEqual([false,true]);
  });
  it("does not enqueue a new outbound event when only sync-status columns change", async () => {
    await createOrder();
    const before = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.dafter_outbox_events WHERE order_id=$1", [ORDER]);
    await db.query("UPDATE public.orders SET last_sync_status='send_failed',last_sync_app='Dafter',last_sync_at=now(),last_sync_error='test' WHERE id=$1", [ORDER]);
    const after = await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.dafter_outbox_events WHERE order_id=$1", [ORDER]);
    expect(after.rows[0]?.count).toBe(before.rows[0]?.count);
  });
  it("does not emit another order event for a Dafter-origin status update", async () => {
    await createOrder(); await apply("2026-12-11T10:00:00Z"); const events = await db.query("SELECT id FROM public.dafter_outbox_events"); expect(events.rows).toHaveLength(1);
  });
  it("rejects a signed installation from another workspace", async () => {
    await createOrder(); await expect(apply("2026-12-11T10:00:00Z","a".repeat(64),OTHER)).rejects.toThrow("installation_not_active");
    expect((await db.query("SELECT id FROM public.dafter_inbound_events")).rows).toHaveLength(0);
  });
  it("rejects incompatible status pairs even through direct privileged RPC", async () => {
    await createOrder(); await expect(db.query("SELECT public.apply_dafter_order_status_update_v2($1,'delivered','assigned',60,now(),$2,'{}')",[ORDER,"a".repeat(64)])).rejects.toThrow("invalid_dafter_order_update");
  });
  it("rejects mappings to products from another workspace", async () => {
    await expect(db.query("INSERT INTO public.dafter_item_mappings(workspace_id,modrator_item_id,dafter_product_id) VALUES($1,$2,'remote')",[WS,OTHER_ITEM])).rejects.toThrow("mapping_scope_mismatch");
  });
  it("captures the saved catalog mapping with the event", async () => {
    await db.query("INSERT INTO public.dafter_item_mappings(workspace_id,modrator_item_id,dafter_product_id) VALUES($1,$2,'remote-product')",[WS,ITEM]); await createOrder();
    const result = await db.query<{ remote: string }>("SELECT payload->'order'->'order_items'->0->>'dafter_product_id' AS remote FROM public.dafter_outbox_events"); expect(result.rows[0]?.remote).toBe("remote-product");
  });
  it("applies sparse customer, financial, shipping and notes fields without clearing omitted data or order items", async () => {
    await createOrder();
    await db.query("UPDATE public.orders SET recipient_name='قديم',phone='0100',shipping_city='القاهرة',shipping_address='العنوان القديم',notes='ملاحظة قديمة' WHERE id=$1", [ORDER]);
    const beforeCount = (await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.order_items WHERE order_id=$1", [ORDER])).rows[0]?.count;
    await applyPartial({ shipping_fee: 25, customer: { name: "عادل", phone: "0111", address: "عنوان جديد" }, financials: { items_subtotal: 90 }, notes: "محدثة" });
    const order = await db.query<{ shipping_amount: number; recipient_name: string; phone: string; shipping_city: string; shipping_address: string; notes: string; subtotal: number; total: number }>("SELECT shipping_amount,recipient_name,phone,shipping_city,shipping_address,notes,subtotal,total FROM public.orders WHERE id=$1", [ORDER]);
    expect(order.rows[0]).toMatchObject({ shipping_amount: "25", recipient_name: "عادل", phone: "0111", shipping_city: "القاهرة", shipping_address: "عنوان جديد", notes: "محدثة", subtotal: "90", total: "60" });
    expect((await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.order_items WHERE order_id=$1", [ORDER])).rows[0]?.count).toBe(beforeCount);
  });
  it("updates matched item fields without clearing omitted values or deleting unsent lines", async () => {
    await createOrder();
    await db.query("INSERT INTO public.order_items(order_id,workspace_id,item_id,quantity,unit_price,unit_cost,item_name) VALUES($1,$2,$3,1,15,7,'غير مرسل')", [ORDER, WS, OTHER_ITEM]);
    await applyPartial({ items: [{ modrator_product_id: ITEM, unit_price: 12 }] });
    const rows = await db.query<{ quantity: number; unit_price: number; item_name: string }>("SELECT quantity,unit_price,item_name FROM public.order_items WHERE order_id=$1 ORDER BY item_id LIMIT 5", [ORDER]);
    expect(rows.rows).toEqual([{ quantity: 2, unit_price: "12", item_name: "حقيبة" }, { quantity: 1, unit_price: "15", item_name: "غير مرسل" }]);
  });
  it.each(["returned", "cancelled"])("allows %s to redispatch", async (from) => {
    await createOrder();
    await db.query("UPDATE public.orders SET status=$2::public.order_status,status_updated_at=NULL WHERE id=$1", [ORDER, from]);
    const applied = await applyPartial({}, from === "returned" ? "f".repeat(64) : "1".repeat(64), "redispatch", "redispatch");
    expect(applied.rows[0]?.result).toMatchObject({ updated: true });
    expect((await db.query<{ status: string }>("SELECT status FROM public.orders WHERE id=$1", [ORDER])).rows[0]?.status).toBe("redispatch");
  });
  it("leaves stale partial updates untouched and never suppresses later human edits", async () => {
    await createOrder();
    await applyPartial({ occurred_at: "2026-12-12T10:00:00Z", notes: "new" }, "2".repeat(64));
    const stale = await applyPartial({ occurred_at: "2026-12-12T09:00:00Z", notes: "stale" }, "3".repeat(64));
    expect(stale.rows[0]?.result).toMatchObject({ updated: false, reason: "stale_event" });
    expect((await db.query<{ notes: string }>("SELECT notes FROM public.orders WHERE id=$1", [ORDER])).rows[0]?.notes).toBe("new");
    const before = (await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.dafter_outbox_events WHERE order_id=$1", [ORDER])).rows[0]?.count ?? 0;
    await db.query("UPDATE public.orders SET notes='human edit' WHERE id=$1", [ORDER]);
    const after = (await db.query<{ count: number }>("SELECT count(*)::int AS count FROM public.dafter_outbox_events WHERE order_id=$1", [ORDER])).rows[0]?.count ?? 0;
    expect(after).toBe(before + 1);
  });
  it("limits v3 execution to service_role", async () => {
    const result = await db.query<{ service: boolean; authenticated: boolean }>("SELECT has_function_privilege('service_role','public.apply_dafter_order_event_v3(uuid,text,text,numeric,timestamptz,text,jsonb)','EXECUTE') AS service, has_function_privilege('authenticated','public.apply_dafter_order_event_v3(uuid,text,text,numeric,timestamptz,text,jsonb)','EXECUTE') AS authenticated");
    expect(result.rows[0]).toEqual({ service: true, authenticated: false });
  });

  it("does not allow authenticated callers to write transport rows", async () => {
    await db.exec("SET ROLE authenticated");
    await expect(db.query("INSERT INTO public.dafter_outbox_events(workspace_id,order_id,event_type,idempotency_key) VALUES($1,$2,'order.created','key')",[WS,ORDER])).rejects.toThrow("permission denied");
    await db.exec("RESET ROLE");
  });
  it("RLS hides catalog mappings outside the signed-in user's workspace", async () => {
    await db.query("INSERT INTO public.dafter_item_mappings(workspace_id,modrator_item_id,dafter_product_id) VALUES($1,$2,'one'),($3,$4,'two')",[WS,ITEM,OTHER,OTHER_ITEM]);
    await db.query("SELECT set_config('test.user',$1,false)",[ADMIN]); await db.exec("SET ROLE authenticated");
    const result = await db.query<{ workspace_id: string }>("SELECT workspace_id FROM public.dafter_item_mappings"); expect(result.rows).toEqual([{workspace_id:WS}]); await db.exec("RESET ROLE");
  });
});
