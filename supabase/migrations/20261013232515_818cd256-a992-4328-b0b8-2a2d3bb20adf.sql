ALTER TABLE public.system_settings ADD COLUMN IF NOT EXISTS followup_settings jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.flows ADD COLUMN IF NOT EXISTS managed boolean NOT NULL DEFAULT false;
ALTER TABLE public.flows ADD COLUMN IF NOT EXISTS migrated_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS flows_one_managed_per_system ON public.flows (workspace_id, system) WHERE managed;