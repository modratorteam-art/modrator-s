BEGIN;

CREATE INDEX IF NOT EXISTS dafter_outbox_active_order_event_idx
  ON public.dafter_outbox_events(order_id, event_type)
  WHERE status IN ('pending', 'processing', 'failed');

CREATE OR REPLACE FUNCTION public.enqueue_dafter_order_event(_order_id uuid, _event_type text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  o public.orders;
  w public.workspaces;
  iid uuid;
  eid uuid := gen_random_uuid();
  snapshot jsonb;
  existing_id uuid;
  item_count integer;
BEGIN
  IF _event_type NOT IN ('order.created', 'order.updated', 'order.cancelled') THEN
    RAISE EXCEPTION 'invalid_event_type';
  END IF;
  SELECT * INTO o FROM public.orders WHERE id = _order_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO w FROM public.workspaces WHERE id = o.workspace_id;
  PERFORM pg_advisory_xact_lock(pg_catalog.hashtextextended(o.id::text || ':' || _event_type, 0));
  SELECT count(*)::integer INTO item_count FROM public.order_items WHERE order_id = o.id AND workspace_id = o.workspace_id;

  IF _event_type IN ('order.created', 'order.updated') AND (item_count = 0 OR o.total IS NULL OR o.shipping_amount IS NULL) THEN
    PERFORM public.record_order_sync_status(
      o.id, 'send_failed', 'Dafter', pg_catalog.now(),
      CASE WHEN item_count = 0 THEN 'لا يمكن مزامنة طلب بلا أصناف محفوظة'
           WHEN o.shipping_amount IS NULL THEN 'رسوم الشحن غير محفوظة للطلب'
           ELSE 'إجمالي التحصيل غير محفوظ للطلب' END
    );
    RETURN;
  END IF;

  SELECT id INTO iid
  FROM public.dafter_workspace_installations
  WHERE workspace_id = o.workspace_id AND status = 'active'
  LIMIT 1;

  SELECT jsonb_build_object(
    'snapshot_version', 1,
    'installation_id', iid,
    'merchant', jsonb_build_object('workspace_id', w.id, 'store_name', coalesce(nullif(w.dafter_merchant_name, ''), w.name), 'contact_phone', w.dafter_merchant_phone),
    'order', jsonb_build_object('id', o.id, 'reference', o.reference, 'workspace_id', o.workspace_id, 'status', o.status, 'status_source', o.status_source, 'total', o.total, 'subtotal', o.subtotal, 'shipping_amount', o.shipping_amount, 'discount_amount', o.discount_amount, 'recipient_name', o.recipient_name, 'phone', o.phone, 'shipping_address', o.shipping_address, 'shipping_city', o.shipping_city, 'delivery_zone_id', o.delivery_zone_id),
    'customers', (SELECT jsonb_build_object('name', c.name, 'phone', c.phone, 'alternate_phone', c.alternate_phone, 'governorate', c.governorate, 'city', c.city, 'address', c.address, 'landmark', c.landmark) FROM public.customers c WHERE c.id = o.customer_id AND c.workspace_id = o.workspace_id),
    'shipping_regions', (SELECT jsonb_build_object('dafter_delivery_zone_id', r.dafter_delivery_zone_id) FROM public.shipping_regions r WHERE r.id = o.delivery_zone_id AND r.workspace_id = o.workspace_id),
    'order_items', coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'item_id', l.item_id, 'variant_id', l.variant_id, 'quantity', l.quantity, 'unit_price', l.unit_price, 'unit_cost', l.unit_cost, 'dafter_product_id', m.dafter_product_id, 'dafter_variant_id', m.dafter_variant_id) ORDER BY l.created_at, l.id) FROM public.order_items l LEFT JOIN public.dafter_item_mappings m ON m.workspace_id = l.workspace_id AND m.modrator_item_id = l.item_id AND m.modrator_variant_id IS NOT DISTINCT FROM l.variant_id WHERE l.order_id = o.id AND l.workspace_id = o.workspace_id), '[]'::jsonb)
  ) INTO snapshot;

  SELECT id INTO existing_id
  FROM public.dafter_outbox_events
  WHERE order_id = o.id AND event_type = _event_type AND status IN ('pending', 'processing', 'failed')
  ORDER BY created_at DESC, id DESC LIMIT 1;
  IF existing_id IS NOT NULL THEN
    UPDATE public.dafter_outbox_events
    SET payload = snapshot, installation_id = iid, updated_at = pg_catalog.now()
    WHERE id = existing_id;
    RETURN;
  END IF;

  INSERT INTO public.dafter_outbox_events(id, workspace_id, order_id, event_type, payload, idempotency_key, installation_id, capture_transaction)
  VALUES (eid, o.workspace_id, o.id, CASE WHEN o.status = 'cancelled' THEN 'order.cancelled' ELSE _event_type END, snapshot, 'modrator:order-event:' || eid::text, iid, txid_current())
  ON CONFLICT (order_id, capture_transaction) WHERE capture_transaction IS NOT NULL DO NOTHING;
END
$function$;

REVOKE ALL ON FUNCTION public.enqueue_dafter_order_event(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_dafter_order_event(uuid, text) TO service_role;

COMMIT;
