import { useGetMyReviewQuery } from '@/app/api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { AnswerReviewCard } from './AnswerReviewCard';
import styles from '@/App.module.scss';

export function PersonalResults({ quizId }: { quizId: string }) {
  const review = useGetMyReviewQuery(quizId, {
    pollingInterval: 15000,
    skipPollingIfUnfocused: true,
    refetchOnMountOrArgChange: true,
  });
  if (review.error)
    return <Feedback error message={errorMessage(review.error)} retry={review.refetch} />;
  const result = review.currentData;
  if (!result) return <Feedback loading message="Загружаем ваш результат…" />;
  if (result.status !== 'pending' && result.status !== 'ready') return null;
  return (
    <section className={styles.personalReview} aria-label="Ваш личный результат">
      <h2>Ваш результат</h2>
      {result.status !== 'ready' ? (
        <p className={styles.muted}>
          Ваши ответы на проверке. Разбор появится, когда организатор проверит их все.
        </p>
      ) : (
        <>
          <p>
            <strong>
              {result.score ?? result.correct_count} баллов · верных ответов: {result.correct_count}{' '}
              / {result.total_count}
            </strong>
            {' · '}Этот разбор виден только вам.
          </p>
          <details>
            <summary>Посмотреть свои ответы</summary>
            <div className={styles.stack}>
              {result.answers.map((answer) => (
                <AnswerReviewCard key={answer.id} answer={answer} />
              ))}
            </div>
          </details>
        </>
      )}
    </section>
  );
}
