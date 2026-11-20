-- ===== Platform roles =====
DO $$ BEGIN CREATE TYPE public.app_role AS ENUM ('platform_admin'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Own roles read" ON public.user_roles;
CREATE POLICY "Own roles read" ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.role() = 'service_role' OR public.has_role(auth.uid(), 'platform_admin')
$$;

INSERT INTO public.user_roles(user_id, role)
SELECT id, 'platform_admin' FROM auth.users ORDER BY created_at LIMIT 1
ON CONFLICT DO NOTHING;

-- ===== Billing settings (singleton) =====
CREATE TABLE IF NOT EXISTS public.billing_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  margin_percent numeric(8,2) NOT NULL DEFAULT 100 CHECK (margin_percent >= 0),
  usd_to_egp numeric(12,4) NOT NULL DEFAULT 50 CHECK (usd_to_egp > 0),
  min_deposit_egp numeric(12,2) NOT NULL DEFAULT 200 CHECK (min_deposit_egp >= 0),
  pricing_enabled boolean NOT NULL DEFAULT false,
  default_trial_tokens bigint NOT NULL DEFAULT 50000 CHECK (default_trial_tokens >= 0),
  hold_input_tokens integer NOT NULL DEFAULT 40000 CHECK (hold_input_tokens > 0),
  hold_output_tokens integer NOT NULL DEFAULT 8000 CHECK (hold_output_tokens > 0),
  min_hold_egp numeric(12,4) NOT NULL DEFAULT 0.05 CHECK (min_hold_egp >= 0),
  max_support_percent numeric(5,2) NOT NULL DEFAULT 90 CHECK (max_support_percent BETWEEN 0 AND 100),
  cost_source text NOT NULL DEFAULT 'configured_rate',
  last_sync_at timestamptz,
  last_sync_status text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.billing_settings(id) VALUES (1) ON CONFLICT DO NOTHING;
GRANT SELECT, UPDATE ON public.billing_settings TO authenticated;
GRANT ALL ON public.billing_settings TO service_role;
ALTER TABLE public.billing_settings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Anyone signed in reads" ON public.billing_settings;
CREATE POLICY "Anyone signed in reads" ON public.billing_settings FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Platform admin updates" ON public.billing_settings;
CREATE POLICY "Platform admin updates" ON public.billing_settings FOR UPDATE TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());

-- ===== Model rates (append-only archive) =====
CREATE TABLE IF NOT EXISTS public.ai_model_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  model text NOT NULL,
  input_usd_per_m numeric(14,6) NOT NULL CHECK (input_usd_per_m >= 0),
  output_usd_per_m numeric(14,6) NOT NULL CHECK (output_usd_per_m >= 0),
  price_source text NOT NULL CHECK (price_source IN ('provider_actual','configured_rate','estimated')),
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_to timestamptz,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_model_rates_current ON public.ai_model_rates(provider, model) WHERE effective_to IS NULL;
GRANT SELECT ON public.ai_model_rates TO authenticated;
GRANT ALL ON public.ai_model_rates TO service_role;
ALTER TABLE public.ai_model_rates ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Signed in reads" ON public.ai_model_rates;
CREATE POLICY "Signed in reads" ON public.ai_model_rates FOR SELECT TO authenticated USING (true);

-- ===== AI account per workspace (EGP) =====
CREATE TABLE IF NOT EXISTS public.ai_accounts (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  balance_egp numeric(14,4) NOT NULL DEFAULT 0 CHECK (balance_egp >= 0),
  held_egp numeric(14,4) NOT NULL DEFAULT 0 CHECK (held_egp >= 0),
  trial_tokens_remaining bigint NOT NULL DEFAULT 0 CHECK (trial_tokens_remaining >= 0),
  trial_tokens_held bigint NOT NULL DEFAULT 0 CHECK (trial_tokens_held >= 0),
  trial_tokens_granted bigint NOT NULL DEFAULT 0,
  support_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (support_percent BETWEEN 0 AND 100),
  total_deposits_egp numeric(14,4) NOT NULL DEFAULT 0,
  total_charged_egp numeric(14,4) NOT NULL DEFAULT 0,
  total_support_egp numeric(14,4) NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (held_egp <= balance_egp)
);
GRANT SELECT ON public.ai_accounts TO authenticated;
GRANT ALL ON public.ai_accounts TO service_role;
ALTER TABLE public.ai_accounts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read" ON public.ai_accounts;
CREATE POLICY "Members read" ON public.ai_accounts FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()) OR public.is_platform_admin());

