-- Disposable PostgreSQL only. Both schema scripts must already be applied.
BEGIN;
DO $$
DECLARE quiz_id_value UUID; first_round UUID; second_round UUID; first_question UUID; second_question UUID;
  user_id_value UUID; other_user UUID; participant_id_value UUID;
  visit UUID := gen_random_uuid(); second_visit UUID := gen_random_uuid(); state JSONB; saved_deadline TEXT; blocked BOOLEAN;
BEGIN
  quiz_id_value := (public.create_round_quiz('Round test','round-test')->>'id')::UUID;
  SELECT id INTO first_round FROM public.quiz_rounds WHERE quiz_id = quiz_id_value;
  INSERT INTO public.quiz_rounds(quiz_id,name,order_number,duration_seconds,stake_mode) VALUES(quiz_id_value,'Final',2,60,'bonus') RETURNING id INTO second_round;
  INSERT INTO public.questions(quiz_id,round_id,question_text,correct_answer,order_number,auto_check,accepted_answers)
    VALUES(quiz_id_value,first_round,'First','Ёлочные шары',1,true,ARRAY['Шары на ёлку']) RETURNING id INTO first_question;
  INSERT INTO public.questions(quiz_id,round_id,question_text,correct_answer,order_number,points,is_bonus)
    VALUES(quiz_id_value,second_round,'Second','Secret manual answer',2,2,true) RETURNING id INTO second_question;
  UPDATE public.quizzes SET is_active = true WHERE id = quiz_id_value;
  INSERT INTO public.app_users(vk_id,display_name) VALUES(12345,'Player') RETURNING id INTO user_id_value;
  INSERT INTO public.app_users(vk_id,display_name) VALUES(67890,'Other player') RETURNING id INTO other_user;
  state := public.round_turn(user_id_value,quiz_id_value,visit,'enter');
  IF state->'attempt' <> 'null' OR state->'questions' <> '[]' THEN RAISE EXCEPTION 'Questions leaked before start'; END IF;
  SELECT id INTO participant_id_value FROM public.participants WHERE user_id = user_id_value;
  blocked := false;
  BEGIN
    UPDATE public.quiz_rounds SET duration_seconds = 120 WHERE id = first_round;
  EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Round edits were allowed after join'; END IF;
  blocked := false;
  BEGIN state := public.round_turn(user_id_value,quiz_id_value,visit,'start',second_round);
  EXCEPTION WHEN raise_exception THEN blocked := true; END;
  IF NOT blocked THEN RAISE EXCEPTION 'Future round opened'; END IF;
  state := public.round_turn(user_id_value,quiz_id_value,visit,'start',first_round);
  saved_deadline := state->'attempt'->>'deadline';
  IF state::TEXT LIKE '%correct_answer%' OR state::TEXT LIKE '%Ёлочные%' OR jsonb_array_length(state->'questions') <> 1 THEN RAISE EXCEPTION 'Private/future content leaked'; END IF;
  state := public.round_turn(user_id_value,quiz_id_value,visit,'start',first_round);
  IF state->'attempt'->>'deadline' <> saved_deadline THEN RAISE EXCEPTION 'Timer restarted'; END IF;
  state := public.round_turn(user_id_value,quiz_id_value,visit,'save',first_round,jsonb_build_object(first_question::TEXT,jsonb_build_object('text','  ШАРЫ на елку  ','stake',0)),2);
  state := public.round_turn(user_id_value,quiz_id_value,visit,'save',first_round,jsonb_build_object(first_question::TEXT,jsonb_build_object('text','stale','stake',0)),1);
  IF state->'attempt'->'draft'->first_question::TEXT->>'text' <> '  ШАРЫ на елку  ' THEN RAISE EXCEPTION 'Stale save replaced draft'; END IF;
  state := public.round_turn(user_id_value,quiz_id_value,second_visit,'enter');
  IF state->'attempt' <> 'null' OR state->'round'->>'id' <> second_round::TEXT THEN RAISE EXCEPTION 'Reload did not forfeit round'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.answers WHERE participant_id = participant_id_value AND question_id = first_question AND is_correct = true AND points_awarded = 1) THEN RAISE EXCEPTION 'Saved draft/alias not graded'; END IF;
  state := public.round_turn(user_id_value,quiz_id_value,second_visit,'acknowledge',first_round);
  state := public.round_turn(user_id_value,quiz_id_value,second_visit,'start',second_round);
  state := public.round_turn(user_id_value,quiz_id_value,second_visit,'submit',second_round,jsonb_build_object(second_question::TEXT,jsonb_build_object('text','Manual response','stake',2)),1);
  IF (state->>'completed')::BOOLEAN IS DISTINCT FROM true THEN RAISE EXCEPTION 'Quiz not finished'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.answers WHERE participant_id = participant_id_value AND question_id = second_question AND is_correct IS NULL) THEN RAISE EXCEPTION 'Manual response auto-graded'; END IF;
  state := public.player_progress(user_id_value,quiz_id_value)->0;
  IF (state->>'finished_rounds')::int IS DISTINCT FROM 2 OR state ? 'score' OR state->>'correct_count' IS NOT NULL
    OR state->>'pending_count' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Invalid pending summary'; END IF;
  IF public.player_progress(other_user) IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Unexpected progress'; END IF;
  UPDATE public.answers SET is_correct = true WHERE participant_id = participant_id_value AND question_id = second_question;
  IF (SELECT points_awarded FROM public.answers WHERE participant_id = participant_id_value AND question_id = second_question) <> 4 THEN RAISE EXCEPTION 'Bonus stake not counted'; END IF;
  UPDATE public.answers SET is_correct = false WHERE participant_id = participant_id_value AND question_id = second_question;
  IF (SELECT points_awarded FROM public.answers WHERE participant_id = participant_id_value AND question_id = second_question) <> -2 THEN RAISE EXCEPTION 'Penalty not counted'; END IF;
  state := public.quiz_standings(quiz_id_value, false);
  IF state#>>'{participants,0,score}' IS DISTINCT FROM '-1' OR state->>'total_count' IS DISTINCT FROM '2'
    OR state::text LIKE '%answer_text%' OR state::text LIKE '%user_id%' THEN RAISE EXCEPTION 'Invalid standings'; END IF;
  IF public.player_progress(user_id_value)#>>'{0,score}' IS DISTINCT FROM '-1' THEN RAISE EXCEPTION 'Invalid total'; END IF;
  UPDATE public.quizzes SET is_active = false WHERE id = quiz_id_value;
  IF public.quiz_standings(quiz_id_value,false) IS NOT NULL OR public.quiz_standings(quiz_id_value,true) IS NULL
    OR public.player_progress(user_id_value) <> '[]'::jsonb THEN RAISE EXCEPTION 'Invalid hidden quiz access'; END IF;
  UPDATE public.quizzes SET is_active = true WHERE id = quiz_id_value;
  state := public.round_turn(user_id_value,quiz_id_value,second_visit,'submit',second_round,'{}',99);
  IF (SELECT answer_text FROM public.answers WHERE participant_id = participant_id_value AND question_id = second_question) <> 'Manual response' THEN RAISE EXCEPTION 'Submitted answer changed'; END IF;
  state := public.round_turn(other_user,quiz_id_value,visit,'enter');
  IF state->'attempt' <> 'null' OR state->'questions' <> '[]' THEN RAISE EXCEPTION 'Another participant sees the round'; END IF;
  state := public.round_turn(other_user,quiz_id_value,visit,'start',first_round);
  UPDATE public.round_attempts SET deadline = clock_timestamp() - interval '1 second' WHERE participant_id = (SELECT id FROM public.participants WHERE user_id = other_user);
  state := public.round_turn(other_user,quiz_id_value,visit,'save',first_round,jsonb_build_object(first_question::TEXT,jsonb_build_object('text','Ёлочные шары','stake',0)),1);
  IF EXISTS(SELECT 1 FROM public.answers JOIN public.participants ON participants.id = answers.participant_id WHERE user_id = other_user AND answer_text <> '') THEN RAISE EXCEPTION 'Late answer accepted'; END IF;
  IF has_function_privilege('anon','public.round_turn(uuid,uuid,uuid,text,uuid,jsonb,integer,text)','EXECUTE') OR has_table_privilege('authenticated','public.app_users','SELECT') THEN RAISE EXCEPTION 'Client bypass exists'; END IF;
