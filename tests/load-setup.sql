-- Only the isolated cluster created by scripts/test-database.mjs.
DO $$
DECLARE target UUID; first_round UUID;
BEGIN
  target := (public.create_round_quiz('Local load test','local-load')->>'id')::UUID;
  SELECT id INTO first_round FROM public.quiz_rounds WHERE quiz_id = target;
  UPDATE public.quiz_rounds SET duration_seconds = 300 WHERE id = first_round;
  INSERT INTO public.questions(quiz_id, round_id, question_text, correct_answer, order_number, auto_check)
    SELECT target, first_round, 'Question ' || position, 'Answer', position, true
    FROM generate_series(1,10) AS position;
  UPDATE public.quizzes SET is_active = true WHERE id = target;
  INSERT INTO public.app_users(vk_id, display_name)
    SELECT 9000000 + player, 'Player ' || player FROM generate_series(0,39) AS player;
END $$;
