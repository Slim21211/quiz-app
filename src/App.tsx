import {
  BrowserRouter,
  Routes,
  Route,
  NavLink,
  Navigate,
  Outlet,
  Link,
  useLocation,
} from 'react-router-dom';
import { Provider } from 'react-redux';
import { store } from './app/store';
import { useGetSessionQuery, useGetReviewCountQuery, useLogoutMutation } from './app/api';
import { usePlayViewport } from './hooks/usePlayViewport';
import { ScrollToTop } from './components/ScrollToTop';
import { AdminGate } from './components/AdminGate';
import { Feedback, errorMessage } from './components/Feedback';
import { CreateQuestions } from './features/admin/CreateQuestions';
import { CheckResults } from './features/admin/CheckResults';
import { RoundPlay } from './features/rounds/RoundPlay';
import { lazy, Suspense } from 'react';
import { Results } from './features/results/Results';
import { QuizSelect } from './features/quiz/QuizSelect';
import { finishRoundBeforeLogout } from './features/rounds/roundExit';
import styles from './App.module.scss';

const Login = lazy(() =>
  import('./features/auth/Login').then((module) => ({ default: module.Login })),
);
const VkCallback = lazy(() =>
  import('./features/auth/Login').then((module) => ({ default: module.VkCallback })),
);

function Layout() {
  const { pathname } = useLocation();
  const playingQuiz = /^\/quiz\/[^/]+\/?$/.test(pathname);
  usePlayViewport(playingQuiz);
  const showingQuizResults = /^\/quiz\/[^/]+\/results\/?$/.test(pathname);
  const { data } = useGetSessionQuery();
  const reviewCount = useGetReviewCountQuery(undefined, {
    skip: !data?.admin,
    pollingInterval: 15000,
    refetchOnMountOrArgChange: true,
  });
  const [logout, { error, isLoading }] = useLogoutMutation();
  return (
    <div
      className={`${styles.app} ${playingQuiz ? styles.playViewport : ''}`}
      data-play-viewport={playingQuiz}
    >
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link className={styles.brand} to="/" aria-label="Quizroom — каталог квизов">
            <img className={styles.brandMark} src="/brand.svg" alt="" width="36" height="36" />
            Quizroom
          </Link>
          {playingQuiz ? (
            <Link className={styles.playCatalog} to="/">
              В каталог
            </Link>
          ) : (
            <nav className={styles.nav} aria-label="Главная навигация">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  isActive || (pathname.startsWith('/quiz/') && !showingQuizResults)
                    ? styles.activeNav
                    : undefined
                }
              >
                Квизы
              </NavLink>
              <NavLink
                to="/results"
                className={({ isActive }) =>
                  isActive || showingQuizResults ? styles.activeNav : undefined
                }
              >
                Результаты
              </NavLink>
              <NavLink
                to="/admin"
                className={({ isActive }) => (isActive ? styles.activeNav : undefined)}
              >
                Управление
                {data?.admin && (
                  <span
                    className={styles.navCount}
                    aria-label={
                      reviewCount.error
                        ? 'Не удалось обновить число непроверенных ответов'
                        : reviewCount.data
                          ? `Непроверенных ответов: ${reviewCount.data.count}`
                          : 'Загружаем число непроверенных ответов'
                    }
                  >
                    {reviewCount.error
                      ? '?'
                      : reviewCount.data
                        ? reviewCount.data.count > 99
                          ? '99+'
                          : reviewCount.data.count
                        : '…'}
                  </span>
                )}
              </NavLink>
            </nav>
          )}
          {!playingQuiz && data?.user && (
            <button
              className={styles.textButton}
              disabled={isLoading}
              onClick={() => {
                void finishRoundBeforeLogout().then(() =>
                  logout()
                    .unwrap()
                    .catch(() => {}),
                );
              }}
            >
              Выйти
            </button>
          )}
          {!playingQuiz && !data?.user && (
            <Link className={styles.textButton} to="/login">
              Войти
            </Link>
          )}
        </div>
      </header>
      <main className={styles.main}>
        {error && <Feedback error message={errorMessage(error)} />}
        <Suspense fallback={<Feedback message="Загружаем страницу…" />}>
          <Outlet />
        </Suspense>
      </main>
      {!playingQuiz && (
        <footer className={styles.footer}>
          <span>Quizroom</span>
          <span>Знания решают. Попробуйте свои силы.</span>
        </footer>
      )}
    </div>
  );
}

function AdminLayout() {
  return (
    <AdminGate>
      <nav className={styles.tabs} aria-label="Управление квизами">
        <NavLink
          to="/admin/quizzes"
          className={({ isActive }) => (isActive ? styles.activeTab : undefined)}
        >
          Квизы и вопросы
        </NavLink>
        <NavLink
          to="/admin/check"
          className={({ isActive }) => (isActive ? styles.activeTab : undefined)}
        >
          Проверка ответов
        </NavLink>
      </nav>
      <Outlet />
    </AdminGate>
  );
}

function App() {
  return (
    <Provider store={store}>
      <BrowserRouter>
        <ScrollToTop />
        <Routes>
          <Route element={<Layout />}>
            <Route index element={<QuizSelect />} />
            <Route path="login" element={<Login />} />
            <Route path="auth/vk" element={<VkCallback />} />
            <Route path="select" element={<Navigate to="/" replace />} />
            <Route path="quiz/main" element={<Navigate to="/quiz/new-year" replace />} />
            <Route path="quiz/:slug" element={<RoundPlay />} />
            <Route path="quiz/:slug/results" element={<Results />} />
            <Route path="results" element={<Results />} />
            <Route path="admin" element={<AdminLayout />}>
              <Route index element={<Navigate to="/admin/quizzes" replace />} />
              <Route path="quizzes" element={<CreateQuestions />} />
              <Route path="questions" element={<Navigate to="/admin/quizzes" replace />} />
              <Route path="check" element={<CheckResults />} />
            </Route>
            <Route
              path="*"
              element={
                <section className={styles.panel}>
                  <h1>Страница не найдена</h1>
                  <Link to="/" className={styles.primary}>
                    Открыть каталог
                  </Link>
                </section>
              }
            />
          </Route>
        </Routes>
      </BrowserRouter>
    </Provider>
  );
}
export default App;