CREATE OR REPLACE FUNCTION public.ensure_ai_account(_ws uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t bigint;
BEGIN
  SELECT default_trial_tokens INTO t FROM public.billing_settings WHERE id = 1;
  INSERT INTO public.ai_accounts(workspace_id, trial_tokens_remaining, trial_tokens_granted)
  VALUES (_ws, COALESCE(t,0), COALESCE(t,0)) ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.ensure_ai_account(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_workspace_ai_account()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM public.ensure_ai_account(NEW.id); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS ai_account_on_workspace ON public.workspaces;
CREATE TRIGGER ai_account_on_workspace AFTER INSERT ON public.workspaces FOR EACH ROW EXECUTE FUNCTION public.trg_workspace_ai_account();
SELECT public.ensure_ai_account(id) FROM public.workspaces;

-- ===== EGP ledger =====
CREATE TABLE IF NOT EXISTS public.ai_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('credit','debit')),
  amount_egp numeric(14,4) NOT NULL CHECK (amount_egp > 0),
  currency text NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),
  balance_after numeric(14,4) NOT NULL,
  source text NOT NULL CHECK (source IN ('deposit','ai_usage','admin_adjustment')),
  reference text,
  description text,
  idempotency_key text NOT NULL,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);
GRANT SELECT ON public.ai_ledger TO authenticated;
GRANT ALL ON public.ai_ledger TO service_role;
ALTER TABLE public.ai_ledger ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read" ON public.ai_ledger;
CREATE POLICY "Members read" ON public.ai_ledger FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()) OR public.is_platform_admin());

-- ===== Holds =====
CREATE TABLE IF NOT EXISTS public.ai_holds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system,
  operation text NOT NULL,
  reference text,
  idempotency_key text NOT NULL,
  funding text NOT NULL CHECK (funding IN ('free','trial','paid')),
  held_egp numeric(14,4) NOT NULL DEFAULT 0,
  held_tokens bigint NOT NULL DEFAULT 0,
  provider text NOT NULL,
  model text NOT NULL,
  rate_id uuid REFERENCES public.ai_model_rates(id),
  price_source text NOT NULL,
  input_rate_egp_per_m numeric(18,8),
  output_rate_egp_per_m numeric(18,8),
  input_usd_per_m numeric(14,6),
  output_usd_per_m numeric(14,6),
  margin_percent numeric(8,2),
  usd_to_egp numeric(12,4),
  support_percent numeric(5,2) NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held','settled','released')),
  failure_reason text,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '15 minutes',
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  UNIQUE (workspace_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS ai_holds_open ON public.ai_holds(expires_at) WHERE status = 'held';
GRANT SELECT ON public.ai_holds TO authenticated;
GRANT ALL ON public.ai_holds TO service_role;
ALTER TABLE public.ai_holds ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read" ON public.ai_holds;
CREATE POLICY "Members read" ON public.ai_holds FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()) OR public.is_platform_admin());

-- ===== Usage charges (one row per settled/released hold) =====
CREATE TABLE IF NOT EXISTS public.ai_usage_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system,
  hold_id uuid NOT NULL UNIQUE REFERENCES public.ai_holds(id),
  operation text NOT NULL,
  provider text NOT NULL,
  model text NOT NULL,
  funding text NOT NULL,
  status text NOT NULL CHECK (status IN ('settled','failed','unmetered')),
  input_tokens bigint,
  output_tokens bigint,
  price_source text NOT NULL,
  input_rate_egp_per_m numeric(18,8),
  output_rate_egp_per_m numeric(18,8),
  margin_percent numeric(8,2),
  usd_to_egp numeric(12,4),
  provider_cost_usd numeric(18,8),
  estimated_cost_usd numeric(18,8),
  gross_charge_egp numeric(14,4) NOT NULL DEFAULT 0,
  support_percent numeric(5,2) NOT NULL DEFAULT 0,
  rady_ads_support_egp numeric(14,4) NOT NULL DEFAULT 0,
  user_charge_egp numeric(14,4) NOT NULL DEFAULT 0,
  uncollected_egp numeric(14,4) NOT NULL DEFAULT 0,
  trial_tokens_used bigint NOT NULL DEFAULT 0,
  balance_after numeric(14,4),
  ledger_id uuid REFERENCES public.ai_ledger(id),
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ai_usage_charges_ws ON public.ai_usage_charges(workspace_id, created_at DESC);
GRANT SELECT ON public.ai_usage_charges TO authenticated;
GRANT ALL ON public.ai_usage_charges TO service_role;
ALTER TABLE public.ai_usage_charges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read" ON public.ai_usage_charges;
CREATE POLICY "Members read" ON public.ai_usage_charges FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()) OR public.is_platform_admin());

