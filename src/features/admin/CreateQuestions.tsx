import type { FormEvent } from 'react';
import { useState } from 'react';
import { useGetQuizzesQuery, useCreateQuizMutation, useUpdateQuizMutation } from '@/app/api';
import { QuizPicker } from '@/components/QuizPicker';
import { Feedback, errorMessage } from '@/components/Feedback';
import { RoundEditor } from '@/features/rounds/RoundEditor';
import styles from '@/App.module.scss';

export function CreateQuestions() {
  const quizzes = useGetQuizzesQuery();
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState('');
  const [create, creating] = useCreateQuizMutation();
  const [update, updating] = useUpdateQuizMutation();
  const selected = quizzes.data?.find((quiz) => quiz.id === selectedId) || quizzes.data?.[0];
  async function createQuiz(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError('');
    try {
      const quiz = await create({ name, slug }).unwrap();
      setSelectedId(quiz.id);
      setName('');
      setSlug('');
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }
  return (
    <>
      <div className={styles.pageHeading}>
        <h1>Студия квизов</h1>
        <p>Раунды, вопросы и медиа. После первого участника содержание фиксируется.</p>
      </div>
      {error && <Feedback error message={error} />}
      <details className={styles.panel}>
        <summary>Создать квиз</summary>
        <form className={styles.stack} onSubmit={createQuiz}>
          <label className={styles.field}>
            Название
            <input
              required
              maxLength={120}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className={styles.field}>
            Адрес
            <input
              required
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              maxLength={80}
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
            />
          </label>
          <button className={styles.primary} disabled={creating.isLoading}>
            Создать черновик
          </button>
        </form>
      </details>
      {quizzes.isLoading ? (
        <Feedback message="Загружаем квизы…" />
      ) : quizzes.error ? (
        <Feedback error message={errorMessage(quizzes.error)} retry={quizzes.refetch} />
      ) : selected ? (
        <>
          <section className={styles.panel}>
            <div className={styles.toolbar}>
              <QuizPicker
                quizzes={quizzes.data || []}
                selected={selected.id}
                onChange={setSelectedId}
              />
              <button
                className={styles.secondary}
                disabled={updating.isLoading}
                onClick={() => {
                  setError('');
                  void update({ id: selected.id, is_active: !selected.is_active })
                    .unwrap()
                    .catch((requestError: unknown) => setError(errorMessage(requestError)));
                }}
              >
                {selected.is_active ? 'Скрыть' : 'Опубликовать'}
              </button>
            </div>
          </section>
          <p className={styles.muted}>
            {selected.is_active
              ? 'Для изменения содержания скройте квиз. После первого участника редактирование закрывается.'
              : 'После первого участника содержание изменить нельзя.'}
          </p>
          {!selected.is_active && <RoundEditor key={selected.id} quizId={selected.id} />}
        </>
      ) : (
        <Feedback message="Создайте первый квиз." />
      )}
    </>
  );
}
