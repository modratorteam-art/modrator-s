ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS external_id text;
CREATE UNIQUE INDEX IF NOT EXISTS messages_ws_external_uq ON public.messages(workspace_id, external_id) WHERE external_id IS NOT NULL;

CREATE TABLE public.channel_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  channel public.channel_kind NOT NULL,
  external_id text,
  display_name text,
  status text NOT NULL DEFAULT 'not_configured' CHECK (status IN ('not_configured','needs_setup','disconnected','connected_tested','error')),
  last_error text,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, system, channel)
);
CREATE UNIQUE INDEX channel_connections_ext_uq ON public.channel_connections(channel, external_id) WHERE external_id IS NOT NULL;
GRANT SELECT ON public.channel_connections TO authenticated;
GRANT ALL ON public.channel_connections TO service_role;
ALTER TABLE public.channel_connections ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.channel_connections FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER trg_cc_updated BEFORE UPDATE ON public.channel_connections FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.channel_webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel public.channel_kind NOT NULL,
  delivery_id text NOT NULL,
  event text NOT NULL,
  payload jsonb NOT NULL,
  workspace_id uuid REFERENCES public.workspaces(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processed','failed','ignored')),
  attempts integer NOT NULL DEFAULT 0,
  error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel, delivery_id)
);
CREATE INDEX cwe_pending_idx ON public.channel_webhook_events(status, next_attempt_at);
GRANT SELECT ON public.channel_webhook_events TO authenticated;
GRANT ALL ON public.channel_webhook_events TO service_role;
ALTER TABLE public.channel_webhook_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read" ON public.channel_webhook_events FOR SELECT TO authenticated USING (workspace_id IS NOT NULL AND public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

CREATE TABLE public.outbound_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  reply_draft_id uuid NOT NULL UNIQUE REFERENCES public.reply_drafts(id) ON DELETE CASCADE,
  channel public.channel_kind NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sending','retry','accepted','sent','delivered','read','failed','unknown','exhausted')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 4,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  external_message_id text,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX od_due_idx ON public.outbound_deliveries(status, next_attempt_at);
CREATE INDEX od_ext_idx ON public.outbound_deliveries(external_message_id);
GRANT SELECT ON public.outbound_deliveries TO authenticated;
GRANT ALL ON public.outbound_deliveries TO service_role;
ALTER TABLE public.outbound_deliveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.outbound_deliveries FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER trg_od_updated BEFORE UPDATE ON public.outbound_deliveries FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE public.delivery_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  delivery_id uuid NOT NULL REFERENCES public.outbound_deliveries(id) ON DELETE CASCADE,
  attempt integer NOT NULL,
  outcome text NOT NULL,
  http_status integer,
  error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (delivery_id, attempt)
);
GRANT SELECT ON public.delivery_attempts TO authenticated;
GRANT ALL ON public.delivery_attempts TO service_role;
ALTER TABLE public.delivery_attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.delivery_attempts FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE TABLE public.wallets (
  workspace_id uuid PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  balance numeric(14,4) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  currency text NOT NULL DEFAULT 'USD',
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.wallets TO authenticated;
GRANT ALL ON public.wallets TO service_role;
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.wallets FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE TABLE public.wallet_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system,
  kind text NOT NULL CHECK (kind IN ('credit','debit')),
  amount numeric(14,4) NOT NULL CHECK (amount > 0),
  balance_after numeric(14,4) NOT NULL,
  source text NOT NULL,
  reference text,
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'posted',
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);
GRANT SELECT ON public.wallet_transactions TO authenticated;
GRANT ALL ON public.wallet_transactions TO service_role;
ALTER TABLE public.wallet_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.wallet_transactions FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE TABLE public.usage_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  metric text NOT NULL,
  quantity numeric NOT NULL DEFAULT 1,
  cost numeric(14,6),
  cost_source text,
  provider text,
  reference text,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, idempotency_key)
);
GRANT SELECT ON public.usage_records TO authenticated;
GRANT ALL ON public.usage_records TO service_role;
ALTER TABLE public.usage_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.usage_records FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system,
  actor_id uuid,
  action text NOT NULL,
  target text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT ALL ON public.audit_logs TO service_role;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read" ON public.audit_logs FOR SELECT TO authenticated USING (public.has_workspace_role(workspace_id, auth.uid(), ARRAY['owner','admin']::public.workspace_role[]));

-- Atomic, idempotent wallet posting. Server (service_role) only.
CREATE OR REPLACE FUNCTION public.wallet_post(_ws uuid, _kind text, _amount numeric, _source text, _key text, _system public.business_system DEFAULT NULL, _reference text DEFAULT NULL, _actor uuid DEFAULT NULL)
RETURNS public.wallet_transactions LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w public.wallets; t public.wallet_transactions; nb numeric;
BEGIN
  IF _kind NOT IN ('credit','debit') OR _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'invalid transaction'; END IF;
  SELECT * INTO t FROM public.wallet_transactions WHERE workspace_id=_ws AND idempotency_key=_key;
  IF FOUND THEN RETURN t; END IF;
  INSERT INTO public.wallets(workspace_id) VALUES (_ws) ON CONFLICT DO NOTHING;
  SELECT * INTO w FROM public.wallets WHERE workspace_id=_ws FOR UPDATE;
  SELECT * INTO t FROM public.wallet_transactions WHERE workspace_id=_ws AND idempotency_key=_key;
  IF FOUND THEN RETURN t; END IF;
  nb := CASE WHEN _kind='credit' THEN w.balance + _amount ELSE w.balance - _amount END;
  IF nb < 0 THEN RAISE EXCEPTION 'insufficient_balance'; END IF;
  UPDATE public.wallets SET balance=nb, updated_at=now() WHERE workspace_id=_ws;
  INSERT INTO public.wallet_transactions(workspace_id, system, kind, amount, balance_after, source, reference, idempotency_key, actor_id)
    VALUES (_ws, _system, _kind, _amount, nb, _source, _reference, _key, _actor) RETURNING * INTO t;
  RETURN t;
END; $$;
REVOKE ALL ON FUNCTION public.wallet_post(uuid, text, numeric, text, text, public.business_system, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.wallet_post(uuid, text, numeric, text, text, public.business_system, text, uuid) TO service_role;