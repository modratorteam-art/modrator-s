ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS pause_reason text;
ALTER TABLE public.conversations DROP CONSTRAINT IF EXISTS conversations_pause_reason_check;
ALTER TABLE public.conversations ADD CONSTRAINT conversations_pause_reason_check CHECK (pause_reason IS NULL OR pause_reason IN ('followup_timeout'));

CREATE OR REPLACE FUNCTION public.clear_pause_reason()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  -- A reason only describes the current pause: unpausing always clears it.
  IF NEW.auto_reply_paused = false THEN NEW.pause_reason := NULL; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS conversations_clear_pause_reason ON public.conversations;
CREATE TRIGGER conversations_clear_pause_reason BEFORE INSERT OR UPDATE ON public.conversations
FOR EACH ROW EXECUTE FUNCTION public.clear_pause_reason();