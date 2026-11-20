ALTER TABLE public.conversations ADD COLUMN is_test boolean NOT NULL DEFAULT false;
ALTER TABLE public.customers ADD COLUMN is_test boolean NOT NULL DEFAULT false;
ALTER TABLE public.messages ADD COLUMN simulated boolean NOT NULL DEFAULT false;
CREATE INDEX ON public.conversations(workspace_id, system, is_test);

ALTER TABLE public.reply_drafts DROP CONSTRAINT IF EXISTS reply_drafts_status_check;
ALTER TABLE public.reply_drafts ADD CONSTRAINT reply_drafts_status_check CHECK (status IN ('draft','needs_review','approved','sent','send_failed','cancelled','simulated_sent'));

-- Test flag is fixed at creation; test conversations only with test customers.
CREATE OR REPLACE FUNCTION public.guard_test_flag() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.is_test IS DISTINCT FROM OLD.is_test THEN RAISE EXCEPTION 'is_test cannot change'; END IF;
  IF TG_TABLE_NAME = 'conversations' AND NEW.customer_id IS NOT NULL
     AND (SELECT is_test FROM public.customers WHERE id = NEW.customer_id) IS DISTINCT FROM NEW.is_test THEN
    RAISE EXCEPTION 'test conversations must use test customers';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER guard_test BEFORE INSERT OR UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.guard_test_flag();
CREATE TRIGGER guard_test BEFORE INSERT OR UPDATE ON public.customers FOR EACH ROW EXECUTE FUNCTION public.guard_test_flag();

-- Test conversations can never create real outbound deliveries.
CREATE OR REPLACE FUNCTION public.block_test_delivery() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF (SELECT is_test FROM public.conversations WHERE id = NEW.conversation_id) THEN
    RAISE EXCEPTION 'test conversations cannot send real messages';
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER block_test BEFORE INSERT ON public.outbound_deliveries FOR EACH ROW EXECUTE FUNCTION public.block_test_delivery();

-- simulated_sent only by server, only on test conversations.
CREATE OR REPLACE FUNCTION public.guard_reply_status() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IN ('sent','send_failed','simulated_sent') AND auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'reply can only be marked sent by a channel adapter';
  END IF;
  IF NEW.status = 'simulated_sent' AND NOT COALESCE((SELECT is_test FROM public.conversations WHERE id = NEW.conversation_id), false) THEN
    RAISE EXCEPTION 'simulated send only for test conversations';
  END IF;
  IF NEW.status = 'sent' AND COALESCE((SELECT is_test FROM public.conversations WHERE id = NEW.conversation_id), false) THEN
    RAISE EXCEPTION 'test conversations cannot be marked as really sent';
  END IF;
  IF NEW.status = 'approved' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN
    NEW.approved_by := auth.uid(); NEW.approved_at := now();
  END IF;
  RETURN NEW;
END; $$;