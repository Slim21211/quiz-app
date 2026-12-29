import { useState } from 'react';
import { useDispatch } from 'react-redux';
import { Link, useParams, useNavigate } from 'react-router-dom';
import { api, useGetMyReviewQuery, useGetQuizzesQuery, useGetResultsQuery } from '@/app/api';
import { Feedback, Spinner, errorMessage } from '@/components/Feedback';
import { QuizPicker } from '@/components/QuizPicker';
import { ResultGroups } from './ResultGroups';
import { PersonalResults } from './PersonalResults';
import styles from '@/App.module.scss';

export function Results() {
  const dispatch = useDispatch();
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState('');
  const {
    data: quizzes = [],
    isLoading,
    error: quizzesError,
    refetch: refetchQuizzes,
  } = useGetQuizzesQuery();
  const activeQuizzes = quizzes.filter((item) => item.is_active);
  const quiz = slug
    ? activeQuizzes.find((item) => item.slug === slug)
    : activeQuizzes.find((item) => item.id === selectedId) || activeQuizzes[0];
  const options = {
    skip: !quiz || !!quizzesError,
    pollingInterval: 15000,
    skipPollingIfUnfocused: true,
  };
  const ranking = useGetResultsQuery(quiz?.id || '', options);
  const review = useGetMyReviewQuery(quiz?.id || '', {
    ...options,
    refetchOnMountOrArgChange: true,
  });
  const refreshing = ranking.isFetching || review.isFetching;
  const failure =
    ranking.error && review.error
      ? 'Не удалось загрузить результаты.'
      : ranking.error
        ? 'Не удалось загрузить рейтинг участников.'
        : review.error
          ? 'Не удалось загрузить ваш результат.'
          : null;

  function refresh(): void {
    if (ranking.error) void ranking.refetch();
    if (review.error) void review.refetch();
    if (!failure) dispatch(api.util.invalidateTags(['Answer', 'Progress']));
  }
  return (
    <>
      <div className={styles.pageHeading}>
        <h1>Результаты</h1>
      </div>
      {isLoading ? (
        <Feedback loading message="Загружаем квизы…" />
      ) : quizzesError ? (
        <Feedback error message={errorMessage(quizzesError)} retry={refetchQuizzes} />
      ) : !quiz ? (
        <Feedback
          message={slug ? 'Квиз не найден или скрыт из каталога.' : 'Пока нет доступных квизов.'}
        />
      ) : (
        <>
          <div className={styles.resultsToolbar}>
            <QuizPicker
              quizzes={activeQuizzes}
              selected={quiz.id}
              onChange={(quizId) => {
                const selected = activeQuizzes.find((item) => item.id === quizId);
                setSelectedId(quizId);
                if (slug && selected) navigate(`/quiz/${selected.slug}/results`);
              }}
            />
            <button className={styles.secondary} onClick={refresh} disabled={refreshing}>
              {refreshing && <Spinner />} {failure ? 'Повторить' : 'Обновить'}
            </button>
          </div>
          {failure && <Feedback error message={failure} />}
          {review.currentData && !review.error && (
            <PersonalResults key={quiz.id} result={review.currentData} />
          )}
          {ranking.currentData && !ranking.error && <ResultGroups results={ranking.currentData} />}
          <Link to="/" className={styles.textButton}>
            К каталогу квизов
          </Link>
        </>
      )}
    </>
  );
}
