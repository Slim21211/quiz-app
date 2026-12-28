import type { MediaAsset } from './types';
import { useState } from 'react';
import { Media } from './Media';
import styles from './Rounds.module.scss';

function QuestionImage({ asset }: { asset: MediaAsset }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [retry, setRetry] = useState(0);
  return (
    <div className={styles.questionImage} data-status={status} aria-busy={status === 'loading'}>
      <img
        key={retry}
        ref={(image) => {
          if (image) image.fetchPriority = 'high';
        }}
        src={asset.url}
        alt="Изображение к вопросу"
        loading="eager"
        decoding="async"
        onLoad={() => setStatus('ready')}
        onError={() => setStatus('error')}
      />
      {status === 'loading' && (
        <div className={styles.mediaMessage} role="status">
          Загружаем изображение…
        </div>
      )}
      {status === 'error' && (
        <div className={styles.mediaMessage} role="alert">
          <span>Изображение не загрузилось</span>
          <button
            type="button"
            onClick={() => {
              setStatus('loading');
              setRetry((current) => current + 1);
            }}
          >
            Повторить загрузку
          </button>
        </div>
      )}
    </div>
  );
}

export function QuestionMedia({ asset }: { asset: MediaAsset }) {
  return asset.content_type.startsWith('image/') ? (
    <QuestionImage key={asset.url} asset={asset} />
  ) : (
    <div className={styles.questionPlayer}>
      <Media key={asset.url} asset={asset} />
    </div>
  );
}
