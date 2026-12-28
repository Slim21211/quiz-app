import type { RoundQuestion, AnswerDraft } from './types';
import styles from './Rounds.module.scss';

export function RoundReview({
  questions,
  draft,
  onQuestion,
  onSend,
}: {
  questions: RoundQuestion[];
  draft: AnswerDraft;
  onQuestion: (index: number) => void;
  onSend: () => void;
}) {
  const missing = questions.filter((question) => !draft[question.id]?.text.trim()).length;
  return (
    <section className={styles.roundReview} aria-label="Проверка бланка перед отправкой">
      <div className={styles.reviewHeading}>
        <span className={styles.roundLabel}>Перед отправкой</span>
        <h2>Проверьте ответы</h2>
        <p>
          {missing
            ? `Без ответа: ${missing}. Можно вернуться к этим вопросам или отправить бланк с пропусками.`
            : 'Ответы записаны. Можно отправить бланк или вернуться к любому вопросу.'}
        </p>
      </div>
      <ol className={styles.reviewAnswers}>
        {questions.map((question, index) => (
          <li key={question.id}>
            <button
              type="button"
              onClick={() => onQuestion(index)}
              aria-label={`Вернуться к вопросу ${index + 1}`}
            >
              <span className={styles.reviewNumber}>{index + 1}</span>
              <span>
                <span className={styles.reviewQuestion}>{question.question_text}</span>
                <strong data-empty={!draft[question.id]?.text.trim()}>
                  {draft[question.id]?.text.trim() || 'Нет ответа'}
                </strong>
              </span>
              <span className={styles.editAnswer}>Изменить</span>
            </button>
          </li>
        ))}
      </ol>
      <div className={styles.reviewActions}>
        <button
          type="button"
          className={styles.previousButton}
          onClick={() => onQuestion(questions.length - 1)}
        >
          К вопросам
        </button>
        <button type="button" className={styles.nextButton} onClick={onSend}>
          Отправить ответы
        </button>
      </div>
    </section>
  );
}
