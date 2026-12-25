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
  const [login, loginState] = useLoginMutation();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = new URLSearchParams(location.search).get('returnTo') || '/';
  useEffect(() => {
    if (!container.current) return;
    try {
      return mountOneTap(
        container.current,
        returnTo,
        async (token, state) => {
          try {
            await login(token).unwrap();
            navigate(completeLogin(state), { replace: true });
          } catch (requestError) {
            setError(errorMessage(requestError));
          }
        },
        () => setError('Не удалось войти через ВК. Попробуйте ещё раз.'),
      );
    } catch {
      setError('Для входа разрешите хранение данных сайта в браузере.');
    }
  }, [login, navigate, returnTo, attempt]);
  return (
    <section className={`${styles.panel} ${styles.narrow}`}>
      <h1>Вход в Quizroom</h1>
      <p>Войдите через ВК, чтобы сохранять прохождение и видеть свой разбор.</p>
      <div ref={container} />
      {loginState.isLoading && <Feedback message="Подтверждаем вход…" />}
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
  const started = useRef(false);
  const [login] = useLoginMutation();
  const navigate = useNavigate();
  useEffect(() => {
    history.replaceState(history.state, '', '/auth/vk');
    if (!parameters || started.current) return;
    started.current = true;
    void exchangeLogin(parameters.code, parameters.deviceId, parameters.state)
      .then(async (token) => {
        await login(token).unwrap();
        navigate(completeLogin(parameters.state), { replace: true });
      })
      .catch(() => setError('Не удалось завершить вход. Попробуйте ещё раз.'));
  }, [parameters, login, navigate]);
  return (
    <section className={styles.panel}>
      {!parameters || error ? (
        <>
          <Feedback error message={error || 'Нет данных для завершения входа.'} />
          <Link to="/login">Войти заново</Link>
        </>
      ) : (
        <Feedback message="Завершаем вход через ВК…" />
      )}
    </section>
  );
}