-- ===== Support codes =====
CREATE TABLE IF NOT EXISTS public.rady_support_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9-]{4,32}$'),
  support_percent numeric(5,2) NOT NULL CHECK (support_percent > 0 AND support_percent <= 100),
  max_uses integer CHECK (max_uses IS NULL OR max_uses > 0),
  times_used integer NOT NULL DEFAULT 0 CHECK (times_used >= 0),
  is_active boolean NOT NULL DEFAULT true,
  archived boolean NOT NULL DEFAULT false,
  expires_at timestamptz,
  note text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (max_uses IS NULL OR times_used <= max_uses)
);
GRANT SELECT, INSERT, UPDATE ON public.rady_support_codes TO authenticated;
GRANT ALL ON public.rady_support_codes TO service_role;
ALTER TABLE public.rady_support_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Platform admin manages" ON public.rady_support_codes;
CREATE POLICY "Platform admin manages" ON public.rady_support_codes FOR ALL TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
DROP TRIGGER IF EXISTS trg_updated ON public.rady_support_codes;
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.rady_support_codes FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.workspace_support_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  code_id uuid NOT NULL REFERENCES public.rady_support_codes(id),
  code text NOT NULL,
  support_percent numeric(5,2) NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','replaced','revoked')),
  activated_by uuid,
  activated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by uuid,
  end_reason text,
  UNIQUE (workspace_id, code_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_support_one_active ON public.workspace_support_codes(workspace_id) WHERE status = 'active';
GRANT SELECT ON public.workspace_support_codes TO authenticated;
GRANT ALL ON public.workspace_support_codes TO service_role;
ALTER TABLE public.workspace_support_codes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read" ON public.workspace_support_codes;
CREATE POLICY "Members read" ON public.workspace_support_codes FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()) OR public.is_platform_admin());

-- ===== Cash numbers =====
CREATE TABLE IF NOT EXISTS public.cash_numbers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  method text NOT NULL DEFAULT 'vodafone_cash',
  number text NOT NULL,
  owner_name text,
  internal_note text,
  is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cash_numbers TO authenticated;
GRANT ALL ON public.cash_numbers TO service_role;
ALTER TABLE public.cash_numbers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Platform admin manages" ON public.cash_numbers;
CREATE POLICY "Platform admin manages" ON public.cash_numbers FOR ALL TO authenticated USING (public.is_platform_admin()) WITH CHECK (public.is_platform_admin());
DROP TRIGGER IF EXISTS trg_updated ON public.cash_numbers;
CREATE TRIGGER trg_updated BEFORE UPDATE ON public.cash_numbers FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
-- Users see active numbers without internal notes
CREATE OR REPLACE FUNCTION public.active_cash_numbers()
RETURNS TABLE(id uuid, method text, number text, owner_name text, sort_order integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id, method, number, owner_name, sort_order FROM public.cash_numbers WHERE is_active ORDER BY sort_order, created_at
$$;
REVOKE ALL ON FUNCTION public.active_cash_numbers() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.active_cash_numbers() TO authenticated;

-- ===== Deposit requests =====
CREATE TABLE IF NOT EXISTS public.deposit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  amount_egp numeric(12,2) NOT NULL CHECK (amount_egp > 0),
  cash_number_id uuid REFERENCES public.cash_numbers(id),
  sender_number text,
  receipt_path text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  rejection_reason text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  ledger_id uuid REFERENCES public.ai_ledger(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deposit_requests_status ON public.deposit_requests(status, created_at DESC);
GRANT SELECT ON public.deposit_requests TO authenticated;
GRANT ALL ON public.deposit_requests TO service_role;
ALTER TABLE public.deposit_requests ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Members read" ON public.deposit_requests;
CREATE POLICY "Members read" ON public.deposit_requests FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()) OR public.is_platform_admin());

-- ===== Sync runs =====
CREATE TABLE IF NOT EXISTS public.ai_provider_sync_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger text NOT NULL,
  status text NOT NULL CHECK (status IN ('running','success','failed','skipped','insufficient_data','unavailable')),
  period_start timestamptz,
  period_end timestamptz,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  error text,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS ai_sync_one_running ON public.ai_provider_sync_runs((true)) WHERE status = 'running';
GRANT SELECT ON public.ai_provider_sync_runs TO authenticated;
GRANT ALL ON public.ai_provider_sync_runs TO service_role;
ALTER TABLE public.ai_provider_sync_runs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Platform admin reads" ON public.ai_provider_sync_runs;
CREATE POLICY "Platform admin reads" ON public.ai_provider_sync_runs FOR SELECT TO authenticated USING (public.is_platform_admin());

-- ===== Platform audit (no workspace) =====
CREATE TABLE IF NOT EXISTS public.billing_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  workspace_id uuid,
  action text NOT NULL,
  target text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.billing_audit TO authenticated;
GRANT ALL ON public.billing_audit TO service_role;
ALTER TABLE public.billing_audit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Platform admin reads" ON public.billing_audit;
CREATE POLICY "Platform admin reads" ON public.billing_audit FOR SELECT TO authenticated USING (public.is_platform_admin());

