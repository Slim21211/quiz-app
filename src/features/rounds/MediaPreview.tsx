import { usePreviewMediaQuery } from './api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { MediaWithFeedback } from './Media';

export function MediaPreview({ identifier }: { identifier: string }) {
  const preview = usePreviewMediaQuery(identifier);
  if (preview.error)
    return <Feedback error message={errorMessage(preview.error)} retry={preview.refetch} />;
  return preview.currentData ? (
    <MediaWithFeedback asset={preview.currentData} context="answer" />
  ) : (
    <Feedback loading message="Загружаем медиа к ответу…" />
  );
}
