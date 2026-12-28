import { usePreviewMediaQuery } from './api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { Media } from './Media';

export function MediaPreview({ identifier }: { identifier: string }) {
  const preview = usePreviewMediaQuery(identifier);
  if (preview.error)
    return <Feedback error message={errorMessage(preview.error)} retry={preview.refetch} />;
  return preview.currentData ? (
    <Media asset={preview.currentData} context="answer" />
  ) : (
    <Feedback message="Загружаем медиа к ответу…" />
  );
}
