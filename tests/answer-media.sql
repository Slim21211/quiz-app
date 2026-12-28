-- Disposable PostgreSQL only. No production data is modified.
BEGIN;
DO $$
DECLARE
  quiz_identifier UUID;
  other_quiz UUID;
  round_identifier UUID;
  question_identifier UUID;
  asset_identifier UUID;
  unfinished_asset UUID;
  foreign_asset UUID;
  user_identifier UUID;
  visit_identifier UUID := gen_random_uuid();
  state JSONB;
  blocked BOOLEAN;
BEGIN
  IF EXISTS(SELECT 1 FROM public.questions WHERE answer_media_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Migration changed existing questions';
  END IF;
  quiz_identifier := (public.create_round_quiz('Answer media test','answer-media-test')->>'id')::UUID;
  other_quiz := (public.create_round_quiz('Other media test','other-media-test')->>'id')::UUID;
  SELECT id INTO round_identifier FROM public.quiz_rounds WHERE quiz_id = quiz_identifier;
  INSERT INTO public.media_assets(quiz_id,object_path,content_type,size_bytes,ready)
    VALUES(quiz_identifier,quiz_identifier::TEXT || '/private-answer.png','image/png',100,true)
    RETURNING id INTO asset_identifier;
  INSERT INTO public.media_assets(quiz_id,object_path,content_type,size_bytes,ready)
    VALUES(quiz_identifier,quiz_identifier::TEXT || '/unfinished.mp3','audio/mpeg',100,false)
    RETURNING id INTO unfinished_asset;
  INSERT INTO public.media_assets(quiz_id,object_path,content_type,size_bytes,ready)
    VALUES(other_quiz,other_quiz::TEXT || '/foreign.mp3','audio/mpeg',100,true)
    RETURNING id INTO foreign_asset;
  INSERT INTO public.questions(quiz_id,round_id,question_text,correct_answer,order_number,answer_media_id)
    VALUES(quiz_identifier,round_identifier,'Question','Reference',1,asset_identifier)
    RETURNING id INTO question_identifier;
  blocked := false;
  BEGIN
    UPDATE public.questions SET answer_media_id = unfinished_asset WHERE id = question_identifier;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Invalid answer media' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Unconfirmed media accepted'; END IF;
  blocked := false;
  BEGIN
    UPDATE public.questions SET answer_media_id = foreign_asset WHERE id = question_identifier;
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'Invalid answer media' THEN RAISE; END IF;
    blocked := true;
  END;
  IF NOT blocked THEN RAISE EXCEPTION 'Another quiz media accepted'; END IF;
  UPDATE public.questions SET answer_media_id = NULL WHERE id = question_identifier;
  UPDATE public.questions SET answer_media_id = asset_identifier WHERE id = question_identifier;
  UPDATE public.quizzes SET is_active = true WHERE id = quiz_identifier;
  INSERT INTO public.app_users(vk_id,display_name) VALUES(987654321,'Media player') RETURNING id INTO user_identifier;
  state := public.round_turn(user_identifier,quiz_identifier,visit_identifier,'enter');
  state := public.round_turn(user_identifier,quiz_identifier,visit_identifier,'start',round_identifier);
  IF state::TEXT LIKE '%answer_media%' OR state::TEXT LIKE '%' || asset_identifier::TEXT || '%'
    OR state::TEXT LIKE '%private-answer%' THEN
    RAISE EXCEPTION 'Answer media leaked into active round';
  END IF;
  IF has_table_privilege('anon','public.media_assets','SELECT')
    OR has_table_privilege('authenticated','public.questions','SELECT') THEN
    RAISE EXCEPTION 'Private media is readable directly';
  END IF;
END $$;
ROLLBACK;
