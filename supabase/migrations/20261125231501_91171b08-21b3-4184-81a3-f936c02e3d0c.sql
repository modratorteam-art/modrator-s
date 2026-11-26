ALTER TABLE public.intent_reviews DROP COLUMN IF EXISTS learning_case_id;
DROP TRIGGER IF EXISTS scope_lc ON public.intent_reviews;
DROP TABLE IF EXISTS public.learning_cases CASCADE;
DROP TABLE IF EXISTS public.account_policies CASCADE;
DROP TABLE IF EXISTS public.guidance_situations CASCADE;
DROP FUNCTION IF EXISTS public.stamp_learning_review() CASCADE;
DROP FUNCTION IF EXISTS public.validate_account_policy() CASCADE;