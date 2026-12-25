import common from '@/App.module.scss';
import styles from './Rounds.module.scss';

interface NavigationProps {
  index: number;
  total: number;
  onChange: (index: number) => void;
}

function Arrow({ direction }: { direction: 'previous' | 'next' }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={direction === 'previous' ? 'm15 6-6 6 6 6' : 'm9 6 6 6-6 6'} />
    </svg>
  );
}

export function QuestionNavigation({ index, total, onChange }: NavigationProps) {
  return (
    <div className={styles.navigation}>
      <button
        type="button"
        className={common.secondary}
        aria-label="Предыдущий вопрос"
        disabled={index === 0}
        onClick={() => onChange(index - 1)}
      >
        Назад
      </button>
      <span>
        {index + 1} / {total}
      </span>
      <button
        type="button"
        className={common.secondary}
        aria-label="Следующий вопрос"
        disabled={index === total - 1}
        onClick={() => onChange(index + 1)}
      >
        Далее
      </button>
    </div>
  );
}

export function RoundControls({
  index,
  total,
  onChange,
  open,
  sheetId,
  onQuestions,
  onAnswers,
}: NavigationProps & {
  open: boolean;
  sheetId: string;
  onQuestions: () => void;
  onAnswers: () => void;
}) {
  return (
    <nav className={styles.mobileDock} aria-label="Управление раундом">
      <button
        type="button"
        aria-label="Предыдущий вопрос"
        disabled={index === 0}
        onClick={() => onChange(index - 1)}
      >
        <Arrow direction="previous" />
      </button>
      <button type="button" aria-pressed={!open} onClick={onQuestions}>
        <span>Вопросы</span>
        <small>
          {index + 1}/{total}
        </small>
      </button>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={sheetId}
        aria-pressed={open}
        onClick={onAnswers}
      >
        Бланк ответов
      </button>
      <button
        type="button"
        aria-label="Следующий вопрос"
        disabled={index === total - 1}
        onClick={() => onChange(index + 1)}
      >
        <Arrow direction="next" />
      </button>
    </nav>
  );
}
