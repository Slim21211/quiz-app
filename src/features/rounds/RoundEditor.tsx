import type { FormEvent } from 'react';
import type { QuizRound } from './types';
import { useState } from 'react';
import { useGetQuestionsQuery, useDeleteQuestionMutation } from '@/app/api';
import { useRoundsQuery, useSaveRoundMutation, useDeleteRoundMutation } from './api';
import { Feedback, Spinner, errorMessage, isTemporaryFailure } from '@/components/Feedback';
import { QuestionEditor } from './QuestionEditor';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import common from '@/App.module.scss';
import styles from './Rounds.module.scss';

function RoundSettings({
  round,
  quizId,
  order,
  onSaved,
}: {
  round?: QuizRound;
  quizId: string;
  order: number;
  onSaved: () => void;
}) {
  const [name, setName] = useState(round?.name || '');
  const [instructions, setInstructions] = useState(round?.instructions || '');
  const [duration, setDuration] = useState(round?.duration_seconds || 300);
  const [position, setPosition] = useState(round?.order_number || order);
  const [stakeMode, setStakeMode] = useState<QuizRound['stake_mode']>(round?.stake_mode || 'none');
  const [save, saving] = useSaveRoundMutation();
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    try {
      await save({
        id: round?.id,
        quiz_id: quizId,
        name,
        instructions,
        duration_seconds: duration,
        order_number: position,
        stake_mode: stakeMode,
      }).unwrap();
      onSaved();
    } catch {
      /* The mutation error is rendered below. */
    }
  }
  return (
    <form className={common.stack} onSubmit={submit}>
      <h3>{round ? 'Настройки раунда' : 'Добавить раунд'}</h3>
      <label className={common.field}>
        Название
        <input
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label className={common.field}>
        Правила
        <textarea
          maxLength={4000}
          value={instructions}
          onChange={(event) => setInstructions(event.target.value)}
        />
      </label>
      <div className={common.actions}>
        <label className={common.field}>
          Время, секунды
          <input
            required
            type="number"
            min={15}
            max={3600}
            value={duration}
            onChange={(event) => setDuration(Number(event.target.value))}
          />
        </label>
        <label className={common.field}>
          Порядковый номер
          <input
            required
            type="number"
            min={1}
            max={1000}
            value={position}
            onChange={(event) => setPosition(Number(event.target.value))}
          />
        </label>
      </div>
      <label className={common.field}>
        Ставки
        <select
          value={stakeMode}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'none' || value === 'bonus' || value === 'points') setStakeMode(value);
          }}
        >
          <option value="none">Без ставок</option>
          <option value="bonus">Ставка прибавляется к баллам; ошибка — минус ставка</option>
          <option value="points">Ставка задаёт стоимость ответа; ошибка — минус ставка</option>
        </select>
      </label>
      <small>
        Для смены порядка используйте свободный номер. Например, 1 → 100, 2 → 1, 100 → 2.
      </small>
      {saving.error && <Feedback error message={errorMessage(saving.error)} />}
      <button className={common.secondary} disabled={saving.isLoading}>
        {saving.isLoading && <Spinner />} Сохранить раунд
      </button>
    </form>
  );
}

