BEGIN;

ALTER TABLE public.answers ADD COLUMN check_method TEXT CHECK(check_method IN ('exact','normalized','typo','manual','empty','unmatched'));
ALTER TABLE public.round_attempts ADD COLUMN reviewed_at TIMESTAMPTZ;
-- Previously finished rounds remain acknowledged; grades are never rewritten.
UPDATE public.round_attempts SET reviewed_at = finished_at WHERE finished_at IS NOT NULL;

CREATE TABLE public.answer_appeals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  answer_id UUID UNIQUE NOT NULL REFERENCES public.answers(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.app_users(id),
  reason TEXT NOT NULL CHECK(length(trim(reason)) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected')),
  decision_note TEXT NOT NULL DEFAULT '' CHECK(length(decision_note) <= 1000),
  reviewed_by UUID REFERENCES public.app_users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX answer_appeals_pending ON public.answer_appeals(created_at) WHERE status = 'pending';
ALTER TABLE public.answer_appeals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.answer_appeals FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.answer_appeals TO service_role;

CREATE OR REPLACE FUNCTION public.normalize_quiz_answer(source TEXT) RETURNS TEXT LANGUAGE sql IMMUTABLE AS $$
  SELECT trim(regexp_replace(regexp_replace(replace(translate(lower(normalize(source,NFKC)),
    'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ','абвгдеежзийклмнопрстуфхцчшщъыьэюя'),'ё','е'),
    '[[:punct:]«»“”„…—–−’‘]', ' ', 'g'), '\s+', ' ', 'g'))
$$;

CREATE FUNCTION public.quiz_numeric_tokens(source TEXT) RETURNS TEXT[] LANGUAGE sql IMMUTABLE AS $$
  SELECT coalesce(array_agg(replace(translate(matches[1],'−–—','---'),',','.') ORDER BY position), '{}')
  FROM regexp_matches(source, '([+−–—-]?[0-9]+([.,][0-9]+)?)', 'g') WITH ORDINALITY AS found(matches,position)
$$;

CREATE FUNCTION public.quiz_single_typo(answer TEXT, expected TEXT) RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE answer_length INTEGER := length(answer); expected_length INTEGER := length(expected); position INTEGER := 1;
BEGIN
  IF least(answer_length,expected_length) < 5 OR greatest(answer_length,expected_length) > 64
    OR abs(answer_length-expected_length) > 1 OR answer ~ '[0-9]' OR expected ~ '[0-9]' THEN RETURN false; END IF;
  WHILE position <= least(answer_length,expected_length) AND substr(answer,position,1) = substr(expected,position,1) LOOP position := position+1; END LOOP;
  IF answer_length = expected_length THEN
    RETURN substr(answer,position+1) = substr(expected,position+1)
      OR (substr(answer,position,1) = substr(expected,position+1,1) AND substr(answer,position+1,1) = substr(expected,position,1)
        AND substr(answer,position+2) = substr(expected,position+2));
  ELSIF answer_length > expected_length THEN RETURN substr(answer,position+1) = substr(expected,position);
  ELSE RETURN substr(answer,position) = substr(expected,position+1); END IF;
END $$;

CREATE FUNCTION public.quiz_answer_words(source TEXT, format TEXT) RETURNS TEXT[] LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE words TEXT[] := regexp_split_to_array(public.normalize_quiz_answer(source),'\s+');
BEGIN
  IF format IN ('text','parts') AND cardinality(words) > 1 THEN words := array_remove(words,'и'); END IF;
  RETURN words;
END $$;

CREATE FUNCTION public.quiz_answer_match(answer TEXT, expected TEXT, aliases TEXT[], format TEXT) RETURNS TEXT LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE candidate TEXT; answer_words TEXT[]; expected_words TEXT[]; position INTEGER; differences INTEGER; eligible BOOLEAN;
BEGIN
  IF trim(answer) = '' THEN RETURN NULL; END IF;
  FOREACH candidate IN ARRAY array_prepend(expected,aliases) LOOP
    IF trim(answer) = trim(candidate) THEN RETURN 'exact'; END IF;
  END LOOP;
  IF public.normalize_quiz_answer(answer) = '' THEN RETURN NULL; END IF;
  answer_words := public.quiz_answer_words(answer,format);
  FOREACH candidate IN ARRAY array_prepend(expected,aliases) LOOP
    IF public.quiz_numeric_tokens(answer) = public.quiz_numeric_tokens(candidate)
      AND answer_words = public.quiz_answer_words(candidate,format) THEN RETURN 'normalized'; END IF;
  END LOOP;
  IF format NOT IN ('text','parts') THEN RETURN NULL; END IF;
  FOREACH candidate IN ARRAY array_prepend(expected,aliases) LOOP
    IF public.quiz_numeric_tokens(answer) <> public.quiz_numeric_tokens(candidate) THEN CONTINUE; END IF;
    expected_words := public.quiz_answer_words(candidate,format);
    IF cardinality(answer_words) <> cardinality(expected_words) THEN CONTINUE; END IF;
    differences := 0; eligible := true;
    FOR position IN 1..cardinality(answer_words) LOOP
      IF answer_words[position] <> expected_words[position] THEN
        differences := differences+1;
        IF differences > 1 OR NOT public.quiz_single_typo(answer_words[position],expected_words[position]) THEN eligible := false; EXIT; END IF;
      END IF;
    END LOOP;
    IF eligible AND differences = 1 THEN
      RETURN 'typo';
    END IF;
  END LOOP;
  RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION public.round_turn(p_user_id UUID, p_quiz_id UUID, p_visit_id UUID,
  p_action TEXT, p_round_id UUID DEFAULT NULL, p_answers JSONB DEFAULT '{}', p_revision INTEGER DEFAULT 0,
  p_name TEXT DEFAULT NULL) RETURNS JSONB LANGUAGE plpgsql SET search_path = public AS $$
DECLARE player public.participants%ROWTYPE; attempt public.round_attempts%ROWTYPE;
  next_round public.quiz_rounds%ROWTYPE; review_round public.quiz_rounds%ROWTYPE; grade_method TEXT; question_record RECORD; answer_value JSONB;
  answer_string TEXT; grade BOOLEAN; stake_value INTEGER; current_time_value TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF p_action NOT IN ('enter','start','save','submit','exit','state','acknowledge') THEN RAISE EXCEPTION 'Invalid action'; END IF;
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
        grade_method := CASE WHEN trim(answer_string) = '' THEN 'empty' WHEN question_record.auto_check THEN
          coalesce(public.quiz_answer_match(answer_string,question_record.correct_answer,question_record.accepted_answers,question_record.answer_format),'unmatched') ELSE NULL END;
        grade := CASE WHEN grade_method IN ('empty','unmatched') THEN false WHEN grade_method IS NOT NULL THEN true ELSE NULL END;
        INSERT INTO public.answers(participant_id, question_id, answer_text, is_correct, stake, check_method)
          VALUES(player.id,question_record.id,answer_string,grade,stake_value,grade_method) ON CONFLICT(participant_id,question_id) DO NOTHING;
      END LOOP;
      UPDATE public.round_attempts SET finished_at = current_time_value, finish_reason = CASE WHEN current_time_value >= deadline THEN 'timeout' WHEN p_action = 'submit' THEN 'submit' ELSE 'exit' END WHERE id = attempt.id;
      attempt := NULL;
    END IF;
  END IF;
  SELECT quiz_rounds.* INTO review_round FROM public.quiz_rounds
    JOIN public.round_attempts ON round_attempts.round_id = quiz_rounds.id
    WHERE round_attempts.participant_id = player.id AND round_attempts.finished_at IS NOT NULL AND round_attempts.reviewed_at IS NULL
    ORDER BY quiz_rounds.order_number LIMIT 1;
  IF p_action = 'acknowledge' THEN
    IF review_round.id IS NULL OR p_round_id IS DISTINCT FROM review_round.id THEN RAISE EXCEPTION 'Invalid round review'; END IF;
    IF EXISTS(SELECT 1 FROM public.answers JOIN public.questions ON questions.id = answers.question_id WHERE answers.participant_id = player.id AND questions.round_id = review_round.id AND answers.is_correct IS NULL) THEN RAISE EXCEPTION 'Round review pending'; END IF;
    UPDATE public.round_attempts SET reviewed_at = clock_timestamp() WHERE participant_id = player.id AND round_id = review_round.id;
    review_round := NULL;
  END IF;
  SELECT * INTO next_round FROM public.quiz_rounds WHERE quiz_id = p_quiz_id
    AND NOT EXISTS(SELECT 1 FROM public.round_attempts WHERE participant_id = player.id AND round_id = quiz_rounds.id AND finished_at IS NOT NULL)
    ORDER BY order_number LIMIT 1;
  IF p_action = 'start' AND review_round.id IS NOT NULL THEN RAISE EXCEPTION 'Review round before continuing'; END IF;
  IF p_action = 'start' AND attempt.id IS NULL THEN
    IF next_round.id IS DISTINCT FROM p_round_id OR next_round.id IS NULL THEN RAISE EXCEPTION 'Invalid next round'; END IF;
    IF NOT EXISTS(SELECT 1 FROM public.questions WHERE round_id = next_round.id) THEN RAISE EXCEPTION 'Empty round'; END IF;
    INSERT INTO public.round_attempts(participant_id,round_id,visit_id,deadline,draft)
      VALUES(player.id,next_round.id,p_visit_id,current_time_value + make_interval(secs => next_round.duration_seconds),
        coalesce((SELECT jsonb_object_agg(question_id::TEXT,jsonb_build_object('text',answer_text,'stake',stake)) FROM public.answers JOIN public.questions ON questions.id = answers.question_id WHERE participant_id = player.id AND round_id = next_round.id),'{}'))
      RETURNING * INTO attempt;
  END IF;
  RETURN jsonb_build_object('server_time',clock_timestamp(),'completed',next_round.id IS NULL,
    'review_round',to_jsonb(review_round),'round',to_jsonb(next_round),'attempt',CASE WHEN attempt.id IS NULL THEN NULL ELSE jsonb_build_object('id',attempt.id,'deadline',attempt.deadline,'draft',attempt.draft,'revision',attempt.revision) END,
    'questions',CASE WHEN attempt.id IS NULL THEN '[]'::JSONB ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('id',id,'question_text',question_text,'order_number',order_number,'answer_format',answer_format,'options',options,'field_labels',field_labels,'points',points,'is_bonus',is_bonus,'media_id',media_id,'locked',EXISTS(SELECT 1 FROM public.answers WHERE participant_id = player.id AND question_id = questions.id)) ORDER BY is_bonus, order_number) FROM public.questions WHERE round_id = attempt.round_id),'[]') END);
