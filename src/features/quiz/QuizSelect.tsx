import { useGetSessionQuery, useGetQuizzesQuery, useGetMyProgressQuery } from '@/app/api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { QuizCatalogCard } from './QuizCatalogCard';
import styles from '@/App.module.scss';

export function QuizSelect() {
  const { data: quizzes = [], isLoading, error, refetch } = useGetQuizzesQuery();
  const session = useGetSessionQuery();
  const progressQuery = useGetMyProgressQuery(undefined, {
    skip: !session.currentData?.user || !!session.error,
    refetchOnMountOrArgChange: true,
    pollingInterval: 15000,
    skipPollingIfUnfocused: true,
  });
  const attempts = new Map(progressQuery.currentData?.map((attempt) => [attempt.quiz_id, attempt]));
  const available = quizzes.filter((quiz) => quiz.is_active);
  return (
    <>
      <section className={styles.catalogIntro} aria-labelledby="catalog-title">
        <div className={styles.sectionHeader}>
          <h1 id="catalog-title">Выберите квиз</h1>
          {!isLoading && !error && (
            <span className={styles.muted}>{available.length} в каталоге</span>
          )}
        </div>
        <p>
          Одна попытка на квиз. Время ограничено в каждом раунде. Баллы появятся после проверки.
        </p>
      </section>
      {session.error && (
        <Feedback
          error
          message="Не удалось проверить вход. Повторите попытку, чтобы увидеть свой прогресс."
          retry={session.refetch}
        />
      )}
      {progressQuery.error && (
        <Feedback error message={errorMessage(progressQuery.error)} retry={progressQuery.refetch} />
      )}
      {isLoading || session.isLoading || progressQuery.isLoading ? (
        <Feedback loading message="Загружаем каталог…" />
      ) : error ? (
        <Feedback error message={errorMessage(error)} retry={refetch} />
      ) : !available.length ? (
        <Feedback message="Пока нет опубликованных квизов. Организатор скоро добавит первую игру." />
      ) : (
        <div className={styles.quizGrid}>
          {available.map((quiz, index) => (
            <QuizCatalogCard
              key={quiz.id}
              quiz={quiz}
              index={index}
              progress={attempts.get(quiz.id)}
              progressReady={!session.error && !progressQuery.error}
            />
          ))}
        </div>
      )}
    </>
  );
}
