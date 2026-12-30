import styles from '@/App.module.scss';

export function isTemporaryFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('status' in error)) return false;
  const status =
    error.status === 'PARSING_ERROR' && 'originalStatus' in error
      ? error.originalStatus
      : error.status;
  return (
    status === 'FETCH_ERROR' ||
    status === 'TIMEOUT_ERROR' ||
    (typeof status === 'number' && (status >= 500 || status === 408 || status === 429))
  );
}

export function errorMessage(error: unknown): string {
  const status = error && typeof error === 'object' && 'status' in error ? error.status : null;
  if (status === 'TIMEOUT_ERROR' || status === 408)
    return 'Ответ не пришёл вовремя. Проверьте соединение и повторите попытку.';
  if (status === 401) return 'Не удалось подтвердить вход. Войдите через ВК ещё раз.';
  if (status === 403) return 'Это действие недоступно для вашего аккаунта.';
  if (status === 429) return 'Слишком много попыток. Подождите минуту и попробуйте снова.';
  if (typeof status === 'number' && status >= 500)
    return 'Сервис временно недоступен. Попробуйте ещё раз чуть позже.';
  if (
    error &&
    typeof error === 'object' &&
    'data' in error &&
    (status === 400 || status === 404 || status === 409 || status === 413)
  ) {
    const data = error.data;
    if (
      data &&
      typeof data === 'object' &&
      'message' in data &&
      typeof data.message === 'string' &&
      'kind' in data &&
      data.kind === 'quiz'
    )
      return data.message;
    return 'Не удалось выполнить действие. Проверьте данные и попробуйте снова.';
  }
  return 'Не удалось связаться с сервисом. Проверьте подключение и повторите попытку.';
}

export function Spinner() {
  return <span aria-hidden="true" className={styles.spinner} />;
}

export function Feedback({
  message,
  error = false,
  loading = false,
  retry,
}: {
  message: string;
  error?: boolean;
  loading?: boolean;
  retry?: () => void;
}) {
  return (
    <div
      className={error ? styles.error : styles.notice}
      role={error ? 'alert' : 'status'}
      aria-busy={loading}
    >
      <p>
        {loading && <Spinner />}
        {message}
      </p>
      {retry && (
        <button type="button" className={styles.secondary} disabled={loading} onClick={retry}>
          Повторить
        </button>
      )}
    </div>
  );
}
