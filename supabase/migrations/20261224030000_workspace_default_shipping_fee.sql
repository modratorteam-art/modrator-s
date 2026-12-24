ALTER TABLE public.workspaces
  ADD COLUMN IF NOT EXISTS default_shipping_fee numeric(12,2)
  CHECK (default_shipping_fee IS NULL OR default_shipping_fee >= 0);
