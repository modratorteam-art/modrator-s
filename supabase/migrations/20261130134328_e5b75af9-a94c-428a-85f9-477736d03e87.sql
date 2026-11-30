ALTER TABLE public.channel_connections ADD COLUMN comment_auto_reply_enabled boolean NOT NULL DEFAULT false;
UPDATE public.channel_connections c SET comment_auto_reply_enabled = COALESCE(s.auto_reply_enabled AND s.active_reply_engine = 'engine2', false) FROM public.system_settings s WHERE c.workspace_id=s.workspace_id AND c.system=s.system AND c.channel='messenger';

DROP FUNCTION IF EXISTS public.set_reply_engine(uuid,text,boolean);
DROP FUNCTION IF EXISTS public.resolve_reply_conflict(uuid,public.business_system,text,text,text,text,text,uuid,uuid,text,text);
ALTER TABLE public.reply_drafts DROP COLUMN event_id, DROP COLUMN intent_evaluation_id, DROP COLUMN execution_id;
DROP TABLE public.engine2_steps, public.engine2_runs, public.engine2_prompts, public.engine2_media, public.guidance_cards_v2, public.guidance_decisions, public.reply_conditions_seeded, public.reply_conditions, public.intent_reviews, public.intent_evaluations, public.workflow_execution_steps, public.workflow_executions, public.flow_versions, public.flows, public.engine_events, public.conversation_leases, public.test_reply_reviews, public.system_inquiry_messages, public.system_inquiry_threads, public.system_settings;
DROP FUNCTION IF EXISTS public.acquire_conversation_lease(uuid,text,integer);
DROP FUNCTION IF EXISTS public.renew_conversation_lease(uuid,text,bigint,integer);
DROP FUNCTION IF EXISTS public.release_conversation_lease(uuid,text,bigint);
DROP FUNCTION IF EXISTS public.lease_caller_allowed(uuid);
DROP FUNCTION IF EXISTS public.seed_reply_conditions(uuid,public.business_system);
DROP FUNCTION IF EXISTS public.validate_engine2_media();
DROP FUNCTION IF EXISTS public.validate_guidance_card_v2();
DROP FUNCTION IF EXISTS public.guard_reply_engine_selection();
DROP FUNCTION IF EXISTS public.log_flow_change();

DELETE FROM public.reply_drafts WHERE origin='engine' OR status='simulated_sent';
DELETE FROM public.orders WHERE is_test=true;
DELETE FROM public.bookings WHERE conversation_id IN (SELECT id FROM public.conversations WHERE is_test=true);
DELETE FROM public.conversations WHERE is_test=true;
DELETE FROM public.customers WHERE is_test=true;
DELETE FROM public.messages WHERE simulated=true;
DELETE FROM public.conversation_events WHERE event IN ('auto_reply_paused','auto_reply_resumed');
DELETE FROM public.audit_logs WHERE action ~ '^(engine[.]|engine2[.]|intent[.]|workflow[.]|flows[.]|flow_versions[.]|guidance[.]|guidance_cards[.]|guidance_cards_v2[.]|reply[.]|test[.])';

DROP TRIGGER guard_test ON public.conversations;
DROP TRIGGER guard_test ON public.customers;
DROP TRIGGER block_test ON public.outbound_deliveries;
DROP TRIGGER conversations_clear_pause_reason ON public.conversations;
DROP FUNCTION public.guard_test_flag();
DROP FUNCTION public.block_test_delivery();
DROP FUNCTION public.clear_pause_reason();
CREATE OR REPLACE FUNCTION public.log_conversation_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
 IF NEW.status IS DISTINCT FROM OLD.status THEN
 INSERT INTO public.conversation_events(workspace_id,system,conversation_id,actor_id,event,details) VALUES(NEW.workspace_id,NEW.system,NEW.id,auth.uid(),'status_changed',jsonb_build_object('from',OLD.status,'to',NEW.status));
 END IF; RETURN NEW; END $$;
