import { HttpError } from './security.js';

export async function resetOwnQuizAttempt(database, checked, quizId, userId) {
  const quiz = checked(
    await database.from('quizzes').select('id,is_active').eq('id', quizId).maybeSingle(),
  );
  if (!quiz) throw new HttpError(404, 'Квиз не найден.');
  if (quiz.is_active) throw new HttpError(409, 'Сначала скройте квиз из каталога.');
  const participants = checked(
    await database.from('participants').select('id,user_id').eq('quiz_id', quizId).limit(2),
  );
  if (participants.some((participant) => participant.user_id !== userId))
    throw new HttpError(
      409,
      'В квизе есть прохождения других участников. Их нельзя сбросить для редактирования.',
    );
  const removed = checked(
    await database
      .from('participants')
      .delete()
      .eq('quiz_id', quizId)
      .eq('user_id', userId)
      .select('id'),
  );
  return { reset_count: removed.length };
}
