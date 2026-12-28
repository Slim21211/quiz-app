BEGIN;

ALTER TABLE public.questions
  ADD COLUMN answer_media_id UUID REFERENCES public.media_assets(id);

CREATE OR REPLACE FUNCTION public.validate_question_round()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.quiz_rounds WHERE id = NEW.round_id AND quiz_id = NEW.quiz_id) THEN
    RAISE EXCEPTION 'Invalid round';
  END IF;
  IF NEW.media_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.media_assets WHERE id = NEW.media_id AND quiz_id = NEW.quiz_id AND ready
  ) THEN
    RAISE EXCEPTION 'Invalid media';
  END IF;
  IF NEW.answer_media_id IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.media_assets WHERE id = NEW.answer_media_id AND quiz_id = NEW.quiz_id AND ready
  ) THEN
    RAISE EXCEPTION 'Invalid answer media';
  END IF;
  RETURN NEW;
END $$;

COMMIT;
