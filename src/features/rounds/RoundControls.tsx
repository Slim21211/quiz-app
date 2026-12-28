import styles from './Rounds.module.scss';

export function RoundControls({
  index,
  total,
  onPrevious,
  onNext,
}: {
  index: number;
  total: number;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const last = index === total - 1;
  return (
    <nav className={styles.roundControls} aria-label="Управление раундом">
      <button
        type="button"
        className={styles.previousButton}
        aria-label="Предыдущий вопрос"
        disabled={index === 0}
        onClick={onPrevious}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="m15 6-6 6 6 6" />
        </svg>
        Назад
      </button>
      <span className={styles.questionCount}>
        {index + 1} / {total}
      </span>
      <button
        type="button"
        className={styles.nextButton}
        aria-label={last ? 'Проверить ответы' : 'Следующий вопрос'}
        onClick={onNext}
      >
        {last ? 'Проверить ответы' : 'Далее'}
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          aria-hidden="true"
        >
          <path d="m9 6 6 6-6 6" />
        </svg>
      </button>
    </nav>
  );
}