END $$;

CREATE FUNCTION public.personal_round_review(p_user_id UUID,p_quiz_id UUID,p_round_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE player_id UUID; selected_round public.quiz_rounds%ROWTYPE; round_attempt public.round_attempts%ROWTYPE;
  round_summary JSONB; overall_summary JSONB; details JSONB;
BEGIN
  SELECT participants.id INTO player_id FROM public.participants JOIN public.quizzes ON quizzes.id = participants.quiz_id
    WHERE participants.user_id = p_user_id AND participants.quiz_id = p_quiz_id AND quizzes.is_active;
  IF player_id IS NULL THEN RETURN jsonb_build_object('status','not_started'); END IF;
  SELECT * INTO selected_round FROM public.quiz_rounds WHERE id = p_round_id AND quiz_id = p_quiz_id;
  IF selected_round.id IS NULL THEN RETURN jsonb_build_object('status','not_started'); END IF;
  SELECT * INTO round_attempt FROM public.round_attempts WHERE participant_id = player_id AND round_id = p_round_id;
  IF round_attempt.finished_at IS NULL THEN RETURN jsonb_build_object('status','in_progress'); END IF;
  IF (SELECT count(*) FROM public.answers JOIN public.questions ON questions.id = answers.question_id WHERE participant_id = player_id AND questions.round_id = p_round_id)
    <> (SELECT count(*) FROM public.questions WHERE round_id = p_round_id) THEN RETURN jsonb_build_object('status','pending'); END IF;
  IF EXISTS(SELECT 1 FROM public.answers JOIN public.questions ON questions.id = answers.question_id
    WHERE participant_id = player_id AND questions.round_id = p_round_id AND is_correct IS NULL) THEN RETURN jsonb_build_object('status','pending'); END IF;
  SELECT jsonb_build_object('correct_count',count(*) FILTER(WHERE is_correct),'total_count',count(*),'score',coalesce(sum(points_awarded),0))
    INTO round_summary FROM public.answers JOIN public.questions ON questions.id = answers.question_id WHERE participant_id = player_id AND questions.round_id = p_round_id;
  SELECT jsonb_build_object('correct_count',count(*) FILTER(WHERE answers.is_correct),'total_count',count(*),'score',coalesce(sum(answers.points_awarded),0))
    INTO overall_summary FROM public.answers JOIN public.questions ON questions.id = answers.question_id
    JOIN public.round_attempts ON round_attempts.round_id = questions.round_id AND round_attempts.participant_id = player_id
    WHERE answers.participant_id = player_id AND round_attempts.finished_at IS NOT NULL;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',answers.id,'answer_text',answer_text,'is_correct',is_correct,'points_awarded',points_awarded,'check_method',check_method,
    'appeal',(SELECT jsonb_build_object('id',id,'status',status,'reason',reason,'decision_note',decision_note) FROM public.answer_appeals WHERE answer_id = answers.id),
    'question',jsonb_build_object('id',questions.id,'question_text',question_text,'correct_answer',correct_answer,'explanation',explanation,'order_number',questions.order_number,
      'options',options,'media_id',media_id,'answer_media_id',answer_media_id)) ORDER BY questions.is_bonus,questions.order_number),'[]')
    INTO details FROM public.answers JOIN public.questions ON questions.id = answers.question_id WHERE participant_id = player_id AND questions.round_id = p_round_id;
  RETURN jsonb_build_object('status','ready','round',to_jsonb(selected_round),'summary',round_summary,'overall',overall_summary,'answers',details);
