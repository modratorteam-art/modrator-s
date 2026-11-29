ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS conversations_pause_reason_check;
ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS pause_reason_check;
ALTER TABLE public.conversations ADD CONSTRAINT conversations_pause_reason_check CHECK (pause_reason IS NULL OR length(btrim(pause_reason)) > 0);