import type { MediaAsset } from './types';
import styles from './Rounds.module.scss';

export function Media({
  asset,
  context = 'question',
}: {
  asset: MediaAsset;
  context?: 'question' | 'answer';
}) {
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
