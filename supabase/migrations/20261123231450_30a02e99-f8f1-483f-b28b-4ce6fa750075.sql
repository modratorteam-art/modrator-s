CREATE TABLE IF NOT EXISTS public.system_inquiry_threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  title TEXT NOT NULL DEFAULT 'استفسار جديد',
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.system_inquiry_threads TO authenticated;
GRANT ALL ON public.system_inquiry_threads TO service_role;
ALTER TABLE public.system_inquiry_threads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read inquiry threads" ON public.system_inquiry_threads FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "members create inquiry threads" ON public.system_inquiry_threads FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND created_by = auth.uid());
CREATE POLICY "members rename inquiry threads" ON public.system_inquiry_threads FOR UPDATE TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "members delete inquiry threads" ON public.system_inquiry_threads FOR DELETE TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE INDEX IF NOT EXISTS system_inquiry_threads_scope_idx ON public.system_inquiry_threads (workspace_id, system, updated_at DESC);
CREATE TRIGGER system_inquiry_threads_updated_at BEFORE UPDATE ON public.system_inquiry_threads FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.system_inquiry_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id UUID NOT NULL REFERENCES public.system_inquiry_threads(id) ON DELETE CASCADE,
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner', 'assistant')),
  text TEXT NOT NULL,
  image_url TEXT,
  diagnosis JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.system_inquiry_messages TO authenticated;
GRANT ALL ON public.system_inquiry_messages TO service_role;
ALTER TABLE public.system_inquiry_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read inquiry messages" ON public.system_inquiry_messages FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "members add owner inquiry messages" ON public.system_inquiry_messages FOR INSERT TO authenticated
  WITH CHECK (
    role = 'owner' AND diagnosis IS NULL
    AND public.is_workspace_member(workspace_id, auth.uid())
    AND EXISTS (SELECT 1 FROM public.system_inquiry_threads t WHERE t.id = thread_id AND t.workspace_id = system_inquiry_messages.workspace_id AND t.system = system_inquiry_messages.system)
  );
CREATE INDEX IF NOT EXISTS system_inquiry_messages_thread_idx ON public.system_inquiry_messages (thread_id, created_at);

CREATE TABLE IF NOT EXISTS public.facebook_comment_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  page_id TEXT NOT NULL,
  comment_id TEXT NOT NULL UNIQUE,
  post_id TEXT,
  parent_id TEXT,
  from_id TEXT NOT NULL,
  from_name TEXT,
  message TEXT NOT NULL DEFAULT '',
  customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
  conversation_id UUID REFERENCES public.conversations(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'received',
  public_reply_id TEXT,
  private_reply_id TEXT,
  recipient_id TEXT,
  reply_source TEXT,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.facebook_comment_events TO authenticated;
GRANT ALL ON public.facebook_comment_events TO service_role;
ALTER TABLE public.facebook_comment_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read comment events" ON public.facebook_comment_events FOR SELECT TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE INDEX IF NOT EXISTS facebook_comment_events_scope_idx ON public.facebook_comment_events (workspace_id, system, created_at DESC);
CREATE TRIGGER facebook_comment_events_updated_at BEFORE UPDATE ON public.facebook_comment_events FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();