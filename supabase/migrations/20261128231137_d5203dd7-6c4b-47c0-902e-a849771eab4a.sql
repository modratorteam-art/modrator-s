ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'review';
ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'deferred';
ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'partially_delivered';
ALTER TYPE public.order_status ADD VALUE IF NOT EXISTS 'partially_returned';