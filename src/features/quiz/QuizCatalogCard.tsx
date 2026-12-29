import type { Quiz, QuizProgress } from '@/types';
import { Link } from 'react-router-dom';
import { questionCountLabel, scoreLabel } from '@/lib/text';
import styles from '@/App.module.scss';

interface QuizCatalogCardProps {
  quiz: Quiz;
  progress?: QuizProgress;
  progressReady: boolean;
}

export function QuizCatalogCard({ quiz, progress, progressReady }: QuizCatalogCardProps) {
  const completed = progress?.completed === true;
  return (
    <article className={styles.quizCard}>
      <div>
        <h2>{quiz.name}</h2>
        <div className={styles.cardSummary}>
          <span>{questionCountLabel(quiz.question_count)}</span>
          {quiz.question_count === 0 ? (
            <span>Скоро</span>
          ) : (
            progressReady && !progress && <span>Одна попытка</span>
          )}
          {progressReady &&
            progress &&
            (completed ? (
              progress.correct_count === null ? (
                <span>Пройден</span>
              ) : (
                <span>
                  Ваш результат{' '}
                  <strong>{scoreLabel(progress.score ?? progress.correct_count)}</strong>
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
