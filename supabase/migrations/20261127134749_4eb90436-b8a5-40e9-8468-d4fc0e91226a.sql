ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
CREATE INDEX IF NOT EXISTS orders_customer_active_idx ON public.orders (customer_id, is_active, created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_customer_active_idx ON public.bookings (customer_id, is_active, created_at DESC);