CREATE OR REPLACE FUNCTION public.audit_billing_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r jsonb := to_jsonb(COALESCE(NEW, OLD));
BEGIN
  INSERT INTO public.billing_audit(actor_id, workspace_id, action, target, details)
  VALUES (auth.uid(), NULLIF(r->>'workspace_id','')::uuid, TG_TABLE_NAME || '.' || lower(TG_OP), r->>'id',
    CASE WHEN TG_OP = 'UPDATE' THEN jsonb_build_object('old', to_jsonb(OLD), 'new', to_jsonb(NEW)) ELSE r END);
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit ON public.billing_settings;
CREATE TRIGGER audit AFTER UPDATE ON public.billing_settings FOR EACH ROW EXECUTE FUNCTION public.audit_billing_row();
DROP TRIGGER IF EXISTS audit ON public.rady_support_codes;
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON public.rady_support_codes FOR EACH ROW EXECUTE FUNCTION public.audit_billing_row();
DROP TRIGGER IF EXISTS audit ON public.cash_numbers;
CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON public.cash_numbers FOR EACH ROW EXECUTE FUNCTION public.audit_billing_row();
DROP TRIGGER IF EXISTS audit ON public.ai_model_rates;
CREATE TRIGGER audit AFTER INSERT OR UPDATE ON public.ai_model_rates FOR EACH ROW EXECUTE FUNCTION public.audit_billing_row();
DROP TRIGGER IF EXISTS audit ON public.workspace_support_codes;
CREATE TRIGGER audit AFTER INSERT OR UPDATE ON public.workspace_support_codes FOR EACH ROW EXECUTE FUNCTION public.audit_billing_row();

