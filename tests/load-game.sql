-- Each connection has its own identity, visit and independently committed commands.
SELECT app_users.id AS player, quizzes.id AS quiz, quiz_rounds.id AS round_id,
  gen_random_uuid() AS visit,
  (SELECT jsonb_object_agg(id::text, jsonb_build_object('text','Answer','stake',0))
    FROM questions WHERE quiz_id=quizzes.id) AS draft
FROM app_users CROSS JOIN quizzes JOIN quiz_rounds ON quiz_rounds.quiz_id=quizzes.id
WHERE app_users.vk_id=9000000+:client_id AND quizzes.slug='local-load'
\gset
SELECT round_turn(:player::uuid,:quiz::uuid,:visit::uuid,'enter');
SELECT round_turn(:player::uuid,:quiz::uuid,:visit::uuid,'start',:round_id::uuid);
SELECT round_turn(:player::uuid,:quiz::uuid,:visit::uuid,'save',:round_id::uuid,:draft::jsonb,1);
SELECT round_turn(:player::uuid,:quiz::uuid,:visit::uuid,'save',:round_id::uuid,:draft::jsonb,2);
SELECT round_turn(:player::uuid,:quiz::uuid,:visit::uuid,'submit',:round_id::uuid,:draft::jsonb,2);
SELECT player_progress(:player::uuid);
SELECT quiz_standings(:quiz::uuid,false);
