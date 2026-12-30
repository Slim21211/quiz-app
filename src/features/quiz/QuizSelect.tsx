import { useState } from 'react';
import { useGetSessionQuery, useGetQuizzesQuery, useGetMyProgressQuery } from '@/app/api';
import { Feedback, isTemporaryFailure } from '@/components/Feedback';
import { QuizCatalogCard } from './QuizCatalogCard';
import styles from './Catalog.module.scss';

export function QuizSelect({ personal = false }: { personal?: boolean }) {
  const [search, setSearch] = useState('');
  const catalog = useGetQuizzesQuery();
  const session = useGetSessionQuery();
  const available = catalog.currentData?.filter((quiz) => quiz.is_active);
  const progress = useGetMyProgressQuery(undefined, {
    skip:
      !session.currentData?.user ||
      !!session.error ||
      (!!catalog.error && !available?.length) ||
      available?.length === 0,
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
    ? available && isTemporaryFailure(catalog.error)
      ? 'Не удалось обновить список квизов.'
      : 'Не удалось загрузить список квизов.'
    : session.error
      ? 'Не удалось проверить вход.'
      : progress.error
        ? progress.currentData && isTemporaryFailure(progress.error)
          ? 'Не удалось обновить ваш прогресс.'
          : 'Не удалось загрузить ваш прогресс.'
        : null;

  function retry(): void {
    if (catalog.error) void catalog.refetch();
    if (session.error) void session.refetch();
    if (progress.error && !progress.isUninitialized) void progress.refetch();
  }

  const progressReady =
    !session.error &&
    (!progress.error || (!!progress.currentData && isTemporaryFailure(progress.error)));
  const catalogReady = !catalog.error || isTemporaryFailure(catalog.error);
  const quizzes = (available || []).filter(
    (quiz) => !personal || (progressReady && attempts.has(quiz.id)),
  );
  const searchable = quizzes.length >= 6 || !!search;
  const query = search.trim().toLocaleLowerCase('ru');
  const matches = quizzes.filter((quiz) => quiz.name.toLocaleLowerCase('ru').includes(query));
  const groups = [
    {
      title: 'В процессе',
      items: matches.filter((quiz) => progressReady && attempts.get(quiz.id)?.completed === false),
    },
    {
      title: 'Доступные',
      items: matches.filter((quiz) => !progressReady || !attempts.has(quiz.id)),
    },
    {
      title: 'Пройденные',
      items: matches.filter((quiz) => progressReady && attempts.get(quiz.id)?.completed),
    },
  ].filter((group) => group.items.length);

  return (
    <>
      <div className={styles.heading}>
        <h1>{personal ? 'Мои прохождения' : 'Выберите квиз'}</h1>
        {searchable && (
          <input
            type="search"
            aria-label="Поиск по названию"
            placeholder="Найти квиз"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        )}
      </div>
      {loading ? (
        <Feedback loading message="Загружаем квизы…" />
      ) : message ? (
        <Feedback error message={message} retry={retry} />
      ) : (
        !groups.length && (
          <Feedback
            message={
              query
                ? 'Квизы не найдены.'
                : personal
                  ? 'Вы пока не начинали ни одного квиза.'
                  : 'Опубликованных квизов пока нет.'
            }
          />
        )
      )}
      {!loading &&
        catalogReady &&
        groups.map((group) => (
          <section key={group.title} className={styles.group} aria-label={group.title}>
            {(groups.length > 1 || group.title === 'Пройденные') && <h2>{group.title}</h2>}
            {group.items.map((quiz) => (
              <QuizCatalogCard
                key={quiz.id}
                quiz={quiz}
                progress={progressReady ? attempts.get(quiz.id) : undefined}
                progressReady={progressReady}
              />
            ))}
          </section>
        ))}
    </>
  );
}
