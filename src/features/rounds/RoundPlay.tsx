import { flushSync } from 'react-dom';
import { useEffect, useState, useRef, useId } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AnswerSheet } from './AnswerSheet';
import { RoundControls } from './RoundControls';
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
function ActiveRound({ quizId }: { quizId: string }) {
  const session = useRoundSession(quizId);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const sheetId = useId();
  const questionRef = useRef<HTMLElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  function focusAnswer(): void {
    sheetRef.current
      ?.querySelector<HTMLInputElement>('input:not(:disabled)')
      ?.focus({ preventScroll: true });
  }
  function showAnswers(): void {
    flushSync(() => setSheetOpen(true));
    focusAnswer();
  }
  function selectAnswer(index: number): void {
    flushSync(() => setQuestionIndex(index));
    if (questionRef.current) questionRef.current.scrollTop = 0;
    focusAnswer();
  }
  function showQuestion(index: number): void {
    setQuestionIndex(index);
    setSheetOpen(false);
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (questionRef.current) questionRef.current.scrollTop = 0;
  }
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
      <section className={`${common.panel} ${styles.roundIntro}`}>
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
      <section className={`${common.panel} ${styles.roundIntro}`}>
        <span className={`${common.eyebrow} ${styles.roundLabel}`}>
          Раунд {state.round.order_number}
        </span>
        <h1>{state.round.name}</h1>
        <div className={styles.introContent}>
          <p>{state.round.instructions}</p>
          <p>
            Время на раунд: {state.round.duration_seconds} секунд. Между раундами можно делать
            паузу.
          </p>
          <p>
            Когда откроются вопросы, выход, сворачивание или обновление страницы завершит текущий
            раунд. Сохранённые ответы будут отправлены, пустые поля — пропущены.
          </p>
        </div>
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
          <span className={`${common.eyebrow} ${styles.roundLabel}`}>
            Раунд {state.round.order_number}
          </span>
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
      {session.error && (
        <p className={styles.sessionError} role="alert">
          {session.error}
        </p>
      )}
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
          <div className={styles.playBody} data-sheet-open={sheetOpen}>
            <article className={styles.question} ref={questionRef}>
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
            </article>
            <AnswerSheet
              id={sheetId}
              sheetRef={sheetRef}
              currentIndex={questionIndex}
              onSelect={selectAnswer}
              open={sheetOpen}
              questions={state.questions}
              draft={session.draft}
              round={round}
              disabled={session.locked}
              saveStatus={session.saveStatus}
              saveError={session.saveError}
              onChange={session.updateAnswer}
              onNext={() => showQuestion(Math.min(questionIndex + 1, state.questions.length - 1))}
              onSend={() => setConfirmSend(true)}
              onRetry={() => {
                void session.command('save');
              }}
            />
          </div>
          <RoundControls
            index={questionIndex}
            total={state.questions.length}
            onChange={showQuestion}
            open={sheetOpen}
            sheetId={sheetId}
            onQuestions={() => showQuestion(questionIndex)}
            onAnswers={showAnswers}
          />
          <ConfirmDialog
            open={confirmSend && !session.locked}
            title="Отправить ответы?"
            message="Ответы этого раунда будут отправлены на проверку. После отправки изменить их нельзя."
            confirmLabel="Отправить"
            onCancel={() => setConfirmSend(false)}
            onConfirm={() => {
              setConfirmSend(false);
              void session.finish();
            }}
          />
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
