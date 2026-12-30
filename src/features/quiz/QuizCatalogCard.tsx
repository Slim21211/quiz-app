import type { Quiz, QuizProgress } from '@/types';
import { Link } from 'react-router-dom';
import { durationLabel, questionCountLabel, roundCountLabel, scoreLabel } from '@/lib/text';
import common from '@/App.module.scss';
import styles from './Catalog.module.scss';

interface QuizCatalogCardProps {
  quiz: Quiz;
  progress?: QuizProgress;
  progressReady: boolean;
}

export function QuizCatalogCard({ quiz, progress, progressReady }: QuizCatalogCardProps) {
  const completed = progress?.completed === true;
  const facts = [
    quiz.round_count && roundCountLabel(quiz.round_count),
    questionCountLabel(quiz.question_count),
    quiz.duration_seconds && durationLabel(quiz.duration_seconds),
    !quiz.question_count ? 'Скоро' : !progress && progressReady && 'Одна попытка',
  ].filter(Boolean);
  return (
    <article className={styles.row}>
      <div>
        <h3>{quiz.name}</h3>
        <p className={styles.facts}>{facts.join(' · ')}</p>
        {progress && !completed && (
          <div className={styles.progress}>
            <progress
              aria-label="Завершённые вопросы"
              value={progress.answered_count}
              max={progress.total_count || 1}
            />
            <span>
              {progress.answered_count} из {progress.total_count} вопросов
              {!!quiz.round_count &&
                progress.finished_rounds !== undefined &&
                ` · ${progress.finished_rounds} из ${quiz.round_count} раундов`}
            </span>
          </div>
        )}
        {completed && progress.correct_count !== null && (
          <p className={styles.score}>
            Ваш результат <strong>{scoreLabel(progress.score ?? progress.correct_count)}</strong>
          </p>
        )}
      </div>
      <div className={styles.actions}>
        {progressReady && !completed && quiz.question_count > 0 && (
          <Link className={common.primary} to={`/quiz/${quiz.slug}`}>
            {progress ? 'Продолжить' : 'Начать игру'}
          </Link>
        )}
        <Link className={common.textButton} to={`/quiz/${quiz.slug}/results`}>
          {completed ? 'Смотреть результаты' : 'Результаты'}
        </Link>
      </div>
    </article>
  );
}
