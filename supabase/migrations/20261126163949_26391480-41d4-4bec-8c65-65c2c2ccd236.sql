ALTER TABLE public.merge_info_entries ADD COLUMN notes TEXT NOT NULL DEFAULT '';
ALTER TABLE public.card_processing_runs ADD COLUMN input_text TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX card_processing_runs_version_unique ON public.card_processing_runs (card_id, card_version);
