-- Apply after supabase-schema.sql. Existing identities and answers are preserved.
BEGIN;

CREATE TABLE public.app_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  vk_id BIGINT UNIQUE NOT NULL CHECK (vk_id > 0),
  display_name TEXT NOT NULL,
  is_admin BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE public.app_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.participants ALTER COLUMN telegram_id DROP NOT NULL;
ALTER TABLE public.participants ADD COLUMN user_id UUID REFERENCES public.app_users(id);
CREATE UNIQUE INDEX participants_quiz_user ON public.participants(quiz_id, user_id);
CREATE INDEX app_sessions_expiry ON public.app_sessions(expires_at);

CREATE TABLE public.quiz_rounds (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  instructions TEXT NOT NULL DEFAULT '' CHECK (length(instructions) <= 4000),
  order_number INTEGER NOT NULL CHECK (order_number > 0),
  duration_seconds INTEGER NOT NULL DEFAULT 300 CHECK (duration_seconds BETWEEN 15 AND 3600),
  stake_mode TEXT NOT NULL DEFAULT 'none' CHECK (stake_mode IN ('none', 'bonus', 'points')),
  UNIQUE(quiz_id, order_number)
);
INSERT INTO public.quiz_rounds(quiz_id, name, order_number, duration_seconds)
SELECT quizzes.id, 'Основной раунд', 1, least(3600, greatest(60, count(questions.id) * 60))
FROM public.quizzes LEFT JOIN public.questions ON questions.quiz_id = quizzes.id GROUP BY quizzes.id;

ALTER TABLE public.questions ADD COLUMN round_id UUID REFERENCES public.quiz_rounds(id);
ALTER TABLE public.questions DISABLE TRIGGER guard_quiz_questions;
UPDATE public.questions SET round_id = quiz_rounds.id FROM public.quiz_rounds WHERE questions.quiz_id = quiz_rounds.quiz_id;
ALTER TABLE public.questions ENABLE TRIGGER guard_quiz_questions;
ALTER TABLE public.questions ALTER COLUMN round_id SET NOT NULL;
ALTER TABLE public.questions ADD COLUMN answer_format TEXT NOT NULL DEFAULT 'text' CHECK(answer_format IN ('text', 'letter', 'parts', 'matching'));
ALTER TABLE public.questions ADD COLUMN options TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.questions ADD COLUMN field_labels TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.questions ADD COLUMN accepted_answers TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.questions ADD COLUMN auto_check BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.questions ADD COLUMN points INTEGER NOT NULL DEFAULT 1 CHECK(points BETWEEN 1 AND 10);
ALTER TABLE public.questions ADD COLUMN is_bonus BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.questions ADD COLUMN explanation TEXT NOT NULL DEFAULT '';

CREATE TABLE public.media_assets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  object_path TEXT UNIQUE NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes BIGINT NOT NULL CHECK(size_bytes BETWEEN 1 AND 52428800),
  ready BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.questions ADD COLUMN media_id UUID REFERENCES public.media_assets(id);

CREATE TABLE public.round_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  participant_id UUID NOT NULL REFERENCES public.participants(id) ON DELETE CASCADE,
  round_id UUID NOT NULL REFERENCES public.quiz_rounds(id),
  visit_id UUID NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  deadline TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ,
  finish_reason TEXT CHECK(finish_reason IN ('submit', 'exit', 'timeout', 'legacy')),
  draft JSONB NOT NULL DEFAULT '{}',
  revision INTEGER NOT NULL DEFAULT 0,
  UNIQUE(participant_id, round_id)
);
ALTER TABLE public.answers ADD COLUMN stake INTEGER NOT NULL DEFAULT 0 CHECK(stake BETWEEN 0 AND 2);
ALTER TABLE public.answers ADD COLUMN points_awarded INTEGER;
UPDATE public.answers SET points_awarded = CASE WHEN is_correct THEN 1 WHEN is_correct = false THEN 0 END;