END $$;

CREATE FUNCTION public.submit_answer_appeal(p_user_id UUID,p_answer_id UUID,p_reason TEXT)
RETURNS JSONB LANGUAGE plpgsql SET search_path = public AS $$
DECLARE target public.answers%ROWTYPE; result public.answer_appeals%ROWTYPE;
BEGIN
  IF p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Invalid appeal reason'; END IF;
  SELECT answers.* INTO target FROM public.answers JOIN public.participants ON participants.id = answers.participant_id
    JOIN public.questions ON questions.id = answers.question_id JOIN public.quizzes ON quizzes.id = questions.quiz_id
    JOIN public.round_attempts ON round_attempts.participant_id = participants.id AND round_attempts.round_id = questions.round_id
    WHERE answers.id = p_answer_id AND participants.user_id = p_user_id AND round_attempts.finished_at IS NOT NULL AND quizzes.is_active FOR UPDATE OF answers;
  IF target.id IS NULL THEN RAISE EXCEPTION 'Answer is not available'; END IF;
  SELECT * INTO result FROM public.answer_appeals WHERE answer_id = target.id;
  IF result.id IS NOT NULL THEN RETURN to_jsonb(result); END IF;
  IF target.is_correct IS DISTINCT FROM false THEN RAISE EXCEPTION 'Answer cannot be appealed'; END IF;
  INSERT INTO public.answer_appeals(answer_id,user_id,reason) VALUES(target.id,p_user_id,trim(p_reason)) RETURNING * INTO result;
  RETURN to_jsonb(result);
