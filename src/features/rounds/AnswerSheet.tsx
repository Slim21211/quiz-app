import type { RefObject } from 'react';
import type { RoundQuestion, AnswerDraft, QuizRound } from './types';
import common from '@/App.module.scss';
import styles from './Rounds.module.scss';

type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'retrying' | 'error';
interface AnswerSheetProps {
  id: string;
  open: boolean;
  sheetRef: RefObject<HTMLElement>;
  currentIndex: number;
  onSelect: (index: number) => void;
  questions: RoundQuestion[];
  draft: AnswerDraft;
  round: QuizRound;
  disabled: boolean;
  saveStatus: SaveStatus;
  saveError: string;
  onChange: (questionId: string, text: string, stake: number) => void;
  onNext: () => void;
  onSend: () => void;
  onRetry: () => void;
}

function AnswerRow({
  question,
  answer,
  round,
  disabled,
  onChange,
}: {
  question: RoundQuestion;
  answer: { text: string; stake: number };
  round: QuizRound;
  disabled: boolean;
  onChange: AnswerSheetProps['onChange'];
}) {
  const multiple = question.answer_format === 'parts';
  const labels = multiple ? question.field_labels : ['Ответ'];
  const parts = multiple ? answer.text.split(' | ') : [answer.text];
  return (
    <div className={styles.answerRow}>
      <strong>{question.is_bonus ? '+' : question.order_number}</strong>
      <div className={styles.fields}>
        {labels.map((label, index) => (
          <label
            className={
              multiple ? styles.answerField : `${styles.answerField} ${styles.singleField}`
            }
            key={label + index}
          >
            <span>{label}</span>
            <input
              aria-label={`${question.is_bonus ? 'Бонус' : `Вопрос ${question.order_number}`}: ${label}`}
              disabled={disabled || question.locked}
              autoComplete="off"
              enterKeyHint="next"
              maxLength={Math.floor(1900 / labels.length)}
              value={parts[index] || ''}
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
        <label className={styles.stakeField}>
          Ставка
          <select
            disabled={disabled || question.locked}
            value={answer.stake}
            onChange={(event) => onChange(question.id, answer.text, Number(event.target.value))}
          >
            <option value={0}>Без ставки</option>
            <option value={1}>+1 / −1</option>
            <option value={2}>+2 / −2</option>
          </select>
        </label>
      )}
    </div>
  );
}

export function AnswerSheet({
  id,
  open,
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
  onSend,
  onRetry,
}: AnswerSheetProps) {
  const question = questions[currentIndex] || questions[0];
  const pageSize = 8;
  const pageStart = Math.floor(currentIndex / pageSize) * pageSize;
  const messages: Record<SaveStatus, string> = {
    idle: 'Ответы сохраняются автоматически',
    pending: 'Есть несохранённые изменения',
    saving: 'Сохраняем изменения…',
    saved: 'Все изменения сохранены',
    retrying: 'Не удалось сохранить изменения. Повторяем…',
    error: saveError || 'Не удалось сохранить изменения.',
  };
  return (
    <aside
      ref={sheetRef}
      id={id}
      className={styles.sheet}
      data-open={open}
      aria-label="Бланк ответов"
    >
      <div className={styles.sheetHeading}>
        <h2>Бланк ответов</h2>
        <div
          className={styles.saveStatus}
          data-error={saveStatus === 'retrying' || saveStatus === 'error'}
          role={saveStatus === 'error' ? 'alert' : 'status'}
        >
          <span>{messages[saveStatus]}</span>
          {(saveStatus === 'retrying' || saveStatus === 'error') && (
            <button type="button" className={common.textButton} onClick={onRetry}>
              Повторить
            </button>
          )}
        </div>
      </div>
      <nav className={styles.answerNumbers} aria-label="Ответы по номерам">
        {pageStart > 0 && (
          <button
            type="button"
            aria-label="Предыдущие номера ответов"
            onClick={() => onSelect(pageStart - 1)}
          >
            Назад
          </button>
        )}
        {questions.slice(pageStart, pageStart + pageSize).map((item, index) => {
          const answerIndex = pageStart + index;
          return (
            <button
              type="button"
              key={item.id}
              aria-label={`Ответ на вопрос ${answerIndex + 1}`}
              aria-current={answerIndex === currentIndex ? 'true' : undefined}
              data-filled={Boolean(draft[item.id]?.text.trim())}
              onClick={() => onSelect(answerIndex)}
            >
              {item.is_bonus ? '+' : answerIndex + 1}
            </button>
          );
        })}
        {pageStart + pageSize < questions.length && (
          <button
            type="button"
            aria-label="Следующие номера ответов"
            onClick={() => onSelect(pageStart + pageSize)}
          >
            Далее
          </button>
        )}
      </nav>
      <div className={styles.sheetContent}>
        <form
          className={styles.sheetForm}
          onKeyDown={(event) => {
            if (
              event.key !== 'Enter' ||
              !(event.target instanceof HTMLInputElement) ||
              event.nativeEvent.isComposing
            )
              return;
            event.preventDefault();
            const inputs = Array.from(
              event.currentTarget.querySelectorAll<HTMLInputElement>('input:not(:disabled)'),
            );
            const inputIndex = inputs.indexOf(event.target);
            const nextInput = inputs[inputIndex + 1];
            if (nextInput) nextInput.focus({ preventScroll: true });
            else onNext();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            onNext();
          }}
        >
          <AnswerRow
            key={question.id}
            question={question}
            round={round}
            answer={draft[question.id] || { text: '', stake: 0 }}
            disabled={disabled}
            onChange={onChange}
          />
          <button type="submit" className={styles.enterButton} tabIndex={-1} aria-hidden="true">
            Следующий вопрос
          </button>
        </form>
      </div>
      <div className={styles.sheetFooter}>
        <small>
          Заполнено: {questions.filter((item) => draft[item.id]?.text.trim()).length} из{' '}
          {questions.length}
        </small>
        <button type="button" className={common.primary} disabled={disabled} onClick={onSend}>
          Отправить ответы
        </button>
      </div>
    </aside>
  );
}
