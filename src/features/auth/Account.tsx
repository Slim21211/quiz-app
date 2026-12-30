import type { UserSession } from '@/types';
import { useEffect, useRef, useState, useId } from 'react';
import { Link } from 'react-router-dom';
import { Spinner } from '@/components/Feedback';
import styles from './Account.module.scss';

interface AccountProps {
  user: NonNullable<UserSession['user']>;
  busy: boolean;
  onLogout: () => void;
}

export function Account({ user, busy, onLogout }: AccountProps) {
  const [failedPhoto, setFailedPhoto] = useState('');
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  function close(): void {
    setOpen(false);
  }
  useEffect(() => {
    if (!open) return;
    function outside(event: Event): void {
      if (event.target instanceof Node && !container.current?.contains(event.target)) close();
    }
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [open]);
  const name = user.display_name.trim() || 'Участник';
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('');
  return (
    <div
      className={styles.account}
      ref={container}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          close();
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        ref={trigger}
        className={styles.trigger}
        aria-label={`Профиль, ${name}`}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen(!open)}
      >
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
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path d="m4 6 4 4 4-4" stroke="currentColor" fill="none" strokeWidth="1.5" />
        </svg>
      </button>
      {open && (
        <div className={styles.dropdown} id={menuId}>
          <Link to="/my" onClick={close}>
            Мои прохождения
          </Link>
          {user.is_admin && (
            <Link to="/admin/quizzes" onClick={close}>
              Управление
            </Link>
          )}
          <button type="button" disabled={busy} onClick={onLogout}>
            {busy && <Spinner />} Выйти
          </button>
        </div>
      )}
    </div>
  );
}
