import { flushSync } from 'react-dom';
import { useEffect, useState, useRef } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { AnswerSheet } from './AnswerSheet';
import { RoundControls } from './RoundControls';
import { RoundResults } from './RoundResults';
import { RoundReview } from './RoundReview';
import { QuestionMedia } from './QuestionMedia';
import { Link, useParams } from 'react-router-dom';
import { useGetQuizzesQuery } from '@/app/api';
import { UserGate } from '@/features/auth/UserGate';
import { useTimer } from '@/hooks/useTimer';
import { Feedback, errorMessage } from '@/components/Feedback';
import { useRoundMedia } from './useRoundMedia';
import { useRoundSession } from './useRoundSession';
import styles from './Rounds.module.scss';

const letters = 'АБВГДЕЖЗИКЛ';
function ActiveRound({ quizId }: { quizId: string }) {
  const session = useRoundSession(quizId);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const questionRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const state = session.state;
  const media = useRoundMedia(quizId, session.visitId, state?.round?.id);
  async function startRound(): Promise<void> {
    const ready = await media.prepare();
    if (!ready || document.visibilityState === 'hidden') return;
    setQuestionIndex(0);
    setReviewing(false);
    await session.command('start', true);
  }
  function blurInput(): void {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
  function selectAnswer(index: number, focus = true): void {
    flushSync(() => {
      setQuestionIndex(index);
      setReviewing(false);
    });
    if (questionRef.current) questionRef.current.scrollTop = 0;
    if (focus)
      sheetRef.current
        ?.querySelector<HTMLInputElement>('[data-current="true"] input:not(:disabled)')
        ?.focus({ preventScroll: true });
  }
  function showQuestion(index: number): void {
    blurInput();
    selectAnswer(index, false);
  }
  function showReview(): void {
    blurInput();
    setReviewing(true);
  }
  function nextQuestion(): void {
    if (state && questionIndex < state.questions.length - 1) showQuestion(questionIndex + 1);
    else showReview();
  }
  if (!state)
    return (
      <Feedback
        loading={!session.error}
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
  if (state.review_round?.id)
    return (
      <>
        {session.error && <Feedback error message={session.error} />}
        <RoundResults
          quizId={quizId}
          roundId={state.review_round.id}
          last={state.completed}
          saving={session.saving}
          onContinue={() => {
            void session.command('acknowledge');
          }}
        />
      </>
    );
  if (state.completed)
    return (
      <section className={styles.roundIntro}>
        <span className={styles.roundLabel}>Все раунды позади</span>
        <h1>Квиз завершён</h1>
        <p>Ответы сохранены. Разбор появится после проверки.</p>
        <Link className={styles.nextButton} to="/results">
          Результаты
        </Link>
      </section>
    );
  if (!state.round) return <Feedback error message="Не удалось найти раунд." />;
  const round = state.round;
  if (!state.attempt)
    return (
      <section className={styles.roundIntro}>
        <span className={styles.roundLabel}>Раунд {round.order_number}</span>
        <h1>{round.name}</h1>
        <div className={styles.introContent}>
          <p className={styles.introInstructions}>{round.instructions}</p>
          <dl className={styles.roundFacts}>
            <div>
              <dt>Время на раунд</dt>
              <dd>
                {Math.floor(round.duration_seconds / 60)}:
                {String(round.duration_seconds % 60).padStart(2, '0')}
              </dd>
            </div>
            <div>
              <dt>Ваши ответы</dt>
              <dd>Сохраняются автоматически</dd>
            </div>
          </dl>
          <p className={styles.roundRule}>
            Выход или сворачивание завершит текущий раунд. Между раундами можно сделать паузу.
          </p>
        </div>
        {session.error && <Feedback error message={session.error} />}
        {media.status === 'loading' && (
          <div className={styles.mediaPreparation} role="status">
            <span>
              {media.total
                ? `Загружаем файлы: ${media.loaded} из ${media.total}`
                : 'Готовим файлы раунда…'}
            </span>
            {media.total > 0 && (
              <progress aria-label="Загрузка медиа раунда" value={media.loaded} max={media.total} />
            )}
            <small>Таймер начнётся после загрузки. Вопросы пока скрыты.</small>
          </div>
        )}
        {media.status === 'error' && (
          <p className={styles.sessionError} role="alert">
            {media.error}
          </p>
        )}
        <button
          className={styles.nextButton}
          disabled={session.saving || media.status === 'loading'}
          onClick={() => {
            void startRound();
          }}
        >
          {media.status === 'loading'
            ? 'Загружаем…'
            : media.status === 'error'
              ? 'Повторить загрузку'
              : 'Начать раунд'}
        </button>
      </section>
    );
  const question = state.questions[questionIndex] || state.questions[0];
  const questionMedia = question.media_id
    ? media.assets[question.media_id] || question.media
    : question.media;
  return (
    <section className={styles.game}>
      <div className={styles.roundHeading}>
        <div>
          <span className={styles.roundLabel}>Раунд {round.order_number}</span>
          <h1>{round.name}</h1>
        </div>
        <div className={styles.clockLabel}>
          <span>Осталось</span>
          <RoundClock
            key={state.attempt.id}
            deadline={state.attempt.deadline}
            serverTime={state.server_time}
            onFinish={session.finish}
            locked={session.locked}
          />
        </div>
      </div>
      {session.error && (
        <p className={styles.sessionError} role="alert">
          {session.error}
        </p>
      )}
      {session.locked ? (
        <section className={styles.roundIntro}>
          <h2>Раунд завершён</h2>
          <p>Ответы заблокированы.</p>
          <button
            className={styles.nextButton}
            onClick={() => {
              void session.finish();
            }}
            disabled={session.saving}
          >
            Продолжить
          </button>
        </section>
      ) : reviewing ? (
        <RoundReview
          questions={state.questions}
          draft={session.draft}
          onQuestion={showQuestion}
          onSend={() => setConfirmSend(true)}
        />
      ) : (
        <>
          <div className={styles.playBody}>
            <article
              className={styles.question}
              data-media={Boolean(questionMedia)}
              aria-label="Текущий вопрос"
            >
              <div className={styles.questionCopy} ref={questionRef}>
                <span className={styles.roundLabel}>
                  Вопрос {questionIndex + 1} из {state.questions.length}
                  {question.is_bonus ? ' · Бонусный' : ''}
                </span>
                <h2>{question.question_text}</h2>
                {question.options.length > 0 && (
                  <ol className={styles.options}>
                    {question.options.map((option, index) => (
                      <li key={index}>
                        <b>{letters[index]}.</b> {option}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
              {questionMedia && (
                <div className={styles.questionMedia}>
                  <QuestionMedia key={question.id} asset={questionMedia} />
                </div>
              )}
            </article>
            <AnswerSheet
              sheetRef={sheetRef}
              currentIndex={questionIndex}
              onSelect={selectAnswer}
              questions={state.questions}
              draft={session.draft}
              round={round}
              disabled={session.locked}
              saveStatus={session.saveStatus}
              saveError={session.saveError}
              onChange={session.updateAnswer}
              onNext={nextQuestion}
              onReview={showReview}
              onRetry={() => {
                void session.command('save');
              }}
            />
          </div>
          <RoundControls
            index={questionIndex}
            total={state.questions.length}
            onPrevious={() => showQuestion(questionIndex - 1)}
            onNext={nextQuestion}
          />
        </>
      )}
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
    <span className={styles.timer} role="timer">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  );
}

export function RoundPlay() {
  const { slug } = useParams();
  const quizzes = useGetQuizzesQuery();
  if (quizzes.isLoading) return <Feedback loading message="Загружаем квиз…" />;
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
