ALTER TABLE public.intent_evaluations
  ADD COLUMN IF NOT EXISTS situations jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS needs jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS topic_changed boolean NOT NULL DEFAULT false;