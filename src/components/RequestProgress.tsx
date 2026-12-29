import type { store } from '@/app/store';
import { useSelector } from 'react-redux';
import styles from '@/App.module.scss';

function hasPendingRequests(state: ReturnType<typeof store.getState>): boolean {
  return (
    Object.values(state.api.queries).some((query) => query?.status === 'pending') ||
    Object.values(state.api.mutations).some((mutation) => mutation?.status === 'pending')
  );
}

export function RequestProgress() {
  const busy = useSelector(hasPendingRequests);
  return busy ? (
    <div className={styles.requestProgress} role="progressbar" aria-label="Обновляем данные" />
  ) : null;
}
