import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useLoginMutation } from '@/app/api';
import { Feedback, errorMessage } from '@/components/Feedback';
import {
  callbackParameters,
  completeLogin,
  exchangeLogin,
  mountOneTap,
  reportLoginFailure,
} from './vk';
import styles from '@/App.module.scss';

export function Login() {
  const container = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [login] = useLoginMutation();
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
            reportLoginFailure('session');
            if (mounted) setError(errorMessage(requestError));
          }
        },
        () => setError('Не удалось войти через ВК. Попробуйте ещё раз.'),
      );
      return () => {
        mounted = false;
        unmount();
      };
    } catch {
      reportLoginFailure('storage');
      setError('Для входа разрешите хранение данных сайта в браузере.');
    }
  }, [login, navigate, returnTo, attempt]);
  return (
    <section className={styles.login}>
      <h1>Вход в Quizroom</h1>
      <p>Войдите, чтобы играть и смотреть результаты.</p>
      <div className={styles.loginWidget} hidden={!!error} ref={container} />
      {error && (
        <Feedback
          error
          message={error}
          retry={() => {
            setError('');
            setAttempt(attempt + 1);
          }}
        />
      )}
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
    if (started.current) return deactivate;
    if (!parameters) {
      started.current = true;
      reportLoginFailure('callback');
      return deactivate;
    }
    started.current = true;
    void exchangeLogin(parameters.code, parameters.deviceId, parameters.state)
      .then(async (token) => {
        if (!active.current) return;
        try {
          await login(token).unwrap();
        } catch (requestError) {
          reportLoginFailure('session');
          throw requestError;
        }
        const path = completeLogin(parameters.state);
        if (active.current) navigate(path, { replace: true });
      })
      .catch(() => setError('Не удалось завершить вход. Попробуйте ещё раз.'));
    return deactivate;
  }, [parameters, login, navigate]);
  return (
    <section className={styles.login}>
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
