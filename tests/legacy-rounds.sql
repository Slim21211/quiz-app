BEGIN;
DO $$
DECLARE user_id_value UUID; state JSONB;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.answers WHERE answer_text = 'Legacy answer' AND is_correct AND points_awarded = 1) THEN RAISE EXCEPTION 'Historical answer changed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.participants WHERE telegram_id = 9999 AND user_id IS NULL) THEN RAISE EXCEPTION 'Historical identity changed'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.round_attempts WHERE finish_reason = 'legacy' AND finished_at IS NOT NULL) THEN RAISE EXCEPTION 'Completed attempt was not migrated'; END IF;
  INSERT INTO public.app_users(vk_id,display_name) VALUES(9999,'VK user with same numeric ID') RETURNING id INTO user_id_value;
  IF EXISTS(SELECT 1 FROM public.participants WHERE user_id = user_id_value) THEN RAISE EXCEPTION 'Telegram ID was automatically linked to a different provider'; END IF;
  UPDATE public.participants SET user_id = user_id_value WHERE telegram_id = 9999;
  state := public.round_turn(user_id_value,'10000000-0000-4000-8000-000000000001',gen_random_uuid(),'enter');
  IF (state->>'completed')::BOOLEAN IS DISTINCT FROM true OR state->'questions' <> '[]' THEN RAISE EXCEPTION 'Historical completed quiz became replayable'; END IF;
END $$;
ROLLBACK;
