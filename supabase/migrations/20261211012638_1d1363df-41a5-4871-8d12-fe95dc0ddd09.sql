REVOKE EXECUTE ON FUNCTION public.seed_data_transfer_reference(uuid) FROM authenticated;
CREATE INDEX dafter_mapping_item_idx ON public.dafter_item_mappings(modrator_item_id);
CREATE INDEX dafter_mapping_variant_idx ON public.dafter_item_mappings(modrator_variant_id);