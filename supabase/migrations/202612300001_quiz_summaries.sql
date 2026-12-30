BEGIN;

CREATE INDEX participants_user_quiz ON public.participants(user_id, quiz_id)
  WHERE user_id IS NOT NULL;

-- One snapshot for visibility, question count and all participant totals.
-- The caller derives both the admin flag and the user ID from the server session.
CREATE FUNCTION public.quiz_standings(p_quiz_id UUID, p_admin BOOLEAN)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = public AS $$
  WITH totals AS (
    SELECT participants.id, participants.participant_number, participants.created_at,
      count(answers.id) AS answered_count,
      count(answers.id) FILTER (WHERE answers.is_correct IS NULL) AS pending_count,
      count(*) FILTER (WHERE answers.is_correct) AS correct_count,
      coalesce(sum(answers.points_awarded), 0) AS score
    FROM participants LEFT JOIN answers ON answers.participant_id = participants.id
    WHERE participants.quiz_id = p_quiz_id
    GROUP BY participants.id
  )
  SELECT jsonb_build_object(
    'total_count', (SELECT count(*) FROM questions WHERE quiz_id = p_quiz_id),
    'participants', coalesce((SELECT jsonb_agg(to_jsonb(totals) - 'created_at'
      ORDER BY created_at, id) FROM totals), '[]'::jsonb)
  ) FROM quizzes WHERE id = p_quiz_id AND (is_active OR p_admin)
$$;

CREATE FUNCTION public.player_progress(p_user_id UUID, p_quiz_id UUID DEFAULT NULL)
RETURNS JSONB LANGUAGE sql STABLE SET search_path = public AS $$
  WITH totals AS (
    SELECT participants.quiz_id,
      (SELECT count(*) FROM questions WHERE questions.quiz_id = participants.quiz_id) AS total_count,
      (SELECT count(*) FROM round_attempts WHERE participant_id = participants.id
        AND finished_at IS NOT NULL) AS finished_rounds,
      count(answers.id) AS answered_count,
      count(answers.id) FILTER (WHERE answers.is_correct IS NULL) AS pending_count,
      count(*) FILTER (WHERE answers.is_correct) AS correct_count,
      coalesce(sum(answers.points_awarded), 0) AS score
    FROM participants JOIN quizzes ON quizzes.id = participants.quiz_id
    LEFT JOIN answers ON answers.participant_id = participants.id
    WHERE participants.user_id = p_user_id AND quizzes.is_active
      AND (p_quiz_id IS NULL OR participants.quiz_id = p_quiz_id)
    GROUP BY participants.id
  ), progress AS (
    SELECT *, total_count > 0 AND answered_count >= total_count AS completed FROM totals
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'quiz_id', quiz_id, 'answered_count', answered_count, 'total_count', total_count,
    'pending_count', pending_count, 'completed', completed, 'finished_rounds', finished_rounds,
    'correct_count', CASE WHEN completed AND pending_count = 0 THEN correct_count END
  ) || CASE WHEN completed AND pending_count = 0 THEN jsonb_build_object('score', score)
    ELSE '{}'::jsonb END ORDER BY quiz_id), '[]'::jsonb) FROM progress
$$;

REVOKE ALL ON FUNCTION public.quiz_standings(UUID, BOOLEAN), public.player_progress(UUID, UUID)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.quiz_standings(UUID, BOOLEAN), public.player_progress(UUID, UUID)
  TO service_role;
COMMIT;
