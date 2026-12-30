import { useState } from 'react';
import { useGetAppealsQuery, useResolveAppealMutation } from '@/app/api';
import { Feedback, Spinner, errorMessage, isTemporaryFailure } from '@/components/Feedback';
import styles from '@/App.module.scss';

export function Appeals({ quizId }: { quizId: string }) {
  const appeals = useGetAppealsQuery(quizId, {
    skip: !quizId,
    pollingInterval: 15000,
    skipPollingIfUnfocused: true,
  });
  const [resolve, resolution] = useResolveAppealMutation();
  const [notes, setNotes] = useState<Record<string, string>>({});
  if (appeals.isLoading) return <Feedback loading message="Проверяем обращения…" />;
  if (appeals.error && (!appeals.currentData?.length || !isTemporaryFailure(appeals.error)))
    return <Feedback error message={errorMessage(appeals.error)} retry={appeals.refetch} />;
  if (!appeals.currentData?.length) return null;
  return (
    <section className={styles.stack} aria-label="Обращения участников">
      <h2>Обращения · {appeals.currentData.length}</h2>
      {appeals.error && (
        <Feedback error message="Не удалось обновить обращения." retry={appeals.refetch} />
      )}
      {resolution.error && <Feedback error message={errorMessage(resolution.error)} />}
      {appeals.currentData.map((appeal) => (
        <article key={appeal.id} className={styles.panel}>
          {resolution.isLoading && resolution.originalArgs?.id === appeal.id && <Spinner />}
          <h3>
            {appeal.answer.participant.participant_number || 'Участник'}:{' '}
            {appeal.answer.question.question_text}
          </h3>
          <dl className={styles.answerPair}>
            <div>
              <dt>Ответ участника</dt>
              <dd>{appeal.answer.answer_text || 'Ответ не дан'}</dd>
            </div>
            <div>
              <dt>Правильный ответ</dt>
              <dd>{appeal.answer.question.correct_answer}</dd>
            </div>
          </dl>
          <p>{appeal.reason}</p>
          <label className={styles.field}>
            Комментарий к решению
            <textarea
              rows={2}
              maxLength={1000}
              value={notes[appeal.id] || ''}
              onChange={(event) =>
                setNotes((current) => ({ ...current, [appeal.id]: event.target.value }))
              }
            />
          </label>
          <div className={styles.actions}>
            <button
              className={styles.primary}
              disabled={resolution.isLoading || appeals.isFetching || !!appeals.error}
              onClick={() => {
                void resolve({ id: appeal.id, accept: true, note: notes[appeal.id] || '' })
                  .unwrap()
                  .catch(() => {});
              }}
            >
              Принять ответ
            </button>
            <button
              className={styles.secondary}
              disabled={resolution.isLoading || appeals.isFetching || !!appeals.error}
              onClick={() => {
                void resolve({ id: appeal.id, accept: false, note: notes[appeal.id] || '' })
                  .unwrap()
                  .catch(() => {});
              }}
            >
              Оставить оценку
            </button>
          </div>
        </article>
      ))}
    </section>
  );
}