-- ===== Pricing math (single source; mirrored in src/core/billing/pricing.ts) =====
-- sell rate EGP per 1M tokens = usd_per_m * (1 + margin/100) * fx  (not rounded)
-- gross = round_half_up((in*in_rate + out*out_rate)/1e6, 4); user = round(gross*(1-p/100), 4); support = gross - user
CREATE OR REPLACE FUNCTION public.ai_sell_rate(_usd_per_m numeric, _margin numeric, _fx numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE AS $$ SELECT _usd_per_m * (1 + _margin / 100) * _fx $$;

-- ===== Hold =====
CREATE OR REPLACE FUNCTION public.ai_hold(_ws uuid, _key text, _operation text, _provider text, _model text,
  _est_input bigint, _est_output bigint, _system public.business_system DEFAULT NULL, _reference text DEFAULT NULL)
RETURNS public.ai_holds LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.ai_holds; a public.ai_accounts; s public.billing_settings; r public.ai_model_rates;
  in_r numeric; out_r numeric; est numeric; est_tok bigint; tok bigint; src text;
BEGIN
  IF _ws IS NULL OR _key IS NULL OR length(_key) = 0 THEN RAISE EXCEPTION 'invalid hold'; END IF;
  SELECT * INTO h FROM public.ai_holds WHERE workspace_id = _ws AND idempotency_key = _key;
  IF FOUND THEN RETURN h; END IF;
  PERFORM public.ensure_ai_account(_ws);
  SELECT * INTO a FROM public.ai_accounts WHERE workspace_id = _ws FOR UPDATE;
  SELECT * INTO h FROM public.ai_holds WHERE workspace_id = _ws AND idempotency_key = _key;
  IF FOUND THEN RETURN h; END IF;
  SELECT * INTO s FROM public.billing_settings WHERE id = 1;
  SELECT * INTO r FROM public.ai_model_rates WHERE provider = _provider AND model = _model AND effective_to IS NULL;
  est_tok := GREATEST(COALESCE(_est_input, s.hold_input_tokens), 1) + GREATEST(COALESCE(_est_output, s.hold_output_tokens), 1);
  IF r.id IS NOT NULL THEN
    in_r := public.ai_sell_rate(r.input_usd_per_m, s.margin_percent, s.usd_to_egp);
    out_r := public.ai_sell_rate(r.output_usd_per_m, s.margin_percent, s.usd_to_egp);
    src := r.price_source;
  ELSE src := 'unavailable'; END IF;

  IF NOT s.pricing_enabled OR r.id IS NULL THEN
    -- Not billable: pricing off, or no approved rate for this model (flagged in admin as unpriced).
    INSERT INTO public.ai_holds(workspace_id, system, operation, reference, idempotency_key, funding, provider, model, rate_id, price_source,
      input_rate_egp_per_m, output_rate_egp_per_m, input_usd_per_m, output_usd_per_m, margin_percent, usd_to_egp, support_percent)
    VALUES (_ws, _system, _operation, _reference, _key, 'free', _provider, _model, r.id, CASE WHEN s.pricing_enabled THEN 'unavailable' ELSE src END,
      in_r, out_r, r.input_usd_per_m, r.output_usd_per_m, s.margin_percent, s.usd_to_egp, 0) RETURNING * INTO h;
    RETURN h;
  END IF;

  IF a.trial_tokens_remaining > 0 THEN
    tok := LEAST(est_tok, a.trial_tokens_remaining);
    UPDATE public.ai_accounts SET trial_tokens_remaining = trial_tokens_remaining - tok, trial_tokens_held = trial_tokens_held + tok, updated_at = now() WHERE workspace_id = _ws;
    INSERT INTO public.ai_holds(workspace_id, system, operation, reference, idempotency_key, funding, held_tokens, provider, model, rate_id, price_source,
      input_rate_egp_per_m, output_rate_egp_per_m, input_usd_per_m, output_usd_per_m, margin_percent, usd_to_egp, support_percent)
    VALUES (_ws, _system, _operation, _reference, _key, 'trial', tok, _provider, _model, r.id, src, in_r, out_r, r.input_usd_per_m, r.output_usd_per_m, s.margin_percent, s.usd_to_egp, 0)
    RETURNING * INTO h;
    RETURN h;
  END IF;

  est := GREATEST(round((COALESCE(_est_input, s.hold_input_tokens) * in_r + COALESCE(_est_output, s.hold_output_tokens) * out_r) / 1000000, 4), s.min_hold_egp);
  -- Hold the support-adjusted estimate: the user can never be charged more than gross*(1-p).
  est := GREATEST(round(est * (1 - a.support_percent / 100), 4), LEAST(s.min_hold_egp, est));
  IF a.balance_egp - a.held_egp < est THEN RAISE EXCEPTION 'insufficient_balance'; END IF;
  UPDATE public.ai_accounts SET held_egp = held_egp + est, updated_at = now() WHERE workspace_id = _ws;
  INSERT INTO public.ai_holds(workspace_id, system, operation, reference, idempotency_key, funding, held_egp, provider, model, rate_id, price_source,
    input_rate_egp_per_m, output_rate_egp_per_m, input_usd_per_m, output_usd_per_m, margin_percent, usd_to_egp, support_percent)
  VALUES (_ws, _system, _operation, _reference, _key, 'paid', est, _provider, _model, r.id, src, in_r, out_r, r.input_usd_per_m, r.output_usd_per_m, s.margin_percent, s.usd_to_egp, a.support_percent)
  RETURNING * INTO h;
  RETURN h;
END $$;

-- ===== Settle =====
-- Overrun policy: when the actual charge exceeds hold + free balance, only what is available is collected;
-- the rest is recorded as uncollected_egp (absorbed by the platform). Balance never goes negative.
CREATE OR REPLACE FUNCTION public.ai_settle(_hold uuid, _input bigint, _output bigint)
RETURNS public.ai_usage_charges LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.ai_holds; a public.ai_accounts; c public.ai_usage_charges; l public.ai_ledger;
  gross numeric := 0; usr numeric := 0; sup numeric := 0; take numeric := 0; unc numeric := 0; used bigint := 0; extra bigint;
  cost_usd numeric;
BEGIN
  IF _input IS NULL OR _output IS NULL OR _input < 0 OR _output < 0 THEN RAISE EXCEPTION 'invalid usage'; END IF;
  SELECT * INTO h FROM public.ai_holds WHERE id = _hold FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'hold not found'; END IF;
  SELECT * INTO c FROM public.ai_usage_charges WHERE hold_id = _hold;
  IF FOUND THEN RETURN c; END IF;
  IF h.status <> 'held' THEN RAISE EXCEPTION 'hold already %', h.status; END IF;
  SELECT * INTO a FROM public.ai_accounts WHERE workspace_id = h.workspace_id FOR UPDATE;
  IF h.input_usd_per_m IS NOT NULL THEN cost_usd := (_input * h.input_usd_per_m + _output * h.output_usd_per_m) / 1000000; END IF;
  IF h.input_rate_egp_per_m IS NOT NULL THEN gross := round((_input * h.input_rate_egp_per_m + _output * h.output_rate_egp_per_m) / 1000000, 4); END IF;

  IF h.funding = 'trial' THEN
    used := _input + _output;
    extra := GREATEST(LEAST(used - h.held_tokens, a.trial_tokens_remaining), 0);
    UPDATE public.ai_accounts SET trial_tokens_held = trial_tokens_held - h.held_tokens,
      trial_tokens_remaining = trial_tokens_remaining + GREATEST(h.held_tokens - used, 0) - extra, updated_at = now()
      WHERE workspace_id = h.workspace_id;
    used := LEAST(used, h.held_tokens + extra);
  ELSIF h.funding = 'paid' THEN
    usr := round(gross * (1 - h.support_percent / 100), 4);
    sup := gross - usr;
    take := LEAST(usr, h.held_egp + (a.balance_egp - a.held_egp));
    unc := usr - take;
    UPDATE public.ai_accounts SET held_egp = held_egp - h.held_egp, balance_egp = balance_egp - take,
      total_charged_egp = total_charged_egp + take, total_support_egp = total_support_egp + sup, updated_at = now()
      WHERE workspace_id = h.workspace_id RETURNING * INTO a;
    IF take > 0 THEN
      INSERT INTO public.ai_ledger(workspace_id, kind, amount_egp, balance_after, source, reference, description, idempotency_key)
      VALUES (h.workspace_id, 'debit', take, a.balance_egp, 'ai_usage', h.id::text, h.operation, 'ai:' || h.id) RETURNING * INTO l;
    END IF;
  END IF;
  UPDATE public.ai_holds SET status = 'settled', closed_at = now() WHERE id = h.id;
  SELECT * INTO a FROM public.ai_accounts WHERE workspace_id = h.workspace_id;
  INSERT INTO public.ai_usage_charges(workspace_id, system, hold_id, operation, provider, model, funding, status, input_tokens, output_tokens,
    price_source, input_rate_egp_per_m, output_rate_egp_per_m, margin_percent, usd_to_egp,
    provider_cost_usd, estimated_cost_usd, gross_charge_egp, support_percent, rady_ads_support_egp, user_charge_egp, uncollected_egp,
    trial_tokens_used, balance_after, ledger_id)
  VALUES (h.workspace_id, h.system, h.id, h.operation, h.provider, h.model, h.funding, 'settled', _input, _output,
    h.price_source, h.input_rate_egp_per_m, h.output_rate_egp_per_m, h.margin_percent, h.usd_to_egp,
    CASE WHEN h.price_source = 'provider_actual' THEN cost_usd END, CASE WHEN h.price_source <> 'provider_actual' THEN cost_usd END,
    CASE WHEN h.funding = 'paid' THEN gross ELSE 0 END, CASE WHEN h.funding = 'paid' THEN h.support_percent ELSE 0 END, sup, take, unc,
    used, a.balance_egp, l.id)
  RETURNING * INTO c;
  RETURN c;
END $$;

-- ===== Release =====
CREATE OR REPLACE FUNCTION public.ai_release(_hold uuid, _reason text, _status text DEFAULT 'failed')
RETURNS public.ai_holds LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.ai_holds; a public.ai_accounts;
BEGIN
  IF _status NOT IN ('failed','unmetered') THEN RAISE EXCEPTION 'invalid status'; END IF;
  SELECT * INTO h FROM public.ai_holds WHERE id = _hold FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'hold not found'; END IF;
  IF h.status <> 'held' THEN RETURN h; END IF;
  IF h.funding = 'paid' THEN UPDATE public.ai_accounts SET held_egp = held_egp - h.held_egp, updated_at = now() WHERE workspace_id = h.workspace_id; END IF;
  IF h.funding = 'trial' THEN UPDATE public.ai_accounts SET trial_tokens_held = trial_tokens_held - h.held_tokens, trial_tokens_remaining = trial_tokens_remaining + h.held_tokens, updated_at = now() WHERE workspace_id = h.workspace_id; END IF;
  UPDATE public.ai_holds SET status = 'released', failure_reason = left(_reason, 500), closed_at = now() WHERE id = h.id RETURNING * INTO h;
  SELECT * INTO a FROM public.ai_accounts WHERE workspace_id = h.workspace_id;
  INSERT INTO public.ai_usage_charges(workspace_id, system, hold_id, operation, provider, model, funding, status, price_source, balance_after, failure_reason)
  VALUES (h.workspace_id, h.system, h.id, h.operation, h.provider, h.model, h.funding, _status, h.price_source, a.balance_egp, left(_reason, 500))
  ON CONFLICT (hold_id) DO NOTHING;
  RETURN h;
END $$;

CREATE OR REPLACE FUNCTION public.release_stale_ai_holds(_limit integer DEFAULT 200)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT id FROM public.ai_holds WHERE status = 'held' AND expires_at < now() ORDER BY expires_at LIMIT _limit FOR UPDATE SKIP LOCKED LOOP
    PERFORM public.ai_release(r.id, 'انتهت مهلة الحجز دون تسوية', 'failed'); n := n + 1;
  END LOOP;
  RETURN n;
END $$;

-- ===== Admin ledger posting =====
CREATE OR REPLACE FUNCTION public.ai_ledger_post(_ws uuid, _kind text, _amount numeric, _source text, _key text, _description text DEFAULT NULL, _reference text DEFAULT NULL, _actor uuid DEFAULT NULL)
RETURNS public.ai_ledger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.ai_accounts; l public.ai_ledger; nb numeric;
BEGIN
  IF _kind NOT IN ('credit','debit') OR _amount IS NULL OR _amount <= 0 OR _source NOT IN ('deposit','admin_adjustment') THEN RAISE EXCEPTION 'invalid transaction'; END IF;
  SELECT * INTO l FROM public.ai_ledger WHERE workspace_id = _ws AND idempotency_key = _key;
  IF FOUND THEN RETURN l; END IF;
  PERFORM public.ensure_ai_account(_ws);
  SELECT * INTO a FROM public.ai_accounts WHERE workspace_id = _ws FOR UPDATE;
  SELECT * INTO l FROM public.ai_ledger WHERE workspace_id = _ws AND idempotency_key = _key;
  IF FOUND THEN RETURN l; END IF;
  nb := CASE WHEN _kind = 'credit' THEN a.balance_egp + _amount ELSE a.balance_egp - _amount END;
  IF nb < a.held_egp OR nb < 0 THEN RAISE EXCEPTION 'insufficient_balance'; END IF;
  UPDATE public.ai_accounts SET balance_egp = nb,
    total_deposits_egp = total_deposits_egp + CASE WHEN _source = 'deposit' THEN _amount ELSE 0 END, updated_at = now() WHERE workspace_id = _ws;
  INSERT INTO public.ai_ledger(workspace_id, kind, amount_egp, balance_after, source, reference, description, idempotency_key, actor_id)
  VALUES (_ws, _kind, _amount, nb, _source, _reference, _description, _key, _actor) RETURNING * INTO l;
  RETURN l;
END $$;

CREATE OR REPLACE FUNCTION public.admin_adjust_balance(_ws uuid, _kind text, _amount numeric, _note text, _key text)
RETURNS public.ai_ledger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.ai_ledger;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF _note IS NULL OR length(trim(_note)) < 3 THEN RAISE EXCEPTION 'note required'; END IF;
  l := public.ai_ledger_post(_ws, _kind, _amount, 'admin_adjustment', 'adj:' || _key, _note, NULL, auth.uid());
  INSERT INTO public.billing_audit(actor_id, workspace_id, action, target, details) VALUES (auth.uid(), _ws, 'balance.adjust', l.id::text, jsonb_build_object('kind', _kind, 'amount', _amount, 'note', _note));
  RETURN l;
END $$;

CREATE OR REPLACE FUNCTION public.admin_set_trial_tokens(_ws uuid, _tokens bigint)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF _tokens IS NULL OR _tokens < 0 THEN RAISE EXCEPTION 'invalid tokens'; END IF;
  PERFORM public.ensure_ai_account(_ws);
  UPDATE public.ai_accounts SET trial_tokens_remaining = _tokens, updated_at = now() WHERE workspace_id = _ws;
  INSERT INTO public.billing_audit(actor_id, workspace_id, action, details) VALUES (auth.uid(), _ws, 'trial.set', jsonb_build_object('tokens', _tokens));
END $$;

-- ===== Deposits =====
CREATE OR REPLACE FUNCTION public.create_deposit_request(_ws uuid, _amount numeric, _cash_number uuid, _sender text, _receipt_path text)
RETURNS public.deposit_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.deposit_requests; mn numeric;
BEGIN
  IF NOT public.has_workspace_role(_ws, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT min_deposit_egp INTO mn FROM public.billing_settings WHERE id = 1;
  IF _amount IS NULL OR _amount < mn THEN RAISE EXCEPTION 'below_minimum %', mn; END IF;
  IF _receipt_path IS NULL OR _receipt_path NOT LIKE ('receipts/' || _ws::text || '/%') THEN RAISE EXCEPTION 'invalid receipt'; END IF;
  IF _cash_number IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cash_numbers WHERE id = _cash_number AND is_active) THEN RAISE EXCEPTION 'invalid cash number'; END IF;
  IF (SELECT count(*) FROM public.deposit_requests WHERE workspace_id = _ws AND status = 'pending') >= 3 THEN RAISE EXCEPTION 'too_many_pending'; END IF;
  INSERT INTO public.deposit_requests(workspace_id, user_id, amount_egp, cash_number_id, sender_number, receipt_path)
  VALUES (_ws, auth.uid(), round(_amount, 2), _cash_number, left(_sender, 30), _receipt_path) RETURNING * INTO d;
  RETURN d;
END $$;

CREATE OR REPLACE FUNCTION public.approve_payment_request(_id uuid)
RETURNS public.deposit_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.deposit_requests; l public.ai_ledger;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  SELECT * INTO d FROM public.deposit_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'request not found'; END IF;
  IF d.status = 'approved' THEN RETURN d; END IF;
  IF d.status <> 'pending' THEN RAISE EXCEPTION 'request is %', d.status; END IF;
  IF d.user_id = auth.uid() AND auth.role() <> 'service_role' THEN RAISE EXCEPTION 'cannot approve own request'; END IF;
  l := public.ai_ledger_post(d.workspace_id, 'credit', d.amount_egp, 'deposit', 'deposit:' || d.id, 'شحن رصيد', d.id::text, auth.uid());
  UPDATE public.deposit_requests SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), ledger_id = l.id WHERE id = d.id RETURNING * INTO d;
  INSERT INTO public.billing_audit(actor_id, workspace_id, action, target, details) VALUES (auth.uid(), d.workspace_id, 'deposit.approve', d.id::text, jsonb_build_object('amount', d.amount_egp));
  RETURN d;