-- Historical completed attempts remain complete, including after manual VK linking.
INSERT INTO public.round_attempts(participant_id, round_id, visit_id, deadline, finished_at, finish_reason)
SELECT participants.id, quiz_rounds.id, gen_random_uuid(), now(), now(), 'legacy'
FROM public.participants JOIN public.quiz_rounds ON quiz_rounds.quiz_id = participants.quiz_id
WHERE (SELECT count(*) FROM public.answers WHERE participant_id = participants.id) =
      (SELECT count(*) FROM public.questions WHERE quiz_id = participants.quiz_id)
AND EXISTS(SELECT 1 FROM public.questions WHERE quiz_id = participants.quiz_id);

CREATE FUNCTION public.guard_round_content() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE target_quiz UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN target_quiz := OLD.quiz_id; ELSE target_quiz := NEW.quiz_id; END IF;
  PERFORM id FROM public.quizzes WHERE id = target_quiz FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.quizzes WHERE id = target_quiz AND is_active) THEN RAISE EXCEPTION 'Hide quiz before editing'; END IF;
  IF EXISTS(SELECT 1 FROM public.participants WHERE quiz_id = target_quiz) THEN
    RAISE EXCEPTION 'Content is locked';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.quiz_id IS DISTINCT FROM OLD.quiz_id THEN RAISE EXCEPTION 'Cannot move content'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
CREATE TRIGGER guard_round_content BEFORE INSERT OR UPDATE OR DELETE ON public.quiz_rounds FOR EACH ROW EXECUTE FUNCTION public.guard_round_content();
DROP TRIGGER guard_quiz_questions ON public.questions;
CREATE TRIGGER guard_quiz_questions BEFORE INSERT OR UPDATE OR DELETE ON public.questions FOR EACH ROW EXECUTE FUNCTION public.guard_round_content();

CREATE OR REPLACE FUNCTION public.guard_quiz_publication() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.is_active AND (NOT EXISTS(SELECT 1 FROM public.quiz_rounds WHERE quiz_id = NEW.id)
    OR EXISTS(SELECT 1 FROM public.quiz_rounds WHERE quiz_id = NEW.id AND NOT EXISTS(SELECT 1 FROM public.questions WHERE round_id = quiz_rounds.id))) THEN
    RAISE EXCEPTION 'Add questions before publishing';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.validate_question_round() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.quiz_rounds WHERE id = NEW.round_id AND quiz_id = NEW.quiz_id) THEN RAISE EXCEPTION 'Invalid round'; END IF;
  IF NEW.media_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.media_assets WHERE id = NEW.media_id AND quiz_id = NEW.quiz_id AND ready) THEN RAISE EXCEPTION 'Invalid media'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER validate_question_round BEFORE INSERT OR UPDATE ON public.questions FOR EACH ROW EXECUTE FUNCTION public.validate_question_round();

CREATE FUNCTION public.create_round_quiz(p_name TEXT,p_slug TEXT) RETURNS JSONB LANGUAGE plpgsql SET search_path = public AS $$
DECLARE created_quiz public.quizzes%ROWTYPE;
BEGIN
  INSERT INTO public.quizzes(name,slug,is_active) VALUES(p_name,p_slug,false) RETURNING * INTO created_quiz;
  INSERT INTO public.quiz_rounds(quiz_id,name,order_number) VALUES(created_quiz.id,'Основной раунд',1);
  RETURN to_jsonb(created_quiz);
