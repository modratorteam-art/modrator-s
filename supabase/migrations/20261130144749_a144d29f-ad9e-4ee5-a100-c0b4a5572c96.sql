
CREATE TABLE public.architecture_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  name text NOT NULL, version_number int NOT NULL DEFAULT 1, description text,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','archived')),
  is_locked boolean NOT NULL DEFAULT false, created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, version_number)
);
CREATE TABLE public.architecture_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  stage_code text NOT NULL, stage_name text NOT NULL, description text, philosophy text,
  order_index int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'draft', display_settings jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (architecture_version_id, stage_code)
);
CREATE TABLE public.architecture_paths (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  stage_id uuid NOT NULL REFERENCES public.architecture_stages(id) ON DELETE CASCADE,
  path_code text NOT NULL, path_name text NOT NULL, description text, philosophy text,
  order_index int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (architecture_version_id, path_code)
);
CREATE TABLE public.architecture_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  stage_id uuid NOT NULL REFERENCES public.architecture_stages(id) ON DELETE CASCADE,
  path_id uuid REFERENCES public.architecture_paths(id) ON DELETE CASCADE,
  line_code text NOT NULL, line_name text NOT NULL, description text, philosophy text,
  order_index int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (architecture_version_id, line_code)
);
CREATE TABLE public.architecture_nodes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  stage_id uuid NOT NULL REFERENCES public.architecture_stages(id) ON DELETE CASCADE,
  path_id uuid REFERENCES public.architecture_paths(id) ON DELETE SET NULL,
  line_id uuid REFERENCES public.architecture_lines(id) ON DELETE SET NULL,
  parent_node_id uuid REFERENCES public.architecture_nodes(id) ON DELETE SET NULL,
  node_code text NOT NULL, node_name text NOT NULL, short_name text, node_type text NOT NULL DEFAULT 'تنفيذ',
  execution_type text NOT NULL DEFAULT 'Code', philosophy text, description text, ai_objective text, ai_instructions text,
  input_format jsonb, output_format jsonb, display_settings jsonb NOT NULL DEFAULT '{}',
  order_index int NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (architecture_version_id, node_code)
);
CREATE TABLE public.architecture_data_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  source_code text NOT NULL, source_name text NOT NULL, source_type text NOT NULL DEFAULT 'database',
  description text, location_reference text, data_format text, status text NOT NULL DEFAULT 'draft',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (architecture_version_id, source_code)
);
CREATE TABLE public.architecture_data_fields (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  line_id uuid REFERENCES public.architecture_lines(id) ON DELETE SET NULL,
  field_code text NOT NULL, field_name text NOT NULL, field_category text NOT NULL, data_type text NOT NULL DEFAULT 'text',
  allowed_values jsonb, description text, is_required boolean NOT NULL DEFAULT false,
  primary_data_source_id uuid REFERENCES public.architecture_data_sources(id) ON DELETE SET NULL,
  order_index int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (architecture_version_id, field_code)
);
CREATE TABLE public.architecture_node_inputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id uuid NOT NULL REFERENCES public.architecture_nodes(id) ON DELETE CASCADE,
  input_code text NOT NULL, input_name text NOT NULL, description text, data_type text, data_format text,
  source_type text NOT NULL DEFAULT 'context', source_reference text, required boolean NOT NULL DEFAULT false,
  conditions text, example_value text, processing_notes text, order_index int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.architecture_node_outputs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id uuid NOT NULL REFERENCES public.architecture_nodes(id) ON DELETE CASCADE,
  output_code text NOT NULL, output_name text NOT NULL, description text, data_type text, data_format text,
  required boolean NOT NULL DEFAULT false, example_value text,
  destination_node_id uuid REFERENCES public.architecture_nodes(id) ON DELETE SET NULL,
  conditions text, order_index int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.architecture_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  source_node_id uuid NOT NULL REFERENCES public.architecture_nodes(id) ON DELETE CASCADE,
  target_node_id uuid NOT NULL REFERENCES public.architecture_nodes(id) ON DELETE CASCADE,
  connection_label text, connection_type text NOT NULL DEFAULT 'direct' CHECK (connection_type IN ('direct','conditional')),
  transition_condition text, order_index int NOT NULL DEFAULT 0, display_settings jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.architecture_node_data_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  node_id uuid NOT NULL REFERENCES public.architecture_nodes(id) ON DELETE CASCADE,
  data_source_id uuid NOT NULL REFERENCES public.architecture_data_sources(id) ON DELETE CASCADE,
  usage_description text, conditions text, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (node_id, data_source_id)
);
CREATE TABLE public.architecture_change_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  architecture_version_id uuid NOT NULL REFERENCES public.architecture_versions(id) ON DELETE CASCADE,
  entity_type text NOT NULL, entity_id uuid, operation text NOT NULL CHECK (operation IN ('create','update','delete','reorder')),
  old_value jsonb, new_value jsonb, changed_by uuid, changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON public.architecture_stages(architecture_version_id);
