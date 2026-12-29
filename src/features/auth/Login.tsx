import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLoginMutation } from '@/app/api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { callbackParameters, completeLogin, exchangeLogin, mountOneTap } from './vk';
import styles from '@/App.module.scss';

export function Login() {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [login] = useLoginMutation();
  const [progress, setProgress] = useState('Загружаем форму входа…');
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = new URLSearchParams(location.search).get('returnTo') || '/';
  useEffect(() => {
    if (!container.current) return;
    try {
      let mounted = true;
      const unmount = mountOneTap(
        container.current,
        returnTo,
        async (token, state) => {
          try {
            await login(token).unwrap();
            const path = completeLogin(state);
            if (mounted) navigate(path, { replace: true });
          } catch (requestError) {
            setError(errorMessage(requestError));
          }
        },
        () => setError('Не удалось войти через ВК. Попробуйте ещё раз.'),
        setProgress,
      );
      return () => {
        mounted = false;
        unmount();
      };
    } catch {
      setError('Для входа разрешите хранение данных сайта в браузере.');
    }
  }, [login, navigate, returnTo, attempt]);
  return (
    <section className={`${styles.panel} ${styles.narrow}`}>
      <h1>Вход в Quizroom</h1>
      <p>Войдите через ВК, чтобы сохранять прохождение и видеть свой разбор.</p>
      <div hidden={!!error} ref={container} />
      {progress && !error && <Feedback loading message={progress} />}
      {error && (
        <Feedback
          error
          message={error}
          retry={() => {
            setError('');
            setProgress('Загружаем форму входа…');
            setAttempt(attempt + 1);
          }}
        />
      )}
      <Link to="/">Вернуться к квизам</Link>
    </section>
  );
}

export function VkCallback() {
  const [parameters] = useState(() => {
    try {
      return callbackParameters();
    } catch {
      return null;
    }
  });
  const [error, setError] = useState('');
  const active = useRef(false);
  const started = useRef(false);
  const [login] = useLoginMutation();
  const navigate = useNavigate();
  useEffect(() => {
    active.current = true;
    const deactivate = () => {
      active.current = false;
    };
    history.replaceState(history.state, '', '/auth/vk');
    if (!parameters || started.current) return deactivate;
    started.current = true;
    void exchangeLogin(parameters.code, parameters.deviceId, parameters.state)
      .then(async (token) => {
        if (!active.current) return;
        await login(token).unwrap();
        const path = completeLogin(parameters.state);
        if (active.current) navigate(path, { replace: true });
      })
      .catch(() => setError('Не удалось завершить вход. Попробуйте ещё раз.'));
    return deactivate;
  }, [parameters, login, navigate]);
  return (
    <section className={styles.panel}>
      {!parameters || error ? (
        <>
          <Feedback error message={error || 'Нет данных для завершения входа.'} />
          <Link
            to={
              parameters ? `/login?returnTo=${encodeURIComponent(parameters.returnTo)}` : '/login'
            }
          >
            Войти заново
          </Link>
        </>
      ) : (
        <Feedback loading message="Завершаем вход через ВК…" />
      )}
    </section>
  );
}