export function RoundEditor({ quizId }: { quizId: string }) {
  const rounds = useRoundsQuery(quizId);
  const questions = useGetQuestionsQuery(quizId);
  const [selectedId, setSelectedId] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [addingRound, setAddingRound] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<{
    kind: 'round' | 'question';
    id: string;
  } | null>(null);
  const [deleteQuestion, deletingQuestion] = useDeleteQuestionMutation();
  const [deleteRound, deletingRound] = useDeleteRoundMutation();
  const removing = deletingQuestion.isLoading || deletingRound.isLoading;
  const refreshError = rounds.error || questions.error;
  const busy = removing || questions.isFetching || rounds.isFetching || !!refreshError;
  const selected = rounds.data?.find((round) => round.id === selectedId) || rounds.data?.[0];
  if (rounds.isLoading || questions.isLoading)
    return <Feedback loading message="Загружаем раунды…" />;
  const feedback = refreshError && (
    <Feedback
      error
      message={errorMessage(rounds.error || questions.error)}
      retry={() => {
        if (rounds.error) void rounds.refetch();
        if (questions.error) void questions.refetch();
      }}
    />
  );
  if (
    (rounds.error && (!rounds.currentData || !isTemporaryFailure(rounds.error))) ||
    (questions.error && (!questions.currentData || !isTemporaryFailure(questions.error)))
  )
    return feedback;
  return (
    <div className={styles.editor}>
      {feedback}
      <ConfirmDialog
        open={confirmation !== null}
        title={confirmation?.kind === 'round' ? 'Удалить раунд?' : 'Удалить вопрос?'}
        message="Это действие нельзя отменить."
        confirmLabel="Удалить"
        onCancel={() => setConfirmation(null)}
        onConfirm={() => {
          if (!confirmation) return;
          const target = confirmation;
          setConfirmation(null);
          setError('');
          const request =
            target.kind === 'round' ? deleteRound(target.id) : deleteQuestion(target.id);
          void request
            .unwrap()
            .then(() => {
              setEditing((current) =>
                target.kind === 'round' || current === target.id ? null : current,
              );
            })
            .catch((requestError: unknown) => setError(errorMessage(requestError)));
        }}
      />
      {removing && <Feedback loading message="Удаляем…" />}
      {error && <Feedback error message={error} />}
      <div className={styles.editorGrid}>
        <aside className={common.panel}>
          <h2>Раунды</h2>
          <ol className={styles.roundList}>
            {rounds.data?.map((round) => (
              <li key={round.id}>
                <button
                  disabled={removing}
                  className={round.id === selected?.id ? common.primary : common.secondary}
                  onClick={() => {
                    setSelectedId(round.id);
                    setEditing(null);
                    setAddingRound(false);
                  }}
                >
                  {round.order_number}. {round.name}
                </button>
              </li>
            ))}
          </ol>
          <button className={common.textButton} onClick={() => setAddingRound(!addingRound)}>
            Добавить раунд
          </button>
        </aside>
        <section className={common.panel}>
          {addingRound ? (
            <RoundSettings
              quizId={quizId}
              order={Math.max(0, ...(rounds.data || []).map((round) => round.order_number)) + 1}
              onSaved={() => setAddingRound(false)}
            />
          ) : (
            selected && (
              <>
                <details>
                  <summary>Настройки · {selected.name}</summary>
                  <RoundSettings
                    key={selected.id}
                    round={selected}
                    quizId={quizId}
                    order={selected.order_number}
                    onSaved={() => {}}
                  />
                  <button
                    disabled={busy}
                    className={common.dangerText}
                    onClick={() => {
                      setConfirmation({ kind: 'round', id: selected.id });
                    }}
                  >
                    Удалить пустой раунд
                  </button>
                </details>
                <hr />
                {editing !== null ? (
                  <QuestionEditor
                    key={`${selected.id}:${editing}`}
                    round={selected}
                    question={questions.data?.find((question) => question.id === editing)}
                    onSaved={() => setEditing(null)}
                    onCancel={() => setEditing(null)}
                  />
                ) : (
                  <button className={common.primary} onClick={() => setEditing('new')}>
                    Добавить вопрос
                  </button>
                )}
                <ol className={common.questionList}>
                  {questions.data
                    ?.filter((question) => question.round_id === selected.id)
                    .map((question) => (
                      <li key={question.id}>
                        <span className={common.stepNumber}>
                          {question.is_bonus ? '+' : question.order_number}
                        </span>
                        <div>
                          <h3>{question.question_text}</h3>
                          <p className={common.muted}>
                            {question.correct_answer} · {question.points} балл.
                          </p>
                          <div className={common.actions}>
                            <button
                              className={common.textButton}
                              disabled={busy}
                              onClick={() => setEditing(question.id)}
                            >
                              Изменить
                            </button>
                            <button
                              disabled={busy}
                              className={common.dangerText}
                              onClick={() => {
                                setConfirmation({ kind: 'question', id: question.id });
                              }}
                            >
                              Удалить
                            </button>
                          </div>
                        </div>
                      </li>
                    ))}
                </ol>
              </>
            )
          )}
        </section>
      </div>
    </div>
  );
}
