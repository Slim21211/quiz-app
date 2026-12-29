import type { MediaAsset } from './types';
import { useState } from 'react';
import { Feedback } from '@/components/Feedback';
import styles from './Rounds.module.scss';

interface MediaProps {
  asset: MediaAsset;
  context?: 'question' | 'answer';
}

export function Media({ asset, context = 'question' }: MediaProps) {
  const label = context === 'answer' ? 'Медиа к правильному ответу' : 'Медиа к вопросу';
  if (asset.content_type.startsWith('image/'))
    return <img className={styles.media} src={asset.url} alt={label} />;
  if (asset.content_type.startsWith('audio/'))
    return (
      <audio
        className={styles.media}
        controls
        aria-label={label}
        preload="metadata"
        src={asset.url}
      />
    );
  return (
    <video
      className={styles.media}
      controls
      aria-label={label}
      playsInline
      preload="metadata"
      src={asset.url}
    />
  );
}

// A polling refresh can issue a new signed URL for the same file. Keep playback uninterrupted.
export function MediaWithFeedback(props: MediaProps) {
  return <RemoteMedia key={props.asset.id} {...props} />;
}

function RemoteMedia({ asset, context }: MediaProps) {
  const [source, setSource] = useState(asset);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  function retry(): void {
    setSource(asset);
    setStatus('loading');
    setAttempt((previous) => previous + 1);
  }
  return (
    <div
      key={attempt}
      onLoad={() => setStatus('ready')}
      onLoadedMetadata={() => setStatus('ready')}
      onError={() => setStatus('error')}
    >
      {status === 'loading' && <Feedback loading message="Загружаем медиа…" />}
      <Media asset={source} context={context} />
      {status === 'error' && <Feedback error message="Не удалось открыть файл." retry={retry} />}
    </div>
  );
}
