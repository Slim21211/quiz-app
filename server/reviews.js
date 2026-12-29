import { HttpError, textField, uuidField } from './security.js';
import { signMedia, signMediaCollection } from './rounds.js';

export async function signReviewMedia(database, checked, answers) {
  const identifiers = [
    ...new Set(
      answers.flatMap(({ question }) =>
        [question.media_id, question.answer_media_id].filter(Boolean),
      ),
    ),
  ];
  const byId = new Map();
  // Bound the length of the PostgREST filter even for large quizzes.
  for (let offset = 0; offset < identifiers.length; offset += 80) {
    const batch = identifiers.slice(offset, offset + 80);
    const assets =
      batch.length === 1
        ? [await signMedia(database, checked, batch[0])]
        : await signMediaCollection(database, checked, batch);
    for (const asset of assets) byId.set(asset.id, asset);
  }
  for (const { question } of answers) {
    if (question.media_id) question.media = byId.get(question.media_id);
    if (question.answer_media_id) question.answer_media = byId.get(question.answer_media_id);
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
