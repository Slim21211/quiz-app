import type { MediaAsset } from './types';
import type { QuestionField } from '../../../shared/questionValidation.js';
import { useRef, useState } from 'react';
import { useUploadMediaMutation, useConfirmMediaMutation, usePreviewMediaQuery } from './api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { MediaWithFeedback } from './Media';
import common from '@/App.module.scss';
import styles from './QuestionEditor.module.scss';

type MediaField = Extract<QuestionField, 'media_id' | 'answer_media_id'>;

export function QuestionMediaUpload({
  quizId,
  value,
  field,
  labelId,
  errorId,
  error,
  onChange,
  onBusyChange,
  onError,
}: {
  quizId: string;
  value: string;
  field: MediaField;
  labelId: string;
  errorId: string;
  error?: string;
  onChange: (identifier: string) => void;
  onBusyChange: (busy: boolean) => void;
  onError: (message?: string) => void;
}) {
  const [preview, setPreview] = useState<MediaAsset | null>(null);
  const [uploading, setUploading] = useState(false);
  const [failedFile, setFailedFile] = useState<File | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [initialize] = useUploadMediaMutation();
  const [confirm] = useConfirmMediaMutation();
  const existing = usePreviewMediaQuery(value, { skip: !value || preview?.id === value });
  const asset = preview?.id === value ? preview : existing.currentData;
  const context = field === 'answer_media_id' ? 'answer' : 'question';
  const label = context === 'answer' ? 'Медиа к правильному ответу' : 'Медиа к вопросу';

  async function upload(file: File): Promise<void> {
    setFailedFile(null);
    setUploading(true);
    onBusyChange(true);
    onError(undefined);
    try {
      const request = await initialize({
        quiz_id: quizId,
        content_type: file.type,
        size_bytes: file.size,
      }).unwrap();
      const response = await fetch(request.url, {
        method: 'PUT',
        signal: AbortSignal.timeout(180000),
        credentials: 'omit',
        headers: { 'Content-Type': file.type, 'x-upsert': 'false' },
        body: file,
      });
      if (!response.ok) throw new Error('upload');
      const uploaded = await confirm(request.id).unwrap();
      setPreview(uploaded);
      onChange(uploaded.id);
    } catch (requestError) {
      setFailedFile(file);
      onError(`Не удалось загрузить медиа. ${errorMessage(requestError)}`);
    } finally {
      setUploading(false);
      onBusyChange(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  }

  return (
    <div className={common.stack}>
      <label className={common.field}>
        <span id={labelId}>{label}</span>
        <input
          ref={inputRef}
          name={field}
          aria-labelledby={labelId}
          aria-invalid={Boolean(error)}
          aria-describedby={`${labelId}-hint${error ? ` ${errorId}` : ''}`}
          type="file"
          accept="image/jpeg,image/png,image/webp,audio/mpeg,audio/mp4,audio/ogg,video/mp4,video/webm"
          disabled={uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <small id={`${labelId}-hint`}>
          {context === 'answer'
            ? 'До 50 МБ. Изображение, аудио или видео появится только в личном разборе после завершения и проверки квиза. Текст правильного ответа тоже нужно заполнить.'
            : 'До 50 МБ. Для аудиовопроса загружайте аудио без видеоряда. Проверьте, что сама картинка и метаданные не раскрывают ответ.'}
        </small>
        {error && (
          <span id={errorId} className={styles.fieldError}>
            {error}
          </span>
        )}
      </label>
      {failedFile && error && (
        <button type="button" className={common.secondary} onClick={() => void upload(failedFile)}>
          Повторить загрузку
        </button>
      )}
      {uploading && <Feedback loading message="Загружаем медиа…" />}
      {value && !asset && existing.isFetching && (
        <Feedback loading message="Загружаем предпросмотр…" />
      )}
      {value && existing.error && !asset && (
        <Feedback error message={errorMessage(existing.error)} retry={existing.refetch} />
      )}
      {value && asset && <MediaWithFeedback asset={asset} context={context} />}
      {value && (
        <button
          type="button"
          className={common.textButton}
          disabled={uploading}
          onClick={() => {
            onChange('');
            setPreview(null);
            onError(undefined);
          }}
        >
          Убрать медиа {context === 'answer' ? 'из ответа' : 'из вопроса'}
        </button>
      )}
    </div>
  );
}