END $$;

CREATE OR REPLACE FUNCTION public.reject_payment_request(_id uuid, _reason text)
RETURNS public.deposit_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.deposit_requests;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  IF _reason IS NULL OR length(trim(_reason)) < 3 THEN RAISE EXCEPTION 'reason required'; END IF;
  SELECT * INTO d FROM public.deposit_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'request not found'; END IF;
  IF d.status <> 'pending' THEN RAISE EXCEPTION 'request is %', d.status; END IF;
  UPDATE public.deposit_requests SET status = 'rejected', rejection_reason = left(_reason, 500), reviewed_by = auth.uid(), reviewed_at = now() WHERE id = d.id RETURNING * INTO d;
  INSERT INTO public.billing_audit(actor_id, workspace_id, action, target, details) VALUES (auth.uid(), d.workspace_id, 'deposit.reject', d.id::text, jsonb_build_object('reason', _reason));
  RETURN d;
END $$;

-- ===== Support code activation =====
CREATE OR REPLACE FUNCTION public.activate_support_code(_ws uuid, _code text)
RETURNS public.workspace_support_codes LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.rady_support_codes; w public.workspace_support_codes; mx numeric;
BEGIN
  IF NOT public.has_workspace_role(_ws, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]) THEN RAISE EXCEPTION 'not allowed'; END IF;
  PERFORM public.ensure_ai_account(_ws);
  PERFORM 1 FROM public.ai_accounts WHERE workspace_id = _ws FOR UPDATE;
  SELECT * INTO c FROM public.rady_support_codes WHERE code = upper(trim(_code)) FOR UPDATE;
  IF NOT FOUND OR c.archived THEN RAISE EXCEPTION 'code_invalid'; END IF;
  IF NOT c.is_active THEN RAISE EXCEPTION 'code_inactive'; END IF;
  IF c.expires_at IS NOT NULL AND c.expires_at <= now() THEN RAISE EXCEPTION 'code_expired'; END IF;
  IF EXISTS (SELECT 1 FROM public.workspace_support_codes WHERE workspace_id = _ws AND code_id = c.id) THEN RAISE EXCEPTION 'code_already_used'; END IF;
  IF c.max_uses IS NOT NULL AND c.times_used >= c.max_uses THEN RAISE EXCEPTION 'code_exhausted'; END IF;
  SELECT max_support_percent INTO mx FROM public.billing_settings WHERE id = 1;
  IF c.support_percent > mx THEN RAISE EXCEPTION 'code_percent_out_of_range'; END IF;
  UPDATE public.workspace_support_codes SET status = 'replaced', ended_at = now(), ended_by = auth.uid(), end_reason = 'replaced by ' || c.code WHERE workspace_id = _ws AND status = 'active';
  INSERT INTO public.workspace_support_codes(workspace_id, code_id, code, support_percent, activated_by) VALUES (_ws, c.id, c.code, c.support_percent, auth.uid()) RETURNING * INTO w;
  UPDATE public.rady_support_codes SET times_used = times_used + 1 WHERE id = c.id;
  UPDATE public.ai_accounts SET support_percent = c.support_percent, updated_at = now() WHERE workspace_id = _ws;
  RETURN w;
