-- Keep the Dafter event contract narrow: order.updated represents business-data edits,
-- while a cancellation has its dedicated event and status-only changes are not echoed.
CREATE OR REPLACE FUNCTION public.capture_dafter_order_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE changed_business boolean;
BEGIN
  IF TG_OP='INSERT' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id,'order.created');
    RETURN NEW;
  END IF;

  changed_business := (to_jsonb(NEW) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle'])
                     IS DISTINCT FROM
                     (to_jsonb(OLD) - ARRAY['updated_at','status_updated_at','status_source','dafter_status','collected_amount','dafter_occurred_at','status','lifecycle']);
  IF NEW.status_source='dafter' AND NOT changed_business THEN
    RETURN NEW;
  END IF;
  IF OLD.status IS DISTINCT FROM NEW.status AND NEW.status::text='cancelled' THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id,'order.cancelled');
  ELSIF changed_business THEN
    PERFORM public.enqueue_dafter_order_event(NEW.id,'order.updated');
  END IF;
  RETURN NEW;
END $$;