END $$;
REVOKE ALL ON FUNCTION public.create_round_quiz(TEXT,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.create_round_quiz(TEXT,TEXT) TO service_role;

CREATE FUNCTION public.answer_points() RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
DECLARE base_points INTEGER; mode_value TEXT;
BEGIN
  SELECT questions.points, quiz_rounds.stake_mode INTO base_points, mode_value FROM public.questions JOIN public.quiz_rounds ON quiz_rounds.id = questions.round_id WHERE questions.id = NEW.question_id;
  IF mode_value = 'none' THEN NEW.stake := 0; END IF;
  NEW.points_awarded := CASE WHEN NEW.is_correct IS NULL THEN NULL
    WHEN NEW.is_correct THEN CASE mode_value WHEN 'bonus' THEN base_points + NEW.stake WHEN 'points' THEN greatest(base_points, NEW.stake) ELSE base_points END
    ELSE -NEW.stake END;
  RETURN NEW;
END $$;
CREATE TRIGGER answer_points BEFORE INSERT OR UPDATE ON public.answers FOR EACH ROW EXECUTE FUNCTION public.answer_points();

CREATE FUNCTION public.normalize_quiz_answer(source TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
 SELECT regexp_replace(replace(translate(lower(trim(source)), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя'), 'ё', 'е'), '\s+', ' ', 'g')
$$;

-- Service-only: all mutations lock the participant before inspecting a round.
CREATE FUNCTION public.round_turn(p_user_id UUID, p_quiz_id UUID, p_visit_id UUID,
  p_action TEXT, p_round_id UUID DEFAULT NULL, p_answers JSONB DEFAULT '{}', p_revision INTEGER DEFAULT 0,
  p_name TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql SET search_path = public AS $$
DECLARE player public.participants%ROWTYPE; attempt public.round_attempts%ROWTYPE;
  next_round public.quiz_rounds%ROWTYPE; question_record RECORD; answer_value JSONB;
  answer_string TEXT; grade BOOLEAN; stake_value INTEGER; current_time_value TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF p_action NOT IN ('enter','start','save','submit','exit','state') THEN RAISE EXCEPTION 'Invalid action'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.quizzes WHERE id = p_quiz_id AND is_active) THEN RAISE EXCEPTION 'Quiz is not active'; END IF;
  IF jsonb_typeof(p_answers) <> 'object' OR octet_length(p_answers::TEXT) > 120000 OR p_revision < 0 THEN RAISE EXCEPTION 'Invalid draft'; END IF;
  IF p_action = 'enter' THEN
    INSERT INTO public.participants(quiz_id, user_id, participant_number)
      VALUES(p_quiz_id, p_user_id, left(coalesce(nullif(trim(p_name),''),'Участник'),80)) ON CONFLICT(quiz_id,user_id) DO NOTHING;
  END IF;
  SELECT * INTO STRICT player FROM public.participants WHERE quiz_id = p_quiz_id AND user_id = p_user_id FOR UPDATE;
  current_time_value := clock_timestamp();
  SELECT * INTO attempt FROM public.round_attempts WHERE participant_id = player.id AND finished_at IS NULL FOR UPDATE;
  IF attempt.id IS NOT NULL THEN
    IF p_action <> 'enter' AND attempt.visit_id <> p_visit_id THEN RAISE EXCEPTION 'Round belongs to another visit'; END IF;
    IF p_action IN ('save','submit','exit') AND (attempt.visit_id <> p_visit_id OR attempt.round_id IS DISTINCT FROM p_round_id) THEN RAISE EXCEPTION 'Round belongs to another visit'; END IF;
    IF current_time_value < attempt.deadline AND attempt.visit_id = p_visit_id AND p_action IN ('save','submit','exit') AND p_revision > attempt.revision THEN
      -- Only known question IDs and bounded single-line fields are accepted.
      FOR question_record IN SELECT key, value FROM jsonb_each(p_answers) LOOP
        IF NOT EXISTS(SELECT 1 FROM public.questions WHERE id::TEXT = question_record.key AND round_id = attempt.round_id)
          OR jsonb_typeof(question_record.value) <> 'object'
          OR jsonb_typeof(question_record.value->'text') <> 'string'
          OR length(question_record.value->>'text') > 2000
          OR (question_record.value->>'text') ~ E'[\n\r]'
          OR coalesce(question_record.value->>'stake','0') NOT IN ('0','1','2') THEN RAISE EXCEPTION 'Invalid answer'; END IF;
      END LOOP;
      UPDATE public.round_attempts SET draft = p_answers, revision = p_revision WHERE id = attempt.id RETURNING * INTO attempt;
    END IF;
    IF current_time_value >= attempt.deadline OR p_action IN ('submit','exit') OR (p_action = 'enter' AND attempt.visit_id <> p_visit_id) THEN
      FOR question_record IN SELECT * FROM public.questions WHERE round_id = attempt.round_id ORDER BY order_number LOOP
        answer_value := attempt.draft->question_record.id::TEXT;
        answer_string := coalesce(answer_value->>'text','');
        stake_value := coalesce(answer_value->>'stake','0')::INTEGER;
        grade := CASE WHEN trim(answer_string) = '' THEN false WHEN question_record.auto_check THEN
          EXISTS(SELECT 1 FROM unnest(array_prepend(question_record.correct_answer,question_record.accepted_answers)) accepted WHERE public.normalize_quiz_answer(accepted) = public.normalize_quiz_answer(answer_string)) ELSE NULL END;
        INSERT INTO public.answers(participant_id, question_id, answer_text, is_correct, stake)
          VALUES(player.id,question_record.id,answer_string,grade,stake_value) ON CONFLICT(participant_id,question_id) DO NOTHING;
      END LOOP;
      UPDATE public.round_attempts SET finished_at = current_time_value, finish_reason = CASE WHEN current_time_value >= deadline THEN 'timeout' WHEN p_action = 'submit' THEN 'submit' ELSE 'exit' END WHERE id = attempt.id;
      attempt := NULL;
    END IF;
  END IF;
  SELECT * INTO next_round FROM public.quiz_rounds WHERE quiz_id = p_quiz_id
    AND NOT EXISTS(SELECT 1 FROM public.round_attempts WHERE participant_id = player.id AND round_id = quiz_rounds.id AND finished_at IS NOT NULL)
    ORDER BY order_number LIMIT 1;
  IF p_action = 'start' AND attempt.id IS NULL THEN
    IF next_round.id IS DISTINCT FROM p_round_id OR next_round.id IS NULL THEN RAISE EXCEPTION 'Invalid next round'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.questions WHERE round_id = next_round.id) THEN RAISE EXCEPTION 'Empty round'; END IF;
    INSERT INTO public.round_attempts(participant_id,round_id,visit_id,deadline,draft)
      VALUES(player.id,next_round.id,p_visit_id,current_time_value + make_interval(secs => next_round.duration_seconds),
        coalesce((SELECT jsonb_object_agg(question_id::TEXT,jsonb_build_object('text',answer_text,'stake',stake)) FROM public.answers JOIN public.questions ON questions.id = answers.question_id WHERE participant_id = player.id AND round_id = next_round.id),'{}'))
      RETURNING * INTO attempt;
  END IF;
  RETURN jsonb_build_object('server_time',clock_timestamp(),'completed',next_round.id IS NULL,
    'round',to_jsonb(next_round),'attempt',CASE WHEN attempt.id IS NULL THEN NULL ELSE jsonb_build_object('id',attempt.id,'deadline',attempt.deadline,'draft',attempt.draft,'revision',attempt.revision) END,
    'questions',CASE WHEN attempt.id IS NULL THEN '[]'::JSONB ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'question_text',question_text,'order_number',order_number,'answer_format',answer_format,'options',options,'field_labels',field_labels,'points',points,'is_bonus',is_bonus,'media_id',media_id,'locked',EXISTS(SELECT 1 FROM public.answers WHERE participant_id = player.id AND question_id = questions.id)) ORDER BY is_bonus, order_number) FROM public.questions WHERE round_id = attempt.round_id),'[]') END);
END $$;

DO $$ DECLARE table_name TEXT; BEGIN
  FOREACH table_name IN ARRAY ARRAY['app_users','app_sessions','quiz_rounds','round_attempts','media_assets'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',table_name);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',table_name);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',table_name);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.round_turn(UUID,UUID,UUID,TEXT,UUID,JSONB,INTEGER,TEXT) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.round_turn(UUID,UUID,UUID,TEXT,UUID,JSONB,INTEGER,TEXT) TO service_role;
INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES('quiz-media','quiz-media',false,52428800,ARRAY['image/jpeg','image/png','image/webp','audio/mpeg','audio/mp4','audio/ogg','video/mp4','video/webm'])
ON CONFLICT(id) DO NOTHING;
COMMIT;
