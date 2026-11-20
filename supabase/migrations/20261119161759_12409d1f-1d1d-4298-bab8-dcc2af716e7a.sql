UPDATE public.guidance_cards g
SET description = NULLIF(trim(concat_ws(E'\n', NULLIF(trim(g.description), ''), NULLIF(trim(g.do_text), ''), NULLIF(trim(g.instructions), ''), NULLIF(trim(g.activation_conditions), ''))), ''),
    resolve_text = NULLIF(trim(concat_ws(E'\n', NULLIF(trim(g.resolve_text), ''), NULLIF(trim(g.conflict_rules), ''))), ''),
    title = COALESCE(NULLIF(trim(g.title), ''), (SELECT s.name FROM public.guidance_situations s WHERE s.id = g.situation_ids[1]), 'بطاقة توجيه');

UPDATE public.guidance_cards SET description = '' WHERE description IS NULL;
ALTER TABLE public.guidance_cards ALTER COLUMN description SET DEFAULT '';
ALTER TABLE public.guidance_cards ALTER COLUMN description SET NOT NULL;
ALTER TABLE public.guidance_cards ALTER COLUMN title SET NOT NULL;

ALTER TABLE public.guidance_cards
  DROP COLUMN IF EXISTS do_text,
  DROP COLUMN IF EXISTS instructions,
  DROP COLUMN IF EXISTS activation_conditions,
  DROP COLUMN IF EXISTS conflict_rules,
  DROP COLUMN IF EXISTS kind,
  DROP COLUMN IF EXISTS priority;