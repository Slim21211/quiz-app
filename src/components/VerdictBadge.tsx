import styles from '@/App.module.scss';

export function VerdictBadge({ correct }: { correct: boolean | null }) {
  return (
    <span
      className={styles.verdictBadge}
      data-verdict={correct === null ? 'pending' : correct ? 'correct' : 'incorrect'}
    >
      {correct !== null && (
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={correct ? 'm5 12 4 4L19 6' : 'm6 6 12 12M6 18 18 6'} />
        </svg>
      )}
      {correct === null ? 'На проверке' : correct ? 'Правильно' : 'Неправильно'}
    </span>
  );
}
