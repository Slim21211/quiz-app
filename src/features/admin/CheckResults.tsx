import { Appeals } from './Appeals';
import { VerdictBadge } from '@/components/VerdictBadge';
import { useState } from 'react';
import {
  useGetQuizzesQuery,
  useGetParticipantsWithAnswersQuery,
  useCheckAnswerMutation,
} from '@/app/api';
import { Feedback, Spinner, errorMessage, isTemporaryFailure } from '@/components/Feedback';
import { QuizPicker } from '@/components/QuizPicker';
import { MediaPreview } from '@/features/rounds/MediaPreview';
import { answerHint } from '@/lib/answerComparison';
import styles from '@/App.module.scss';

export function CheckResults() {
  const {
    data: quizzes = [],
    isLoading: loadingQuizzes,
    error: quizzesError,
    refetch: refetchQuizzes,
  } = useGetQuizzesQuery();
  const [selectedId, setSelectedId] = useState('');
  const quizId = quizzes.find((quiz) => quiz.id === selectedId)?.id || quizzes[0]?.id || '';
  const [participantId, setParticipantId] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const {
    currentData: participants = [],
    isFetching,
    error,
    refetch,
  } = useGetParticipantsWithAnswersQuery(quizId, { skip: !quizId });
  const [checkAnswer, checking] = useCheckAnswerMutation();
  const staleQuizzes = quizzes.length > 0 && isTemporaryFailure(quizzesError);
  const staleParticipants = participants.length > 0 && isTemporaryFailure(error);
  const checkingDisabled = isFetching || checking.isLoading || staleParticipants;
  const participant = participants.find((item) => item.id === participantId);
  const answers =
    participant?.answers.filter((answer) => !onlyPending || answer.is_correct === null) || [];
  async function handleCheck(answerId: string, isCorrect: boolean | null): Promise<void> {
    try {
      await checkAnswer({ id: answerId, is_correct: isCorrect }).unwrap();
    } catch {
      /* Mutation error is rendered below. */
    }
  }
  return (
    <>
      <div className={styles.pageHeading}>
        <h1>Проверка ответов</h1>
        <p>Учитывайте синонимы, опечатки и смысл ответа. Любую оценку можно изменить.</p>
      </div>
      {staleQuizzes && (
        <Feedback error message="Не удалось обновить список квизов." retry={refetchQuizzes} />
      )}
      {loadingQuizzes ? (
        <Feedback loading message="Загружаем квизы…" />
      ) : quizzesError && !staleQuizzes ? (
        <Feedback error message={errorMessage(quizzesError)} retry={refetchQuizzes} />
      ) : !quizzes.length ? (
        <Feedback message="Сначала создайте квиз." />
      ) : (
        <>
          <div className={styles.toolbar}>
            <QuizPicker
              quizzes={quizzes}
              selected={quizId}
              onChange={(selected) => {
                setSelectedId(selected);
                setParticipantId('');
                checking.reset();
              }}
            />
          </div>
          <Appeals key={quizId} quizId={quizId} />
          {checking.error && <Feedback error message={errorMessage(checking.error)} />}
          {staleParticipants && (
            <Feedback error message="Не удалось обновить ответы." retry={refetch} />
          )}
          {error && !staleParticipants ? (
            <Feedback error message={errorMessage(error)} retry={refetch} />
          ) : (
            !participant &&
            (isFetching && !participants.length ? (
              <Feedback loading message="Загружаем участников…" />
            ) : !participants.length ? (
              <Feedback message="В этом квизе пока нет участников." />
            ) : (
              <div className={styles.panel}>
                <h2>Участники · {participants.length}</h2>
                <div className={styles.stack}>
                  {participants.map((item) => (
                    <button
                      className={styles.participantRow}
                      key={item.id}
                      onClick={() => setParticipantId(item.id)}
                    >
                      <strong>{item.participant_number || 'Участник'}</strong>
                      <span className={styles.badge}>
                        {item.answers.filter((answer) => answer.is_correct !== null).length} /{' '}
                        {item.answers.length} проверено
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
          {participant && (!error || staleParticipants) && (
            <>
              <div className={styles.sectionHeader}>
                <div>
                  <button className={styles.textButton} onClick={() => setParticipantId('')}>
                    К списку участников
                  </button>
                  <h2>{participant.participant_number || 'Участник'}</h2>
                </div>
                <label className={styles.checkbox}>
                  <input
                    type="checkbox"
                    checked={onlyPending}
                    onChange={(event) => setOnlyPending(event.target.checked)}
                  />
                  Только непроверенные
                </label>
              </div>
              {!answers.length && (
                <Feedback
                  message={
                    participant.answers.length
                      ? 'Все ответы проверены.'
                      : 'Участник ещё не ответил на вопросы.'
                  }
                />
              )}
              <div className={styles.stack}>
                {answers.map((answer) => {
                  const hint = answerHint(answer.answer_text, answer.question.correct_answer);
                  return (
                    <article
                      className={styles.reviewCard}
                      key={answer.id}
                      data-verdict={
                        answer.is_correct === null
                          ? 'pending'
                          : answer.is_correct
                            ? 'correct'
                            : 'incorrect'
                      }
                    >
                      {checking.isLoading && checking.originalArgs?.id === answer.id && <Spinner />}
                      <VerdictBadge correct={answer.is_correct} />
                      <h3>
                        {answer.question.order_number}. {answer.question.question_text}
                      </h3>
                      <dl className={styles.answerPair}>
                        <div>
                          <dt>Ответ участника</dt>
                          <dd>{answer.answer_text || 'Ответ не дан'}</dd>
                        </div>
                        <div>
                          <dt>Эталонный ответ</dt>
                          <dd>{answer.question.correct_answer}</dd>
                        </div>
                      </dl>
                      {answer.question.answer_media_id && (
                        <MediaPreview identifier={answer.question.answer_media_id} />
                      )}
                      <p className={styles.muted}>
                        Ставка: {answer.stake} · Баллы:{' '}
                        {answer.points_awarded ?? 'ожидают проверки'}
                      </p>
                      {hint && <p className={styles.hint}>{hint}</p>}
                      <div className={styles.actions}>
                        <button
                          className={styles.primary}
                          disabled={checkingDisabled || answer.is_correct === true}
                          onClick={() => {
                            void handleCheck(answer.id, true);
                          }}
                        >
                          Засчитать
                        </button>
                        <button
                          className={styles.secondary}
                          disabled={checkingDisabled || answer.is_correct === false}
                          onClick={() => {
                            void handleCheck(answer.id, false);
                          }}
                        >
                          Не засчитать
                        </button>
                        {answer.is_correct !== null && (
                          <button
                            className={styles.textButton}
                            disabled={checkingDisabled}
                            onClick={() => {
                              void handleCheck(answer.id, null);
                            }}
                          >
                            Снять оценку
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
