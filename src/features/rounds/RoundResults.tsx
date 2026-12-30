import { useGetRoundResultQuery } from '@/app/api';
import { Feedback, errorMessage, isTemporaryFailure } from '@/components/Feedback';
import { AnswerReviewCard } from '@/features/results/AnswerReviewCard';
import styles from './Rounds.module.scss';

export function RoundResults({
  quizId,
  roundId,
  last,
  saving,
  onContinue,
}: {
  quizId: string;
  roundId: string;
  last: boolean;
  saving: boolean;
  onContinue: () => void;
}) {
  const review = useGetRoundResultQuery(
    { quizId, roundId },
    { pollingInterval: 15000, skipPollingIfUnfocused: true, refetchOnMountOrArgChange: true },
  );
  if (review.error && (!review.currentData || !isTemporaryFailure(review.error)))
    return <Feedback error message={errorMessage(review.error)} retry={review.refetch} />;
  const result = review.currentData;
  if (!result) return <Feedback loading message="Проверяем ответы раунда…" />;
  if (result.status !== 'ready')
    return (
      <Feedback
        message={
          result.status === 'pending'
            ? 'Ответы раунда на проверке. Результат появится автоматически.'
            : 'Разбор появится после завершения этого раунда.'
        }
        retry={review.refetch}
      />
    );
  return (
    <section className={styles.roundResults} aria-label="Результаты раунда">
      <div>
        <span className={styles.roundLabel}>Раунд {result.round.order_number} завершён</span>
        <h1>{result.round.name}: разбор</h1>
      </div>
      {review.error && (
        <Feedback error message="Не удалось обновить разбор." retry={review.refetch} />
      )}
      <div className={styles.scoreSummary}>
        <div>
          <span>За раунд</span>
          <strong>
            {result.summary.correct_count} / {result.summary.total_count}
          </strong>
          <small>правильно · баллы: {result.summary.score}</small>
        </div>
        <div>
          <span>Всего за пройденные раунды</span>
          <strong>
            {result.overall.correct_count} / {result.overall.total_count}
          </strong>
          <small>правильно · баллы: {result.overall.score}</small>
        </div>
      </div>
      <div className={styles.roundResultAnswers}>
        {result.answers.map((answer) => (
          <AnswerReviewCard key={answer.id} answer={answer} />
        ))}
      </div>
      <div className={styles.resultContinue}>
        <span>Этот разбор виден только вам.</span>
        <button className={styles.nextButton} disabled={saving} onClick={onContinue}>
          {last ? 'К итогам квиза' : 'Следующий раунд'}
        </button>
      </div>
    </section>
  );
}