END $$;
ROLLBACK;

-- Both client roles must go through the application API, including after an upgrade.
DO $$
DECLARE
  client_role TEXT;
  relation_name TEXT;
  routine_id OID;
BEGIN
  FOREACH client_role IN ARRAY ARRAY['anon','authenticated'] LOOP
    FOREACH relation_name IN ARRAY ARRAY['app_users','app_sessions','participants','answers',
      'questions','quizzes','quiz_rounds','round_attempts','answer_appeals','media_assets',
      'shown_questions','request_limits'] LOOP
      IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = ('public.' || relation_name)::regclass)
        OR has_table_privilege(client_role, 'public.' || relation_name, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
        OR has_any_column_privilege(client_role, 'public.' || relation_name, 'SELECT,INSERT,UPDATE') THEN
        RAISE EXCEPTION 'Unexpected client access for % on %', client_role, relation_name;
      END IF;
    END LOOP;
    FOR routine_id IN SELECT oid FROM pg_proc WHERE pronamespace = 'public'::regnamespace
      AND proname IN ('round_turn','quiz_turn','create_round_quiz','personal_round_review',
        'submit_answer_appeal','resolve_answer_appeal','consume_rate_limit','player_progress','quiz_standings') LOOP
      IF has_function_privilege(client_role, routine_id, 'EXECUTE') THEN
        RAISE EXCEPTION 'Unexpected client access to %', routine_id::regprocedure;
      END IF;
    END LOOP;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'quiz-media' AND public IS FALSE) THEN
    RAISE EXCEPTION 'Private media bucket required';
  END IF;
END $$;
