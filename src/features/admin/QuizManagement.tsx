import type { FormEvent } from 'react';
import type { Quiz } from '@/types';
import { useState } from 'react';
import { useUpdateQuizMutation } from '@/app/api';
import { useResetOwnTestMutation } from '@/features/rounds/api';
import { RoundEditor } from '@/features/rounds/RoundEditor';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Feedback, Spinner, errorMessage } from '@/components/Feedback';
import styles from '@/App.module.scss';
import layout from './QuizManagement.module.scss';

function QuizNameForm({ quiz, onSaved }: { quiz: Quiz; onSaved: () => void }) {
  const [name, setName] = useState(quiz.name);
  const [update, state] = useUpdateQuizMutation();
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    try {
      await update({ id: quiz.id, name: name.trim() }).unwrap();
      onSaved();
    } catch {
      /* The mutation error is rendered below. */
    }
  }
  return (
    <form className={layout.nameForm} onSubmit={submit}>
      <label className={styles.field}>
        Название квиза
        <input
          disabled={state.isLoading}
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <p className={styles.muted}>Адрес: /quiz/{quiz.slug}</p>
      {state.error && <Feedback error message={errorMessage(state.error)} />}
      <button
        className={styles.secondary}
        disabled={state.isLoading || !name.trim() || name.trim() === quiz.name}
      >
        {state.isLoading && <Spinner />} Сохранить название
      </button>
    </form>
  );
}

export function QuizManagement({ quiz, refreshing }: { quiz: Quiz; refreshing: boolean }) {
  const [update, updating] = useUpdateQuizMutation();
  const [reset, resetting] = useResetOwnTestMutation();
  const [confirmEdit, setConfirmEdit] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const participants = quiz.participant_count || 0;
  const locked = participants > 0;
  const ownTest = quiz.can_reset_test_attempt === true;
  const busy = updating.isLoading || resetting.isLoading || refreshing;
  async function togglePublication(): Promise<void> {
    setError('');
    setMessage('');
    try {
      await update({ id: quiz.id, is_active: !quiz.is_active }).unwrap();
      setMessage(quiz.is_active ? 'Квиз скрыт из каталога.' : 'Квиз опубликован.');
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }
  async function edit(): Promise<void> {
    setConfirmEdit(false);
    setError('');
    setMessage('');
    try {
      if (quiz.is_active) await update({ id: quiz.id, is_active: false }).unwrap();
      if (ownTest) await reset(quiz.id).unwrap();
      setMessage(
        ownTest
          ? 'Ваше тестовое прохождение сброшено. Можно изменить раунды и вопросы.'
          : 'Квиз скрыт. Можно изменить раунды и вопросы.',
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }
  return (
    <>
      <ConfirmDialog
        open={confirmEdit}
        title={ownTest ? 'Сбросить тест и редактировать?' : 'Перейти к редактированию?'}
        message={
          ownTest
            ? 'Квиз будет скрыт из каталога. Ваше тестовое прохождение и его ответы будут удалены. Вопросы и медиа останутся. После правок квиз можно опубликовать снова.'
            : 'Квиз будет скрыт из каталога на время правок. После изменения вопросов опубликуйте его снова.'
        }
        confirmLabel={ownTest ? 'Сбросить и открыть' : 'Редактировать'}
        onCancel={() => setConfirmEdit(false)}
        onConfirm={() => {
          void edit();
        }}
      />
      {error && <Feedback error message={error} />}
      {message && <Feedback message={message} />}
      <section className={`${styles.panel} ${layout.layout}`}>
        <div className={styles.sectionHeader}>
          <h2>Настройки квиза</h2>
          <span className={styles.badge}>
            {busy && <Spinner />}
            {quiz.is_active ? 'Опубликован' : 'Скрыт'}
          </span>
        </div>
        <QuizNameForm
          key={`${quiz.id}:${quiz.name}`}
          quiz={quiz}
          onSaved={() => {
            setMessage('Название сохранено.');
            setError('');
          }}
        />
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.secondary}
            disabled={busy}
            onClick={() => {
              void togglePublication();
            }}
          >
            {quiz.is_active ? 'Скрыть' : 'Опубликовать'}
          </button>
          {quiz.is_active && (!locked || ownTest) && (
            <button
              type="button"
              className={styles.primary}
              disabled={busy}
              onClick={() => setConfirmEdit(true)}
            >
              Редактировать
            </button>
          )}
          {!quiz.is_active && ownTest && (
            <button
              type="button"
              className={styles.secondary}
              disabled={busy}
              onClick={() => setConfirmEdit(true)}
            >
              Сбросить моё тестовое прохождение
            </button>
          )}
        </div>
      </section>
      {locked ? (
        <Feedback
          message={
            ownTest
              ? 'Вопросы заблокированы вашим тестовым прохождением. Сбросьте его с помощью кнопки выше, чтобы продолжить редактирование.'
              : `Прохождений: ${participants}. Есть результаты других участников, поэтому раунды и вопросы зафиксированы. Название и видимость квиза можно менять.`
          }
        />
      ) : quiz.is_active ? (
        <Feedback message="Для правки раундов и вопросов нажмите «Редактировать». На время изменений квиз будет скрыт из каталога." />
      ) : (
        <RoundEditor key={quiz.id} quizId={quiz.id} />
      )}
    </>
  );
}
