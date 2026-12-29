import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useGetSessionQuery } from '@/app/api';
import { Feedback, errorMessage } from '@/components/Feedback';
import styles from '@/App.module.scss';

export function UserGate({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const session = useGetSessionQuery();
  const location = useLocation();
  if (session.isLoading) return <Feedback loading message="Проверяем вход…" />;
  if (session.error)
    return <Feedback error message={errorMessage(session.error)} retry={session.refetch} />;
  if (!session.data?.user)
    return (
      <section className={`${styles.panel} ${styles.narrow}`}>
        <h1>Войдите для продолжения</h1>
        {location.pathname.endsWith('/results') && (
          <p>Рейтинг участников и ваш личный разбор доступны после входа через ВК.</p>
        )}
        <Link
          className={styles.primary}
          to={`/login?returnTo=${encodeURIComponent(location.pathname)}`}
        >
          Войти через ВК
        </Link>
      </section>
    );
  if (admin && !session.data.admin)
    return (
      <Feedback
        message={`Этот раздел доступен организатору. Ваш VK ID: ${session.data.user.vk_id}.`}
      />
    );
  return <>{children}</>;
}
