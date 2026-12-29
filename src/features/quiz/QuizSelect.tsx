import { useGetSessionQuery, useGetQuizzesQuery, useGetMyProgressQuery } from '@/app/api';
import { Feedback } from '@/components/Feedback';
import { QuizCatalogCard } from './QuizCatalogCard';
import styles from '@/App.module.scss';

export function QuizSelect() {
  const catalog = useGetQuizzesQuery();
  const session = useGetSessionQuery();
  const available = catalog.currentData?.filter((quiz) => quiz.is_active);
  const progress = useGetMyProgressQuery(undefined, {
    skip:
      !session.currentData?.user || !!session.error || !!catalog.error || available?.length === 0,
    refetchOnMountOrArgChange: true,
    pollingInterval: 15000,
    skipPollingIfUnfocused: true,
  });
  const attempts = new Map(progress.currentData?.map((attempt) => [attempt.quiz_id, attempt]));
  const loading =
    (catalog.isFetching && !catalog.currentData) ||
    (session.isFetching && !session.currentData) ||
    (progress.isFetching && !progress.currentData);
  const message = catalog.error
    ? 'Не удалось загрузить список квизов.'
    : session.error
      ? 'Не удалось проверить вход.'
      : progress.error
        ? 'Не удалось загрузить ваш прогресс.'
        : null;

  function retry(): void {
    if (catalog.error) void catalog.refetch();
    if (session.error) void session.refetch();
    else if (!catalog.error && progress.error) void progress.refetch();
  }

  return (
    <>
      <h1 className={styles.catalogTitle}>Выберите квиз</h1>
      {loading ? (
        <Feedback loading message="Загружаем квизы…" />
      ) : message ? (
        <Feedback error message={message} retry={retry} />
      ) : (
        !available?.length && <Feedback message="Опубликованных квизов пока нет." />
      )}
      {!!available?.length && !loading && (
        <div className={styles.quizGrid}>
          {available.map((quiz) => (
            <QuizCatalogCard
              key={quiz.id}
              quiz={quiz}
              progress={attempts.get(quiz.id)}
              progressReady={!message}
            />
          ))}
        </div>
      )}
    </>
  );
}
