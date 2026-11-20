CREATE TABLE public.test_reply_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE UNIQUE,
  verdict text NOT NULL CHECK (verdict IN ('approved','needs_edit')),
  reviewed_by uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.test_reply_reviews TO authenticated;
GRANT ALL ON public.test_reply_reviews TO service_role;
ALTER TABLE public.test_reply_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members read reviews" ON public.test_reply_reviews FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "members add reviews on test convs" ON public.test_reply_reviews FOR INSERT TO authenticated
  WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND reviewed_by = auth.uid()
    AND EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = conversation_id AND c.is_test AND c.workspace_id = test_reply_reviews.workspace_id)
    AND EXISTS (SELECT 1 FROM public.messages m WHERE m.id = message_id AND m.conversation_id = test_reply_reviews.conversation_id AND m.direction = 'outbound'));
CREATE POLICY "members change reviews" ON public.test_reply_reviews FOR UPDATE TO authenticated
  USING (public.is_workspace_member(workspace_id, auth.uid())) WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND reviewed_by = auth.uid());
CREATE TRIGGER test_reply_reviews_updated BEFORE UPDATE ON public.test_reply_reviews FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();