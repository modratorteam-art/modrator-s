-- C: per-conversation lease lock with fencing token (never held across a DB transaction; network calls run between short statements)
CREATE TABLE public.conversation_leases (
  conversation_id uuid PRIMARY KEY REFERENCES public.conversations(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL,
  locked_by text,
  locked_until timestamptz NOT NULL DEFAULT 'epoch',
  fencing_token bigint NOT NULL DEFAULT 0,
  heartbeat_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.conversation_leases TO service_role;
ALTER TABLE public.conversation_leases ENABLE ROW LEVEL SECURITY;
CREATE INDEX conversation_leases_until_idx ON public.conversation_leases(locked_until);
CREATE TRIGGER update_conversation_leases_updated_at BEFORE UPDATE ON public.conversation_leases
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE OR REPLACE FUNCTION public.lease_caller_allowed(_conv uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE ws uuid;
BEGIN
  SELECT workspace_id INTO ws FROM public.conversations WHERE id = _conv;
  IF ws IS NULL THEN RETURN NULL; END IF;
  IF coalesce(auth.jwt()->>'role', '') = 'service_role' OR public.is_workspace_member(ws, auth.uid()) THEN RETURN ws; END IF;
  RETURN NULL;
END $$;

-- Returns the fencing token when acquired (re-entrant for the same owner keeps the token), NULL when busy.
CREATE OR REPLACE FUNCTION public.acquire_conversation_lease(_conv uuid, _owner text, _ttl_seconds int DEFAULT 90)
RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ws uuid; tok bigint; ttl int := greatest(5, least(coalesce(_ttl_seconds, 90), 300));
BEGIN
  ws := public.lease_caller_allowed(_conv);
  IF ws IS NULL THEN RAISE EXCEPTION 'conversation not accessible'; END IF;
  INSERT INTO public.conversation_leases AS l (conversation_id, workspace_id, locked_by, locked_until, fencing_token, heartbeat_at)
  VALUES (_conv, ws, _owner, now() + make_interval(secs => ttl), 1, now())
  ON CONFLICT (conversation_id) DO UPDATE
    SET locked_by = _owner,
        locked_until = now() + make_interval(secs => ttl),
        heartbeat_at = now(),
        fencing_token = CASE WHEN l.locked_by = _owner AND l.locked_until > now() THEN l.fencing_token ELSE l.fencing_token + 1 END
    WHERE l.locked_until <= now() OR l.locked_by = _owner OR l.locked_by IS NULL
  RETURNING fencing_token INTO tok;
  RETURN tok;
END $$;

CREATE OR REPLACE FUNCTION public.renew_conversation_lease(_conv uuid, _owner text, _token bigint, _ttl_seconds int DEFAULT 90)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int; ttl int := greatest(5, least(coalesce(_ttl_seconds, 90), 300));
BEGIN
  IF public.lease_caller_allowed(_conv) IS NULL THEN RETURN false; END IF;
  UPDATE public.conversation_leases SET locked_until = now() + make_interval(secs => ttl), heartbeat_at = now()
   WHERE conversation_id = _conv AND locked_by = _owner AND fencing_token = _token AND locked_until > now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;

CREATE OR REPLACE FUNCTION public.release_conversation_lease(_conv uuid, _owner text, _token bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF public.lease_caller_allowed(_conv) IS NULL THEN RETURN false; END IF;
  UPDATE public.conversation_leases SET locked_by = NULL, locked_until = now(), heartbeat_at = now()
   WHERE conversation_id = _conv AND locked_by = _owner AND fencing_token = _token;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;

REVOKE ALL ON FUNCTION public.lease_caller_allowed(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.acquire_conversation_lease(uuid, text, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.renew_conversation_lease(uuid, text, bigint, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.release_conversation_lease(uuid, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.acquire_conversation_lease(uuid, text, int) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.renew_conversation_lease(uuid, text, bigint, int) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.release_conversation_lease(uuid, text, bigint) TO authenticated, service_role;

-- D: configurable debounce window (ms) for quick consecutive customer messages
ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS reply_debounce_ms integer NOT NULL DEFAULT 1500;
ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_reply_debounce_ms_range CHECK (reply_debounce_ms BETWEEN 0 AND 5000);

-- E: indexes matching the per-message queries in the engine/ingestion path
CREATE INDEX IF NOT EXISTS customer_channels_lookup_idx ON public.customer_channels(workspace_id, system, channel, handle);
CREATE INDEX IF NOT EXISTS reply_drafts_event_node_idx ON public.reply_drafts(event_id, node_id);
CREATE INDEX IF NOT EXISTS reply_drafts_conv_status_idx ON public.reply_drafts(conversation_id, status);
CREATE INDEX IF NOT EXISTS guidance_cards_active_idx ON public.guidance_cards(workspace_id, system, status);
CREATE INDEX IF NOT EXISTS workflow_executions_conv_status_idx ON public.workflow_executions(conversation_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS workflow_executions_waiting_idx ON public.workflow_executions(status, updated_at) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS workflow_execution_steps_exec_idx ON public.workflow_execution_steps(execution_id, created_at);
CREATE INDEX IF NOT EXISTS guidance_decisions_conv_idx ON public.guidance_decisions(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_conversation_idx ON public.orders(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS orders_customer_idx ON public.orders(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_conversation_idx ON public.bookings(conversation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_customer_idx ON public.bookings(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS conversations_idle_idx ON public.conversations(last_message_at) WHERE status = 'open' AND is_test = false AND auto_reply_paused = false;
CREATE INDEX IF NOT EXISTS conversations_customer_channel_idx ON public.conversations(workspace_id, system, customer_id, channel, created_at DESC);
CREATE INDEX IF NOT EXISTS engine_events_conversation_idx ON public.engine_events(conversation_id, created_at DESC);