CREATE OR REPLACE FUNCTION public.queue_pixel_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ DECLARE k text; BEGIN
 IF TG_OP='INSERT' THEN k:='placed'; ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status::text IN ('delivered','returned') THEN k:=NEW.status::text; ELSE RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.meta_pixel_settings s WHERE s.workspace_id=NEW.workspace_id AND s.enabled) THEN RETURN NEW; END IF;
 INSERT INTO public.meta_pixel_events(workspace_id,order_id,kind,event_id) VALUES(NEW.workspace_id,NEW.id,k,NEW.id::text||':'||k) ON CONFLICT DO NOTHING; RETURN NEW; END $$;
ALTER TABLE public.conversations DROP COLUMN auto_reply_paused, DROP COLUMN pause_reason, DROP COLUMN order_draft, DROP COLUMN is_test;
ALTER TABLE public.customers DROP COLUMN is_test;
ALTER TABLE public.orders DROP COLUMN is_test;
ALTER TABLE public.messages DROP COLUMN simulated;

ALTER TABLE public.reply_drafts DROP COLUMN node_id, DROP COLUMN sources, DROP COLUMN hold_reason, DROP COLUMN mode, DROP COLUMN origin;
ALTER TABLE public.reply_drafts DROP CONSTRAINT reply_drafts_status_check;
ALTER TABLE public.reply_drafts ADD CONSTRAINT manual_outbox_status_check CHECK(status IN ('draft','needs_review','approved','sent','send_failed','cancelled'));
DROP TRIGGER guard_status ON public.reply_drafts;
DROP FUNCTION public.guard_reply_status();
ALTER TABLE public.reply_drafts RENAME TO manual_outbox;
ALTER TABLE public.outbound_deliveries RENAME COLUMN reply_draft_id TO manual_reply_id;
CREATE FUNCTION public.guard_manual_reply_status() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.status IN ('sent','send_failed') AND auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'manual reply can only be marked sent by a channel adapter'; END IF;
 IF NEW.status='approved' AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM 'approved') THEN NEW.approved_by:=auth.uid(); NEW.approved_at:=now(); END IF; RETURN NEW; END $$;
CREATE TRIGGER guard_status BEFORE INSERT OR UPDATE ON public.manual_outbox FOR EACH ROW EXECUTE FUNCTION public.guard_manual_reply_status();
REVOKE EXECUTE ON FUNCTION public.guard_manual_reply_status() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.guard_manual_reply_status() TO service_role;

DELETE FROM public.record_field_values WHERE scope IN ('guidance','offer','faq');
DELETE FROM public.data_fields WHERE scope IN ('guidance','offer','faq');
DROP TABLE public.workspace_knowledge, public.product_recommendations, public.shipping_rates;
DROP FUNCTION IF EXISTS public.log_knowledge_change();
DROP FUNCTION IF EXISTS public.validate_recommendation();
DROP FUNCTION IF EXISTS public.validate_shipping_rate();
CREATE OR REPLACE FUNCTION public.validate_data_field() RETURNS trigger LANGUAGE plpgsql SET search_path=public AS $$ BEGIN
 IF NEW.scope NOT IN ('item','variant','customer','order') THEN RAISE EXCEPTION 'invalid field scope'; END IF;
 IF NEW.data_type NOT IN ('text','long_text','number','money','list','boolean','date') THEN RAISE EXCEPTION 'invalid field type'; END IF;
 IF NEW.field_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'invalid field key'; END IF;
 IF length(trim(NEW.label))<2 THEN RAISE EXCEPTION 'field name is required'; END IF;
 IF TG_OP='UPDATE' AND (NEW.field_key<>OLD.field_key OR NEW.scope<>OLD.scope) THEN RAISE EXCEPTION 'field key and scope are permanent'; END IF; RETURN NEW; END $$;