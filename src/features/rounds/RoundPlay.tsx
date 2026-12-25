import type { RoundQuestion, AnswerDraft, QuizRound } from './types';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useGetQuizzesQuery } from '@/app/api';
import { UserGate } from '@/features/auth/UserGate';
import { useTimer } from '@/hooks/useTimer';
import { Feedback, errorMessage } from '@/components/Feedback';
import { useRoundSession } from './useRoundSession';
import { Media } from './Media';
import common from '@/App.module.scss';
import styles from './Rounds.module.scss';

const letters = 'АБВГДЕЖЗИКЛ';
function AnswerRow({
  question,
  draft,
  round,
  disabled,
  onChange,
}: {
  question: RoundQuestion;
  draft: AnswerDraft;
  round: QuizRound;
  disabled: boolean;
  onChange: (questionId: string, text: string, stake: number) => void;
}) {
  const answer = draft[question.id] || { text: '', stake: 0 };
  const labels = question.answer_format === 'parts' ? question.field_labels : ['Ответ'];
  const parts = question.answer_format === 'parts' ? answer.text.split(' | ') : [answer.text];
  return (
    <div className={styles.answerRow}>
      <strong>{question.is_bonus ? '+' : question.order_number}</strong>
      <div className={styles.fields}>
        {labels.map((label, index) => (
          <label className={common.field} key={label + index}>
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
                onChange(
                  question.id,
                  updated.join(question.answer_format === 'parts' ? ' | ' : ''),
                  answer.stake,
                );
              }}
            />
          </label>
        ))}
      </div>
      {round.stake_mode !== 'none' && (
        <label className={common.field}>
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

function ActiveRound({ quizId }: { quizId: string }) {
  const session = useRoundSession(quizId);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const state = session.state;
  if (!state)
    return (
      <Feedback
        error={!!session.error}
        message={session.error || 'Готовим квиз…'}
        retry={
          session.error
            ? () => {
                void session.command('enter');
              }
            : undefined
        }
      />
    );
  if (state.completed)
    return (
      <section className={common.panel}>
        <h1>Квиз завершён</h1>
        <p>Все ответы сохранены. Разбор появится после проверки.</p>
        <Link className={common.primary} to="/results">
          Результаты
        </Link>
      </section>
    );
  if (!state.round) return <Feedback error message="Не удалось найти раунд." />;
  const round = state.round;
  if (!state.attempt)
    return (
      <section className={`${common.panel} ${common.narrow}`}>
        <span className={common.eyebrow}>Раунд {state.round.order_number}</span>
        <h1>{state.round.name}</h1>
        <p>{state.round.instructions}</p>
        <p>
          Время на раунд: {state.round.duration_seconds} секунд. Между раундами можно делать паузу.
        </p>
        <p>
          Когда откроются вопросы, выход, сворачивание или обновление страницы завершит текущий
          раунд. Сохранённые ответы будут отправлены, пустые поля — пропущены.
        </p>
        {session.error && <Feedback error message={session.error} />}
        <button
          className={common.primary}
          disabled={session.saving}
          onClick={() => {
            setQuestionIndex(0);
            setSheetOpen(false);
            void session.command('start');
          }}
        >
          Начать раунд
        </button>
      </section>
    );
  const question = state.questions[questionIndex] || state.questions[0];
  return (
    <section className={styles.game}>
      <div className={styles.roundHeading}>
        <div>
          <span className={common.eyebrow}>Раунд {state.round.order_number}</span>
          <h1>{state.round.name}</h1>
        </div>
        <RoundClock
          key={state.attempt.id}
          deadline={state.attempt.deadline}
          serverTime={state.server_time}
          onFinish={session.finish}
          locked={session.locked}
        />
      </div>
      {session.error && <Feedback error message={session.error} />}
      {session.locked ? (
        <div className={common.panel}>
          <h2>Раунд завершён</h2>
          <p>Ответы заблокированы. Вернуться к вопросам нельзя.</p>
          <button
            className={common.primary}
            onClick={() => {
              void session.finish();
            }}
            disabled={session.saving}
          >
            Продолжить
          </button>
        </div>
      ) : (
        <>
          <article className={styles.question}>
            <span className={common.eyebrow}>
              {question.is_bonus
                ? 'Бонусный вопрос'
                : `Вопрос ${questionIndex + 1} из ${state.questions.length}`}
            </span>
            <h2>{question.question_text}</h2>
            {question.media && <Media asset={question.media} />}
            {question.options.length > 0 && (
              <ol className={styles.options}>
                {question.options.map((option, index) => (
                  <li key={index}>
                    <b>{letters[index]}.</b> {option}
                  </li>
                ))}
              </ol>
            )}
            <div className={styles.navigation}>
              <button
                className={common.secondary}
                disabled={questionIndex === 0}
                onClick={() => {
                  setQuestionIndex(questionIndex - 1);
                  setSheetOpen(false);
                  document.activeElement instanceof HTMLElement && document.activeElement.blur();
                }}
              >
                Назад
              </button>
              <span>
                {questionIndex + 1} / {state.questions.length}
              </span>
              <button
                className={common.secondary}
                disabled={questionIndex === state.questions.length - 1}
                onClick={() => {
                  setQuestionIndex(questionIndex + 1);
                  setSheetOpen(false);
                  document.activeElement instanceof HTMLElement && document.activeElement.blur();
                }}
              >
                Далее
              </button>
            </div>
          </article>
          <aside className={styles.sheet} data-open={sheetOpen}>
            <button
              className={`${common.secondary} ${styles.sheetToggle}`}
              onClick={() => setSheetOpen(!sheetOpen)}
            >
              {sheetOpen ? 'Скрыть ответы' : 'Открыть бланк ответов'}
            </button>
            <div className={styles.sheetBody}>
              <h2>Бланк ответов</h2>
              <p className={common.muted}>
                {session.saving ? 'Сохраняем…' : 'Ответы сохраняются автоматически'} · до завершения
                раунда можно исправлять
              </p>
              {state.round.stake_mode !== 'none' && (
                <p>
                  {state.round.stake_mode === 'bonus'
                    ? 'За верный ответ прибавляется ставка, за неверный — вычитается.'
                    : 'Ставка заменяет стоимость ответа, если она больше; за неверный ответ ставка вычитается.'}
                </p>
              )}
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (questionIndex < state.questions.length - 1) {
                    setQuestionIndex(questionIndex + 1);
                    setSheetOpen(false);
                  }
                  document.activeElement instanceof HTMLElement && document.activeElement.blur();
                }}
              >
                {state.questions.map((item) => (
                  <AnswerRow
                    key={item.id}
                    question={item}
                    round={round}
                    draft={session.draft}
                    disabled={session.locked}
                    onChange={session.updateAnswer}
                  />
                ))}
                <button
                  type="submit"
                  className={styles.enterButton}
                  tabIndex={-1}
                  aria-hidden="true"
                >
                  Следующий вопрос
                </button>
              </form>
              <button
                className={common.primary}
                disabled={session.locked}
                onClick={() => {
                  if (window.confirm('Сдать бланк? Изменить ответы после отправки нельзя.'))
                    void session.finish();
                }}
              >
                Сдать раунд
              </button>
            </div>
          </aside>
        </>
      )}
    </section>
  );
}

function RoundClock({
  deadline,
  serverTime,
  onFinish,
  locked,
}: {
  deadline: string;
  serverTime: string;
  onFinish: () => Promise<void>;
  locked: boolean;
}) {
  const seconds = useTimer(deadline, serverTime);
  useEffect(() => {
    if (seconds === 0 && !locked) void onFinish();
  }, [seconds, locked, onFinish]);
  return (
    <span className={common.timer} role="timer">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

export function RoundPlay() {
  const { slug } = useParams();
  const quizzes = useGetQuizzesQuery();
  if (quizzes.isLoading) return <Feedback message="Загружаем квиз…" />;
  if (quizzes.error)
    return <Feedback error message={errorMessage(quizzes.error)} retry={quizzes.refetch} />;
  const quiz = quizzes.data?.find((item) => item.slug === slug && item.is_active);
  if (!quiz) return <Feedback message="Квиз недоступен." />;
  return (
    <UserGate>
      <ActiveRound key={quiz.id} quizId={quiz.id} />
    </UserGate>
  );
}