CREATE INDEX ON public.architecture_paths(stage_id);
CREATE INDEX ON public.architecture_lines(path_id);
CREATE INDEX ON public.architecture_nodes(architecture_version_id, stage_id);
CREATE INDEX ON public.architecture_node_inputs(node_id);
CREATE INDEX ON public.architecture_node_outputs(node_id);
CREATE INDEX ON public.architecture_connections(architecture_version_id);
CREATE INDEX ON public.architecture_change_logs(architecture_version_id, changed_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.architecture_versions, public.architecture_stages, public.architecture_paths,
  public.architecture_lines, public.architecture_nodes, public.architecture_data_sources, public.architecture_data_fields,
  public.architecture_node_inputs, public.architecture_node_outputs, public.architecture_connections,
  public.architecture_node_data_sources TO authenticated;
GRANT SELECT, INSERT ON public.architecture_change_logs TO authenticated;
GRANT ALL ON public.architecture_versions, public.architecture_stages, public.architecture_paths,
  public.architecture_lines, public.architecture_nodes, public.architecture_data_sources, public.architecture_data_fields,
  public.architecture_node_inputs, public.architecture_node_outputs, public.architecture_connections,
  public.architecture_node_data_sources, public.architecture_change_logs TO service_role;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['architecture_versions','architecture_stages','architecture_paths','architecture_lines','architecture_nodes',
    'architecture_data_sources','architecture_data_fields','architecture_connections'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "members manage %1$s" ON public.%1$I FOR ALL TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()))', t);
    EXECUTE format('CREATE TRIGGER %1$s_updated BEFORE UPDATE ON public.%1$I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['architecture_node_inputs','architecture_node_outputs','architecture_node_data_sources'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY "members manage %1$s" ON public.%1$I FOR ALL TO authenticated USING (EXISTS (SELECT 1 FROM public.architecture_nodes n WHERE n.id = node_id AND public.is_workspace_member(n.workspace_id, auth.uid()))) WITH CHECK (EXISTS (SELECT 1 FROM public.architecture_nodes n WHERE n.id = node_id AND public.is_workspace_member(n.workspace_id, auth.uid())))', t);
  END LOOP;
END $$;
CREATE TRIGGER architecture_node_inputs_updated BEFORE UPDATE ON public.architecture_node_inputs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER architecture_node_outputs_updated BEFORE UPDATE ON public.architecture_node_outputs FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
ALTER TABLE public.architecture_change_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read change logs" ON public.architecture_change_logs FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.architecture_versions v WHERE v.id = architecture_version_id AND public.is_workspace_member(v.workspace_id, auth.uid())));
CREATE POLICY "members write change logs" ON public.architecture_change_logs FOR INSERT TO authenticated
  WITH CHECK (changed_by = auth.uid() AND EXISTS (SELECT 1 FROM public.architecture_versions v WHERE v.id = architecture_version_id AND public.is_workspace_member(v.workspace_id, auth.uid())));
