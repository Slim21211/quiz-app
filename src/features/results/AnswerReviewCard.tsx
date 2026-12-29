import type { PersonalAnswer } from '@/types';
import { useState } from 'react';
import { useSubmitAppealMutation } from '@/app/api';
import { VerdictBadge } from '@/components/VerdictBadge';
import { Feedback, Spinner, errorMessage } from '@/components/Feedback';
import { MediaWithFeedback } from '@/features/rounds/Media';
import styles from '@/App.module.scss';

export function AnswerReviewCard({ answer }: { answer: PersonalAnswer }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [submit, submission] = useSubmitAppealMutation();
  const appeal = answer.appeal || submission.data;
  return (
    <article
      className={styles.reviewCard}
      data-verdict={answer.is_correct ? 'correct' : 'incorrect'}
    >
      <VerdictBadge correct={answer.is_correct} />
      <h3>
        {answer.question.order_number}. {answer.question.question_text}
      </h3>
      {answer.question.media && <MediaWithFeedback asset={answer.question.media} />}
      {!!answer.question.options?.length && (
        <ul className={styles.reviewOptions}>
          {answer.question.options.map((option, index) => (
            <li key={index}>
              <b>{'АБВГДЕЖЗИКЛ'[index]}.</b> {option.replace(/^(?:[А-ЛA-L][.)]\s*)+/u, '')}
            </li>
          ))}
        </ul>
      )}
      <dl className={styles.answerPair}>
        <div>
          <dt>Ваш ответ</dt>
          <dd>{answer.answer_text || 'Ответ не дан'}</dd>
        </div>
        <div>
          <dt>Правильный ответ</dt>
          <dd>{answer.question.correct_answer}</dd>
        </div>
      </dl>
      {answer.check_method === 'typo' && (
        <p className={styles.hint}>Ответ принят с учётом опечатки.</p>
      )}
      {answer.question.answer_media && (
        <MediaWithFeedback asset={answer.question.answer_media} context="answer" />
      )}
      {answer.question.explanation && <p>{answer.question.explanation}</p>}
      {answer.points_awarded !== undefined && <p>Баллы: {answer.points_awarded}</p>}
      {appeal ? (
        <div className={styles.appealStatus} role="status">
          <strong>
            {appeal.status === 'pending'
              ? 'Обращение на рассмотрении'
              : appeal.status === 'accepted'
                ? 'Обращение принято'
                : 'Оценка подтверждена'}
          </strong>
          <p>
            {appeal.decision_note ||
              (appeal.status === 'pending'
                ? 'Организатор проверит ответ. После решения баллы обновятся.'
                : appeal.status === 'accepted'
                  ? 'Ответ отмечен как правильный. Баллы пересчитаны.'
                  : 'Организатор оставил прежнюю оценку.')}
          </p>
        </div>
      ) : (
        !answer.is_correct &&
        (open ? (
          <form
            noValidate
            className={styles.appealForm}
            onSubmit={(event) => {
              event.preventDefault();
              void submit({
                answer_id: answer.id,
                reason:
                  reason.trim() ||
                  'Прошу проверить ответ: возможна опечатка или другое допустимое написание.',
              })
                .unwrap()
                .then(() => setOpen(false))
                .catch(() => {});
            }}
          >
            <label className={styles.field}>
              Комментарий к обращению (необязательно)
              <textarea
                rows={2}
                maxLength={1000}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            {submission.error && <Feedback error message={errorMessage(submission.error)} />}
            <div className={styles.actions}>
              <button type="submit" className={styles.secondary} disabled={submission.isLoading}>
                {submission.isLoading && <Spinner />} Отправить обращение
              </button>
              <button
                type="button"
                className={styles.textButton}
                disabled={submission.isLoading}
                onClick={() => setOpen(false)}
              >
                Отмена
              </button>
            </div>
          </form>
        ) : (
          <button
            type="button"
            className={styles.textButton}
            onClick={() => {
              submission.reset();
              setOpen(true);
            }}
          >
            Не согласен с проверкой
          </button>
        ))
      )}
    </article>
  );
}
