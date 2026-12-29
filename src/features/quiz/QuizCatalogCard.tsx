import type { Quiz, QuizProgress } from '@/types';
import { Link } from 'react-router-dom';
import { questionCountLabel } from '@/lib/text';
import styles from '@/App.module.scss';

interface QuizCatalogCardProps {
  quiz: Quiz;
  index: number;
  progress?: QuizProgress;
  progressReady: boolean;
}

export function QuizCatalogCard({ quiz, index, progress, progressReady }: QuizCatalogCardProps) {
  const completed = progress?.completed === true;
  const status = !progressReady
    ? 'Прогресс недоступен'
    : completed
      ? 'Пройден'
      : progress
        ? 'В процессе'
        : quiz.question_count
          ? 'Можно играть'
          : 'Скоро';
  return (
    <article className={styles.quizCard}>
      <span className={styles.quizNumber}>{String(index + 1).padStart(2, '0')}</span>
      <div>
        <h2>{quiz.name}</h2>
        <div className={styles.cardSummary}>
          <span>{questionCountLabel(quiz.question_count)}</span>
          <span className={completed ? styles.completedBadge : undefined}>{status}</span>
          {progressReady &&
            progress &&
            (completed ? (
              progress.correct_count === null ? (
                <span>Ответы на проверке</span>
              ) : (
                <span>
                  Ваш результат <strong>{progress.score ?? progress.correct_count} баллов</strong>
                </span>
              )
            ) : (
              <span>
                Ответов сохранено: {progress.answered_count} из {progress.total_count}
              </span>
            ))}
        </div>
      </div>
      <div className={styles.cardActions}>
        {progressReady && !completed && quiz.question_count > 0 && (
          <Link className={styles.primary} to={`/quiz/${quiz.slug}`}>
            {progress ? 'Продолжить' : 'Начать игру'}
          </Link>
        )}
        <Link
          className={completed ? styles.secondary : styles.textButton}
          to={`/quiz/${quiz.slug}/results`}
        >
          {completed ? 'Смотреть результаты' : 'Результаты'}
        </Link>
      </div>
    </article>
  );
}
