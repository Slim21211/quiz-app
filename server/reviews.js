import { HttpError, textField, uuidField } from './security.js';
import { signMedia } from './rounds.js';

export async function signReviewMedia(database, checked, answers) {
  for (const answer of answers) {
    if (answer.question.media_id)
      answer.question.media = await signMedia(database, checked, answer.question.media_id);
    if (answer.question.answer_media_id)
      answer.question.answer_media = await signMedia(
        database,
        checked,
        answer.question.answer_media_id,
      );
  }
}

export async function reviewRoutes(action, request, response, database, checked, user, readRows) {
  if (!user) throw new HttpError(401, 'Войдите через ВК для просмотра результатов.');
  const body = request.body || {};
  if (action === 'round-result') {
    const result = checked(
      await database.rpc('personal_round_review', {
        p_user_id: user.id,
        p_quiz_id: uuidField(request.query.quizId),
        p_round_id: uuidField(request.query.roundId),
      }),
    );
    if (result.status === 'ready') {
      await signReviewMedia(database, checked, result.answers);
      result.answers.forEach((answer, index) => {
        answer.question.order_number = index + 1;
      });
    }
    return response.json(result);
  }
  if (action === 'answer-appeal') {
    const result = checked(
      await database.rpc('submit_answer_appeal', {
        p_user_id: user.id,
        p_answer_id: uuidField(body.answer_id),
        p_reason: textField(body.reason, 'Причина обращения', 1000),
      }),
    );
    return response.json({
      id: result.id,
      status: result.status,
      reason: result.reason,
      decision_note: result.decision_note,
    });
  }
  if (!user.is_admin) throw new HttpError(403, 'Доступ только для организатора.');
  if (action === 'resolve-appeal') {
    if (typeof body.accept !== 'boolean')
      throw new HttpError(400, 'Выберите решение по обращению.');
    const note = body.note ?? '';
    if (typeof note !== 'string' || note.length > 1000)
      throw new HttpError(400, 'Комментарий должен быть не длиннее 1000 символов.');
    checked(
      await database.rpc('resolve_answer_appeal', {
        p_admin_id: user.id,
        p_appeal_id: uuidField(body.id),
        p_accept: body.accept,
        p_note: note,
      }),
    );
    return response.json({ success: true });
  }
  return response.json(
    await readRows(
      database
        .from('answer_appeals')
        .select(
          'id,status,reason,decision_note,created_at,answer:answers!inner(id,answer_text,is_correct,participant:participants(participant_number),question:questions!inner(question_text,correct_answer,quiz_id))',
        )
        .eq('status', 'pending')
        .eq('answer.question.quiz_id', uuidField(request.query.quizId))
        .order('created_at')
        .order('id'),
    ),
  );
}
