import type { UserSession } from '@/types';
import { useState } from 'react';
import { Spinner } from '@/components/Feedback';
import styles from '@/App.module.scss';

interface AccountProps {
  user: NonNullable<UserSession['user']>;
  busy: boolean;
  onLogout: () => void;
}

export function Account({ user, busy, onLogout }: AccountProps) {
  const [failedPhoto, setFailedPhoto] = useState('');
  const name = user.display_name.trim() || 'Участник';
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('');
  return (
    <div className={styles.account}>
      {user.avatar && user.avatar !== failedPhoto ? (
        <img
          className={styles.avatar}
          width={32}
          height={32}
          src={user.avatar}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedPhoto(user.avatar || '')}
        />
      ) : (
        <span className={styles.avatar} aria-hidden="true">
          {initials}
        </span>
      )}
      <span className={styles.identity} title={name}>
        <strong>{name}</strong>
        <small>{user.is_admin ? 'Организатор' : 'Вход через ВК'}</small>
      </span>
      <button
        type="button"
        className={styles.textButton}
        disabled={busy}
        onClick={onLogout}
        aria-label="Выйти"
      >
        {busy ? (
          <Spinner />
        ) : (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5M9 12h12m-5-5 5 5-5 5" />
          </svg>
        )}
        <span>Выйти</span>
      </button>
    </div>
  );
}
