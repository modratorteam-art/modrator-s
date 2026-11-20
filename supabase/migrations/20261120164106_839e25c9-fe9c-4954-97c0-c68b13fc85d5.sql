-- Order intake from conversations + delivery details
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS subtotal numeric,
  ADD COLUMN IF NOT EXISTS shipping_amount numeric,
  ADD COLUMN IF NOT EXISTS recipient_name text,
  ADD COLUMN IF NOT EXISTS phone text,
  ADD COLUMN IF NOT EXISTS shipping_address text,
  ADD COLUMN IF NOT EXISTS shipping_city text,
  ADD COLUMN IF NOT EXISTS notes text,
  ADD COLUMN IF NOT EXISTS is_test boolean NOT NULL DEFAULT false;

ALTER TABLE public.order_items ADD COLUMN IF NOT EXISTS total_price numeric;

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS address text,
  ADD COLUMN IF NOT EXISTS governorate text;

ALTER TABLE public.conversations
  ADD COLUMN IF NOT EXISTS order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS order_draft jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS default_shipping_fee numeric
  CHECK (default_shipping_fee IS NULL OR default_shipping_fee >= 0);

CREATE INDEX IF NOT EXISTS conversations_order_id_idx ON public.conversations(order_id);

-- Catalog images live in the private chat-media bucket under <workspace_id>/catalog/<file>; members may remove them.
CREATE POLICY "members delete catalog images" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'chat-media' AND (storage.foldername(name))[2] = 'catalog'
  AND public.is_workspace_member(((storage.foldername(name))[1])::uuid, auth.uid()));