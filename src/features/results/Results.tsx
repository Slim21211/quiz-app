import type { Quiz } from '@/types';
import { useState } from 'react';
import { Link, useParams, useNavigate } from 'react-router-dom';
import {
  useGetMyReviewQuery,
  useGetQuizzesQuery,
  useGetResultsQuery,
  useGetReviewSummaryQuery,
} from '@/app/api';
import { Feedback, Spinner, errorMessage, isTemporaryFailure } from '@/components/Feedback';
import { QuizPicker } from '@/components/QuizPicker';
import { ResultGroups } from './ResultGroups';
import { PersonalResults } from './PersonalResults';
import common from '@/App.module.scss';
import styles from './Results.module.scss';

export function Results() {
  const { slug } = useParams<{ slug: string }>();
  const catalog = useGetQuizzesQuery();
  const quizzes = catalog.currentData?.filter((item) => item.is_active) || [];
  const quiz = slug ? quizzes.find((item) => item.slug === slug) : quizzes[0];
  const unavailable = catalog.error && (!quiz || !isTemporaryFailure(catalog.error));
  return (
    <>
      <h1 className={common.pageHeading}>Результаты</h1>
      {catalog.isLoading ? (
        <Feedback loading message="Загружаем квизы…" />
      ) : unavailable ? (
        <Feedback error message={errorMessage(catalog.error)} retry={catalog.refetch} />
      ) : !quiz ? (
        <Feedback
          message={slug ? 'Квиз не найден или скрыт из каталога.' : 'Пока нет доступных квизов.'}
        />
      ) : (
        <SelectedResults
          key={quiz.id}
          quiz={quiz}
          quizzes={quizzes}
          retryCatalog={catalog.error ? catalog.refetch : undefined}
        />
      )}
    </>
  );
}

function SelectedResults({
  quiz,
  quizzes,
  retryCatalog,
}: {
  quiz: Quiz;
  quizzes: Quiz[];
  retryCatalog?: () => void;
}) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const options = {
    pollingInterval: 15000,
    skipPollingIfUnfocused: true,
    refetchOnMountOrArgChange: true,
  };
  const ranking = useGetResultsQuery(quiz.id, options);
  const summary = useGetReviewSummaryQuery(quiz.id, {
    ...options,
    pollingInterval: expanded ? 0 : options.pollingInterval,
  });
  const detail = useGetMyReviewQuery(quiz.id, { ...options, skip: !expanded });
  const review = expanded ? detail : summary;
  const refreshing = ranking.isFetching || review.isFetching;
  const data = ranking.currentData;
  const personal = review.currentData ?? (expanded ? summary.currentData : undefined);
  const visible =
    (!ranking.error || isTemporaryFailure(ranking.error)) &&
    (!review.error || isTemporaryFailure(review.error));
  const failure = retryCatalog
    ? 'Не удалось обновить список квизов.'
    : ranking.error && review.error
      ? 'Не удалось загрузить результаты.'
      : ranking.error
        ? data && visible
          ? 'Не удалось обновить рейтинг. Показаны последние данные.'
          : 'Не удалось загрузить рейтинг участников.'
        : review.error
          ? personal && visible
            ? 'Не удалось обновить ваш результат.'
            : 'Не удалось загрузить ваш результат.'
          : null;

  function refresh(): void {
    retryCatalog?.();
    if (ranking.error || !failure) void ranking.refetch();
    if (review.error || !failure) void review.refetch();
  }
  return (
    <>
      <div className={styles.resultsToolbar}>
        <QuizPicker
          quizzes={quizzes}
          selected={quiz.id}
          onChange={(quizId) => {
            const selected = quizzes.find((item) => item.id === quizId);
            if (selected) navigate(`/quiz/${selected.slug}/results`);
          }}
        />
        <button className={common.secondary} onClick={refresh} disabled={refreshing}>
          {refreshing && <Spinner />} {failure ? 'Повторить' : 'Обновить'}
        </button>
      </div>
      {failure && <Feedback error message={failure} />}
      {visible && personal && (
        <PersonalResults
          result={personal}
          expanded={expanded}
          onToggle={() => {
            if (expanded) void summary.refetch();
            setExpanded(!expanded);
          }}
          answers={detail.currentData?.status === 'ready' ? detail.currentData.answers : undefined}
          loading={detail.isFetching && !detail.currentData}
        />
      )}
      {visible && data && <ResultGroups results={data} />}
      <Link to="/" className={common.textButton}>
        К каталогу квизов
      </Link>
    </>
  );
}
