import type { MediaAsset } from './types';
import styles from './Rounds.module.scss';

export function Media({ asset }: { asset: MediaAsset }) {
  if (asset.content_type.startsWith('image/'))
    return <img className={styles.media} src={asset.url} alt="Изображение к вопросу" />;
  if (asset.content_type.startsWith('audio/'))
    return <audio className={styles.media} controls preload="metadata" src={asset.url} />;
  return <video className={styles.media} controls playsInline preload="metadata" src={asset.url} />;
}
