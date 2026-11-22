// Test-only: runs the real knowledge migrations (approve/merge/split/schema_change/rollback functions) inside an
// in-process Postgres (PGlite) on top of a minimal stand-in for the tables they touch. Never imported by the app.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const DIR = join(process.cwd(), "supabase/migrations");
const FIRST = "20261121132647";

/** Stand-ins for platform objects (auth.uid, roles, workspace membership) and the official tables' columns/constraints. */
const BASE = `
CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role;
CREATE SCHEMA auth; GRANT USAGE ON SCHEMA auth TO authenticated;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE TYPE public.business_system AS ENUM ('ecommerce','services');
CREATE TYPE public.workspace_role AS ENUM ('owner','admin','member');
CREATE TYPE public.knowledge_kind AS ENUM ('policy','faq','rule');
CREATE TYPE public.item_status AS ENUM ('draft','active','archived');
CREATE TABLE public.workspaces (id uuid PRIMARY KEY, system public.business_system NOT NULL);
CREATE TABLE public.workspace_members (workspace_id uuid, user_id uuid, role public.workspace_role);
CREATE FUNCTION public.is_workspace_member(_ws uuid, _user uuid) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.workspace_members WHERE workspace_id = _ws AND user_id = _user) $$;
CREATE FUNCTION public.has_workspace_role(_ws uuid, _user uuid, _roles public.workspace_role[]) RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM public.workspace_members WHERE workspace_id = _ws AND user_id = _user AND role = ANY(_roles)) $$;
CREATE FUNCTION public.update_updated_at_column() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;
CREATE TABLE public.guidance_cards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL,
  title text NOT NULL, description text NOT NULL DEFAULT '', dont_text text NOT NULL DEFAULT '', resolve_text text, item_ids uuid[] NOT NULL DEFAULT '{}',
  situation_ids uuid[] NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'active' CONSTRAINT guidance_status CHECK (status IN ('active','inactive','archived')));
CREATE TABLE public.workspace_knowledge (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL,
  kind public.knowledge_kind NOT NULL, title text NOT NULL, body text NOT NULL, keywords text[] NOT NULL DEFAULT '{}', active boolean NOT NULL DEFAULT true);
CREATE TABLE public.account_policies (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL,
  policy_key text NOT NULL, title text NOT NULL, content text NOT NULL DEFAULT '', active boolean NOT NULL DEFAULT true, UNIQUE (workspace_id, system, policy_key));
CREATE TABLE public.catalog_items (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL,
  name text NOT NULL, summary text, description text, price numeric, currency text NOT NULL DEFAULT 'EGP', status public.item_status NOT NULL DEFAULT 'active', image_urls text[] NOT NULL DEFAULT '{}');
CREATE TABLE public.item_variants (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL,
  item_id uuid NOT NULL, name text NOT NULL, option_type text, price numeric, stock int, notes text, status text NOT NULL DEFAULT 'active', sort_order int NOT NULL DEFAULT 0);
CREATE TABLE public.shipping_rates (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL, region text NOT NULL, price numeric NOT NULL);
CREATE TABLE public.product_recommendations (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL,
  name text NOT NULL, offer_type text NOT NULL DEFAULT 'order_addon', description text NOT NULL DEFAULT '', terms text NOT NULL DEFAULT '', item_id uuid, active boolean NOT NULL DEFAULT true);
CREATE TABLE public.data_fields (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, system public.business_system NOT NULL,
  scope text NOT NULL, field_key text NOT NULL, label text NOT NULL, description text, data_type text NOT NULL DEFAULT 'text', active boolean NOT NULL DEFAULT true, sort_order int NOT NULL DEFAULT 0);
CREATE FUNCTION public.validate_data_field() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.scope NOT IN ('item','variant','customer','order','guidance','offer','faq') THEN RAISE EXCEPTION 'invalid field scope'; END IF;
  IF NEW.data_type NOT IN ('text','long_text','number','money','list','boolean','date') THEN RAISE EXCEPTION 'invalid field type'; END IF;
  IF NEW.field_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'invalid field key'; END IF;
  IF length(trim(NEW.label)) < 2 THEN RAISE EXCEPTION 'field name is required'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.field_key <> OLD.field_key OR NEW.scope <> OLD.scope) THEN RAISE EXCEPTION 'field key and scope are permanent'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_data_field BEFORE INSERT OR UPDATE ON public.data_fields FOR EACH ROW EXECUTE FUNCTION public.validate_data_field();
`;

/** The knowledge migrations in order: the layer itself and every later file that (re)defines knowledge_* functions. */
export function knowledgeMigrations(): string[] {
  return readdirSync(DIR).filter((f) => f.endsWith(".sql") && f >= FIRST).sort()
    .filter((f) => f.startsWith(FIRST) || /FUNCTION public\.knowledge_/.test(readFileSync(join(DIR, f), "utf8")));
}

export async function knowledgeDb() {
  const db = new PGlite();
  await db.exec(BASE);
  for (const f of knowledgeMigrations()) await db.exec(readFileSync(join(DIR, f), "utf8"));
  return db;
}
