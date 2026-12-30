import type { PersonalAnswer, ReviewSummary } from '@/types';
import { scoreLabel } from '@/lib/text';
import { Feedback } from '@/components/Feedback';
import { AnswerReviewCard } from './AnswerReviewCard';
import common from '@/App.module.scss';
import styles from './Results.module.scss';

interface PersonalResultsProps {
  result: ReviewSummary;
  answers?: PersonalAnswer[];
  expanded: boolean;
  onToggle: () => void;
  loading: boolean;
}

export function PersonalResults({
  result,
  answers,
  expanded,
  onToggle,
  loading,
}: PersonalResultsProps) {
  if (result.status !== 'pending' && result.status !== 'ready') return null;
  return (
    <section className={styles.personalReview} aria-label="Ваш личный результат">
      <h2>Ваш результат</h2>
      {result.status !== 'ready' ? (
        <p className={common.muted}>
          Ваши ответы на проверке. Разбор появится, когда организатор проверит их все.
        </p>
      ) : (
        <>
          <div className={styles.scoreLine}>
            <strong>{scoreLabel(result.score ?? result.correct_count)}</strong>
            <span>
              Верных ответов {result.correct_count} из {result.total_count}
            </span>
          </div>
          <button
            type="button"
            className={styles.disclosure}
            aria-expanded={expanded}
            onClick={onToggle}
          >
            {expanded ? 'Скрыть свои ответы' : 'Посмотреть свои ответы'}
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path d="m4 6 4 4 4-4" stroke="currentColor" fill="none" strokeWidth="1.5" />
            </svg>
          </button>
          {expanded &&
            (loading ? (
              <Feedback loading message="Загружаем ответы…" />
            ) : (
              answers && (
                <div className={common.stack}>
                  <p className={common.muted}>Этот разбор виден только вам.</p>
                  {answers.map((answer) => (
                    <AnswerReviewCard key={answer.id} answer={answer} />
                  ))}
                </div>
              )
            ))}
        </>
      )}
    </section>
  );
}
