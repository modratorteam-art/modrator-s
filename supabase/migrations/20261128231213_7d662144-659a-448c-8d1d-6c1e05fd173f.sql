ALTER TABLE public.orders ADD COLUMN lifecycle text NOT NULL DEFAULT 'active';
CREATE OR REPLACE FUNCTION public.set_order_lifecycle() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN
 NEW.lifecycle := CASE WHEN NEW.status::text IN ('delivered','returned','cancelled','partially_delivered','partially_returned') THEN 'closed' ELSE 'active' END;
 RETURN NEW;
END $$;
CREATE TRIGGER set_order_lifecycle BEFORE INSERT OR UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.set_order_lifecycle();
UPDATE public.orders SET lifecycle = CASE WHEN status::text IN ('delivered','returned','cancelled','partially_delivered','partially_returned') THEN 'closed' ELSE 'active' END;
COMMENT ON COLUMN public.orders.lifecycle IS 'Order lifecycle derived from status; separate from is_active AI visibility.';