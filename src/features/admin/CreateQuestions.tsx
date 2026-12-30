import type { FormEvent } from 'react';
import { useState } from 'react';
import { useGetQuizzesQuery, useCreateQuizMutation } from '@/app/api';
import { QuizPicker } from '@/components/QuizPicker';
import { Feedback, Spinner, errorMessage, isTemporaryFailure } from '@/components/Feedback';
import { QuizManagement } from './QuizManagement';
import styles from '@/App.module.scss';

export function CreateQuestions() {
  const quizzes = useGetQuizzesQuery(undefined, { refetchOnMountOrArgChange: true });
  const [selectedId, setSelectedId] = useState('');
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState('');
  const [create, creating] = useCreateQuizMutation();
  const stale = quizzes.currentData?.length && isTemporaryFailure(quizzes.error);
  const selected = quizzes.data?.find((quiz) => quiz.id === selectedId) || quizzes.data?.[0];
  async function createQuiz(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (creating.isLoading) return;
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
          {error && <Feedback error message={error} />}
          <button className={styles.primary} disabled={creating.isLoading}>
            {creating.isLoading && <Spinner />}
            Создать черновик
          </button>
        </form>
      </details>
      {!!stale && (
        <Feedback error message="Не удалось обновить список квизов." retry={quizzes.refetch} />
      )}
      {quizzes.isLoading ? (
        <Feedback loading message="Загружаем квизы…" />
      ) : quizzes.error && !stale ? (
        <Feedback error message={errorMessage(quizzes.error)} retry={quizzes.refetch} />
      ) : selected ? (
        <>
          <div className={styles.toolbar}>
            <QuizPicker
              quizzes={quizzes.data || []}
              selected={selected.id}
              onChange={setSelectedId}
            />
          </div>
          <QuizManagement
            key={selected.id}
            quiz={selected}
            refreshing={quizzes.isFetching || !!stale}
          />
        </>
      ) : (
        <Feedback message="Создайте первый квиз." />
      )}
    </>
  );
}
