ALTER TABLE public.intent_evaluations
  ADD COLUMN customer_id uuid REFERENCES public.customers(id),
  ADD COLUMN contradicting_evidence jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN change_reason text,
  ADD COLUMN recommended_action text,
  ADD COLUMN needs_human boolean NOT NULL DEFAULT false,
  ADD COLUMN item_id uuid REFERENCES public.catalog_items(id),
  ADD COLUMN order_id uuid REFERENCES public.orders(id),
  ADD COLUMN booking_id uuid REFERENCES public.bookings(id),
  ADD COLUMN rules_version text NOT NULL DEFAULT 'legacy',
  ADD COLUMN model text,
  ADD COLUMN input_hash text,
  ADD COLUMN signals jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS intent_eval_conv_idx ON public.intent_evaluations(conversation_id, created_at DESC);

CREATE TRIGGER scope_customer BEFORE INSERT ON public.intent_evaluations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('customers','customer_id');
CREATE TRIGGER scope_item BEFORE INSERT ON public.intent_evaluations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('catalog_items','item_id');
CREATE TRIGGER scope_order BEFORE INSERT ON public.intent_evaluations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('orders','order_id');
CREATE TRIGGER scope_booking BEFORE INSERT ON public.intent_evaluations FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('bookings','booking_id');

ALTER TABLE public.learning_cases ADD COLUMN intent_evaluation_id uuid REFERENCES public.intent_evaluations(id);

CREATE TABLE public.intent_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES public.workspaces(id),
  system public.business_system NOT NULL,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id),
  evaluation_id uuid NOT NULL REFERENCES public.intent_evaluations(id),
  learning_case_id uuid REFERENCES public.learning_cases(id),
  estimated_intent text,
  corrected_intent text NOT NULL,
  note text,
  source text NOT NULL DEFAULT 'user',
  reviewer_id uuid NOT NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.intent_reviews TO authenticated;
GRANT ALL ON public.intent_reviews TO service_role;
ALTER TABLE public.intent_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read" ON public.intent_reviews FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
CREATE POLICY "Members insert" ON public.intent_reviews FOR INSERT TO authenticated WITH CHECK (public.is_workspace_member(workspace_id, auth.uid()) AND reviewer_id = auth.uid());
CREATE TRIGGER scope_conv BEFORE INSERT ON public.intent_reviews FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('conversations','conversation_id');
CREATE TRIGGER scope_eval BEFORE INSERT ON public.intent_reviews FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('intent_evaluations','evaluation_id');
CREATE TRIGGER scope_lc BEFORE INSERT ON public.intent_reviews FOR EACH ROW EXECUTE FUNCTION public.check_same_scope('learning_cases','learning_case_id');