END $$;

CREATE OR REPLACE FUNCTION public.revoke_workspace_support(_ws uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'not allowed'; END IF;
  PERFORM 1 FROM public.ai_accounts WHERE workspace_id = _ws FOR UPDATE;
  UPDATE public.workspace_support_codes SET status = 'revoked', ended_at = now(), ended_by = auth.uid(), end_reason = left(_reason, 300) WHERE workspace_id = _ws AND status = 'active';
  UPDATE public.ai_accounts SET support_percent = 0, updated_at = now() WHERE workspace_id = _ws;
END $$;

-- ===== Grants on functions =====
REVOKE ALL ON FUNCTION public.ai_hold(uuid, text, text, text, text, bigint, bigint, public.business_system, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_settle(uuid, bigint, bigint) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_release(uuid, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.release_stale_ai_holds(integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.ai_ledger_post(uuid, text, numeric, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_hold(uuid, text, text, text, text, bigint, bigint, public.business_system, text), public.ai_settle(uuid, bigint, bigint),
  public.ai_release(uuid, text, text), public.release_stale_ai_holds(integer), public.ai_ledger_post(uuid, text, numeric, text, text, text, text, uuid), public.ensure_ai_account(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.admin_adjust_balance(uuid, text, numeric, text, text), public.admin_set_trial_tokens(uuid, bigint), public.create_deposit_request(uuid, numeric, uuid, text, text),
  public.approve_payment_request(uuid), public.reject_payment_request(uuid, text), public.activate_support_code(uuid, text), public.revoke_workspace_support(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_adjust_balance(uuid, text, numeric, text, text), public.admin_set_trial_tokens(uuid, bigint), public.create_deposit_request(uuid, numeric, uuid, text, text),
  public.approve_payment_request(uuid), public.reject_payment_request(uuid, text), public.activate_support_code(uuid, text), public.revoke_workspace_support(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role), public.is_platform_admin() TO authenticated, service_role;

-- Receipts live in the private chat-media bucket under receipts/<workspace>/...; uploads and reads go through the server.