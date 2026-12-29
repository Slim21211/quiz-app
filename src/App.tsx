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
import { RequestProgress } from './components/RequestProgress';
import { ScrollToTop } from './components/ScrollToTop';
import { AdminGate } from './components/AdminGate';
import { UserGate } from './features/auth/UserGate';
import { Account } from './features/auth/Account';
import { Feedback, Spinner, errorMessage } from './components/Feedback';
import { CreateQuestions } from './features/admin/CreateQuestions';
import { CheckResults } from './features/admin/CheckResults';
import { RoundPlay } from './features/rounds/RoundPlay';
import { lazy, Suspense } from 'react';
import { Results } from './features/results/Results';
import { QuizSelect } from './features/quiz/QuizSelect';
import styles from './App.module.scss';

function LoginLoadError() {
  return (
    <Feedback
      error
      message="Не удалось загрузить форму входа. Проверьте соединение и повторите попытку."
      retry={() => window.location.reload()}
    />
  );
}

function loadLoginPage(page: 'Login' | 'VkCallback') {
  return lazy(async () => {
    try {
      const module = await import('./features/auth/Login');
      return { default: module[page] };
    } catch {
      return { default: LoginLoadError };
    }
  });
}

const Login = loadLoginPage('Login');
const VkCallback = loadLoginPage('VkCallback');

function Layout() {
  const { pathname } = useLocation();
  const playingQuiz = /^\/quiz\/[^/]+\/?$/.test(pathname);
  usePlayViewport(playingQuiz);
  const showingQuizResults = /^\/quiz\/[^/]+\/results\/?$/.test(pathname);
  const session = useGetSessionQuery();
  const data = session.currentData;
  const reviewCount = useGetReviewCountQuery(undefined, {
    skip: playingQuiz || !data?.admin,
    pollingInterval: 15000,
    skipPollingIfUnfocused: true,
    refetchOnMountOrArgChange: true,
  });
  const [logout, { error, isLoading }] = useLogoutMutation();
  function signOut(): void {
    if (!isLoading) void logout();
  }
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
                    {reviewCount.error ? (
                      '?'
                    ) : reviewCount.data ? (
                      reviewCount.data.count > 99 ? (
                        '99+'
                      ) : (
                        reviewCount.data.count
                      )
                    ) : (
                      <Spinner />
                    )}
                  </span>
                )}
              </NavLink>
            </nav>
          )}
          {!playingQuiz &&
            (session.isLoading ? (
              <span className={styles.account} role="status" aria-label="Проверяем вход">
                <Spinner />
              </span>
            ) : session.error ? (
              <button type="button" className={styles.textButton} onClick={session.refetch}>
                Проверить вход
              </button>
            ) : data?.user ? (
              <Account user={data.user} busy={isLoading} onLogout={signOut} />
            ) : (
              <Link
                className={styles.textButton}
                to={
                  pathname === '/' || pathname === '/login' || pathname === '/auth/vk'
                    ? '/login'
                    : `/login?returnTo=${encodeURIComponent(pathname)}`
                }
              >
                Войти
              </Link>
            ))}
        </div>
        {!playingQuiz && <RequestProgress />}
      </header>
      <main className={styles.main}>
        {error && <Feedback error message={errorMessage(error)} retry={signOut} />}
        {!playingQuiz && reviewCount.error && (
          <Feedback
            error
            message="Не удалось обновить число ответов на проверке."
            retry={reviewCount.refetch}
          />
        )}
        <Suspense fallback={<Feedback loading message="Загружаем страницу…" />}>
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
            <Route
              path="quiz/:slug/results"
              element={
                <UserGate>
                  <Results />
                </UserGate>
              }
            />
            <Route
              path="results"
              element={
                <UserGate>
                  <Results />
                </UserGate>
              }
            />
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
