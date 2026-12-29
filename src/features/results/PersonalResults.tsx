import type { PersonalReview } from '@/types';
import { scoreLabel } from '@/lib/text';
import { AnswerReviewCard } from './AnswerReviewCard';
import styles from '@/App.module.scss';

export function PersonalResults({ result }: { result: PersonalReview }) {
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
              {scoreLabel(result.score ?? result.correct_count)} · верных ответов:{' '}
              {result.correct_count} / {result.total_count}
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