END $$;

CREATE FUNCTION public.resolve_answer_appeal(p_admin_id UUID,p_appeal_id UUID,p_accept BOOLEAN,p_note TEXT DEFAULT '')
RETURNS JSONB LANGUAGE plpgsql SET search_path = public AS $$
DECLARE result public.answer_appeals%ROWTYPE;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.app_users WHERE id = p_admin_id AND is_admin) THEN RAISE EXCEPTION 'Admin required'; END IF;
  IF p_accept IS NULL OR p_note IS NULL OR length(p_note) > 1000 THEN RAISE EXCEPTION 'Invalid appeal decision'; END IF;
  SELECT * INTO result FROM public.answer_appeals WHERE id = p_appeal_id FOR UPDATE;
  IF result.id IS NULL OR result.status <> 'pending' THEN RAISE EXCEPTION 'Appeal is already resolved'; END IF;
  IF p_accept THEN UPDATE public.answers SET is_correct = true, check_method = 'manual' WHERE id = result.answer_id; END IF;
  UPDATE public.answer_appeals SET status = CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END, decision_note = trim(p_note), reviewed_by = p_admin_id, resolved_at = clock_timestamp()
    WHERE id = p_appeal_id RETURNING * INTO result;
  RETURN to_jsonb(result);
END $$;

REVOKE ALL ON FUNCTION public.personal_round_review(UUID,UUID,UUID), public.submit_answer_appeal(UUID,UUID,TEXT), public.resolve_answer_appeal(UUID,UUID,BOOLEAN,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.personal_round_review(UUID,UUID,UUID), public.submit_answer_appeal(UUID,UUID,TEXT), public.resolve_answer_appeal(UUID,UUID,BOOLEAN,TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.quiz_answer_match(TEXT,TEXT,TEXT[],TEXT), public.quiz_answer_words(TEXT,TEXT),public.quiz_numeric_tokens(TEXT),public.quiz_single_typo(TEXT,TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quiz_answer_match(TEXT,TEXT,TEXT[],TEXT), public.quiz_answer_words(TEXT,TEXT),public.quiz_numeric_tokens(TEXT),public.quiz_single_typo(TEXT,TEXT) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
