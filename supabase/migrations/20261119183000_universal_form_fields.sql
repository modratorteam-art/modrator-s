-- Owner-defined form fields for every form in the system.
CREATE OR REPLACE FUNCTION public.validate_data_field()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.scope NOT IN ('item','variant','customer','order','guidance','offer','faq') THEN RAISE EXCEPTION 'invalid field scope'; END IF;
  IF NEW.data_type NOT IN ('text','long_text','number','money','list','boolean','date') THEN RAISE EXCEPTION 'invalid field type'; END IF;
  IF NEW.field_key !~ '^[a-z][a-z0-9_]{1,40}$' THEN RAISE EXCEPTION 'invalid field key'; END IF;
  IF length(trim(NEW.label)) < 2 THEN RAISE EXCEPTION 'field name is required'; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.field_key <> OLD.field_key OR NEW.scope <> OLD.scope) THEN
    RAISE EXCEPTION 'field key and scope are permanent';
  END IF;
  RETURN NEW;
END; $$;

CREATE TABLE IF NOT EXISTS public.record_field_values (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  field_id uuid NOT NULL REFERENCES public.data_fields(id) ON DELETE CASCADE,
  scope text NOT NULL,
  record_id uuid NOT NULL,
  value text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (record_id, field_id)
);
CREATE INDEX IF NOT EXISTS record_field_values_ws ON public.record_field_values (workspace_id, system, scope);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.record_field_values TO authenticated;
GRANT ALL ON public.record_field_values TO service_role;
ALTER TABLE public.record_field_values ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.record_field_values FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.record_field_values FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members update" ON public.record_field_values FOR UPDATE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members delete" ON public.record_field_values FOR DELETE TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE TRIGGER update_record_field_values_updated_at BEFORE UPDATE ON public.record_field_values FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
