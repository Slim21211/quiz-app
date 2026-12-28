import type { RefObject } from 'react';
import type { RoundQuestion, AnswerDraft, QuizRound } from './types';
import styles from './Rounds.module.scss';

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'retrying' | 'error';
interface AnswerSheetProps {
  sheetRef: RefObject<HTMLElement>;
  currentIndex: number;
  onSelect: (index: number, focus?: boolean) => void;
  questions: RoundQuestion[];
  draft: AnswerDraft;
  round: QuizRound;
  disabled: boolean;
  saveStatus: SaveStatus;
  saveError: string;
  onChange: (questionId: string, text: string, stake: number) => void;
  onNext: () => void;
  onReview: () => void;
  onRetry: () => void;
}

function AnswerRow({
  question,
  answer,
  round,
  disabled,
  current,
  onSelect,
  onChange,
  onNext,
}: {
  question: RoundQuestion;
  answer: { text: string; stake: number };
  round: QuizRound;
  disabled: boolean;
  current: boolean;
  onSelect: (focus?: boolean) => void;
  onChange: AnswerSheetProps['onChange'];
  onNext: () => void;
}) {
  const multiple = question.answer_format === 'parts';
  const labels = multiple ? question.field_labels : ['Ответ'];
  const parts = multiple ? answer.text.split(' | ') : [answer.text];
  return (
    <div className={styles.answerRow} data-current={current} data-question-id={question.id}>
      <button
        className={styles.answerNumber}
        type="button"
        aria-label={`Ответ на вопрос ${question.order_number}`}
        aria-current={current ? 'true' : undefined}
        onClick={() => onSelect()}
      >
        {question.is_bonus ? '+' : question.order_number}
      </button>
      <div className={styles.fields}>
        {labels.map((label, index) => (
          <label className={styles.answerField} key={label + index}>
            <span>{multiple ? label : `Ответ на вопрос ${question.order_number}`}</span>
            <input
              aria-label={`${question.is_bonus ? 'Бонус' : `Вопрос ${question.order_number}`}: ${label}`}
              disabled={disabled || question.locked}
              autoComplete="off"
              enterKeyHint="next"
              placeholder={
                question.answer_format === 'letter'
                  ? 'Буква ответа'
                  : multiple
                    ? label
                    : 'Напишите ответ'
              }
              maxLength={Math.floor(1900 / labels.length)}
              value={parts[index] || ''}
              onFocus={() => {
                if (!current) onSelect(false);
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                const inputs = event.currentTarget
                  .closest('[data-question-id]')
                  ?.querySelectorAll<HTMLInputElement>('input:not(:disabled)');
                const nextInput = inputs?.[index + 1];
                if (nextInput) nextInput.focus({ preventScroll: true });
                else onNext();
              }}
              onChange={(event) => {
                const updated = labels.map((_label, partIndex) =>
                  partIndex === index ? event.target.value : parts[partIndex] || '',
                );
                onChange(question.id, updated.join(multiple ? ' | ' : ''), answer.stake);
              }}
            />
          </label>
        ))}
      </div>
      {round.stake_mode !== 'none' && (
        <div className={styles.stakeField}>
          <span>Ставка</span>
          <div className={styles.stakeOptions} role="group" aria-label="Ставка">
            {[0, 1, 2].map((stake) => (
              <button
                key={stake}
                type="button"
                disabled={disabled || question.locked}
                aria-pressed={answer.stake === stake}
                onClick={() => onChange(question.id, answer.text, stake)}
              >
                {stake === 0 ? 'Без ставки' : `+${stake} / −${stake}`}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function AnswerSheet({
  sheetRef,
  currentIndex,
  onSelect,
  questions,
  draft,
  round,
  disabled,
  saveStatus,
  saveError,
  onChange,
  onNext,
  onReview,
  onRetry,
}: AnswerSheetProps) {
  const answered = questions.filter((question) => draft[question.id]?.text.trim()).length;
  const pageSize = questions.some((question) => question.answer_format === 'parts') ? 4 : 7;
  const pageStart = Math.floor(currentIndex / pageSize) * pageSize;
  const messages: Record<SaveStatus, string> = {
    idle: 'Автосохранение включено',
    pending: 'Сохраняем…',
    saving: 'Сохраняем…',
    saved: 'Сохранено',
    retrying: 'Повторяем сохранение…',
    error: saveError || 'Ответ пока не сохранён',
  };
  return (
    <aside ref={sheetRef} className={styles.sheet} aria-label="Бланк ответов">
      <div className={styles.sheetHeading}>
        <h2>
          <span className={styles.desktopLabel}>Бланк раунда</span>
          <span className={styles.mobileLabel}>Ваш ответ</span>
        </h2>
        <button type="button" className={styles.reviewLink} onClick={onReview}>
          Все ответы · {answered}/{questions.length}
        </button>
      </div>
      <div className={styles.answerList}>
        {questions.slice(pageStart, pageStart + pageSize).map((question, index) => (
          <AnswerRow
            key={question.id}
            question={question}
            round={round}
            current={pageStart + index === currentIndex}
            answer={draft[question.id] || { text: '', stake: 0 }}
            disabled={disabled}
            onSelect={(focus) => onSelect(pageStart + index, focus)}
            onChange={onChange}
            onNext={onNext}
          />
        ))}
      </div>
      {questions.length > pageSize && (
        <nav className={styles.sheetPages} aria-label="Страницы бланка">
          <button type="button" disabled={pageStart === 0} onClick={() => onSelect(pageStart - 1)}>
            Назад
          </button>
          <span>
            {pageStart + 1}–{Math.min(pageStart + pageSize, questions.length)} из {questions.length}
          </span>
          <button
            type="button"
            disabled={pageStart + pageSize >= questions.length}
            onClick={() => onSelect(pageStart + pageSize)}
          >
            Далее
          </button>
        </nav>
      )}
      <div
        className={styles.saveStatus}
        data-error={saveStatus === 'retrying' || saveStatus === 'error'}
        role={saveStatus === 'error' ? 'alert' : 'status'}
      >
        <span>{messages[saveStatus]}</span>
        {(saveStatus === 'retrying' || saveStatus === 'error') && (
          <button type="button" onClick={onRetry}>
            Повторить
          </button>
        )}
      </div>
    </aside>
  );
}
