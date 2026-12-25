import type { FormEvent } from 'react';
import type { Question } from '@/types';
import type { QuizRound, QuestionInput, MediaAsset } from './types';
import { useState } from 'react';
import {
  useSaveRoundQuestionMutation,
  useUploadMediaMutation,
  useConfirmMediaMutation,
  usePreviewMediaQuery,
} from './api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { Media } from './Media';
import common from '@/App.module.scss';

export function QuestionEditor({
  round,
  question,
  onSaved,
  onCancel,
}: {
  round: QuizRound;
  question?: Question;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(question?.question_text || '');
  const [correct, setCorrect] = useState(question?.correct_answer || '');
  const [format, setFormat] = useState<Question['answer_format']>(
    question?.answer_format || 'text',
  );
  const [options, setOptions] = useState(question?.options.join('\n') || '');
  const [labels, setLabels] = useState(question?.field_labels.join('\n') || '');
  const [aliases, setAliases] = useState(question?.accepted_answers.join('\n') || '');
  const [automatic, setAutomatic] = useState(question?.auto_check || false);
  const [bonus, setBonus] = useState(question?.is_bonus || false);
  const [points, setPoints] = useState(question?.points || 1);
  const [explanation, setExplanation] = useState(question?.explanation || '');
  const [mediaId, setMediaId] = useState(question?.media_id || '');
  const [preview, setPreview] = useState<MediaAsset | null>(null);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [save, saving] = useSaveRoundQuestionMutation();
  const [initialize] = useUploadMediaMutation();
  const [confirm] = useConfirmMediaMutation();
  const existingMedia = usePreviewMediaQuery(mediaId, { skip: !mediaId || !!preview });
  async function upload(file: File): Promise<void> {
    setUploading(true);
    setError('');
    try {
      const request = await initialize({
        quiz_id: round.quiz_id,
        content_type: file.type,
        size_bytes: file.size,
      }).unwrap();
      const response = await fetch(request.url, {
        method: 'PUT',
        headers: { 'Content-Type': file.type, 'x-upsert': 'false' },
        body: file,
      });
      if (!response.ok) throw new Error('upload');
      const asset = await confirm(request.id).unwrap();
      setMediaId(asset.id);
      setPreview(asset);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setUploading(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError('');
    const lines = (value: string) =>
      value
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
    const fields: QuestionInput & { id?: string } = {
      id: question?.id,
      quiz_id: round.quiz_id,
      round_id: round.id,
      question_text: text,
      correct_answer: correct,
      answer_format: format,
      options: format === 'letter' ? lines(options) : [],
      field_labels: format === 'parts' ? lines(labels) : [],
      accepted_answers: lines(aliases),
      auto_check: automatic,
      points,
      is_bonus: bonus,
      media_id: mediaId || null,
      explanation,
    };
    try {
      await save(fields).unwrap();
      onSaved();
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }
  const asset = preview || existingMedia.data;
  return (
    <form className={common.stack} onSubmit={submit}>
      <h3>{question ? 'Изменить вопрос' : 'Новый вопрос'}</h3>
      <label className={common.field}>
        Вопрос
        <textarea
          required
          maxLength={4000}
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <label className={common.field}>
        Формат ответа
        <select
          value={format}
          onChange={(event) => {
            const value = event.target.value;
            if (value === 'text' || value === 'letter' || value === 'parts' || value === 'matching')
              setFormat(value);
          }}
        >
          <option value="text">Свободный ответ</option>
          <option value="letter">Буква варианта</option>
          <option value="parts">Несколько полей</option>
          <option value="matching">Соответствия одной строкой</option>
        </select>
      </label>
      {format === 'letter' && (
        <label className={common.field}>
          Варианты по порядку, каждый с новой строки
          <textarea required value={options} onChange={(event) => setOptions(event.target.value)} />
          <small>Участник впишет букву в бланк. Правильный ответ укажите буквой: А, Б, В, Г.</small>
        </label>
      )}
      {format === 'parts' && (
        <label className={common.field}>
          Названия полей, каждое с новой строки
          <textarea required value={labels} onChange={(event) => setLabels(event.target.value)} />
          <small>Правильный ответ для точного сравнения: части через « | » в том же порядке.</small>
        </label>
      )}
      {format === 'matching' && (
        <p>
          Укажите правило в вопросе, например: А–2, Б–1. Для неоднозначных записей используйте
          ручную проверку.
        </p>
      )}
      <label className={common.field}>
        Медиа к вопросу
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,audio/mpeg,audio/mp4,audio/ogg,video/mp4,video/webm"
          disabled={uploading}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
        />
        <small>
          До 50 МБ. Для аудиовопроса загружайте аудио без видеоряда. Проверьте, что сама картинка и
          метаданные не раскрывают ответ.
        </small>
      </label>
      {uploading && <Feedback message="Загружаем медиа…" />}
      {asset && mediaId && (
        <>
          <Media asset={asset} />
          <button
            type="button"
            className={common.textButton}
            onClick={() => {
              setMediaId('');
              setPreview(null);
            }}
          >
            Убрать медиа из вопроса
          </button>
        </>
      )}
      <label className={common.field}>
        Правильный ответ
        <input
          required
          maxLength={1000}
          value={correct}
          onChange={(event) => setCorrect(event.target.value)}
        />
      </label>
      <label className={common.field}>
        Допустимые формулировки, каждая с новой строки
        <textarea value={aliases} onChange={(event) => setAliases(event.target.value)} />
      </label>
      <label className={common.checkbox}>
        <input
          type="checkbox"
          checked={automatic}
          onChange={(event) => setAutomatic(event.target.checked)}
        />{' '}
        Проверять точное совпадение автоматически
      </label>
      <small>
        Без учёта регистра, «е/ё» и повторных пробелов. Синонимы добавляются выше; для смысловой
        проверки оставьте ручную.
      </small>
      <label className={common.field}>
        Пояснение к ответу
        <textarea
          maxLength={4000}
          value={explanation}
          onChange={(event) => setExplanation(event.target.value)}
        />
        <small>Появится только в личном разборе после завершения и проверки квиза.</small>
      </label>
      <div className={common.actions}>
        <label className={common.field}>
          Баллы
          <input
            type="number"
            min={1}
            max={10}
            value={points}
            onChange={(event) => setPoints(Number(event.target.value))}
          />
        </label>
        <label className={common.checkbox}>
          <input
            type="checkbox"
            checked={bonus}
            onChange={(event) => setBonus(event.target.checked)}
          />{' '}
          Бонусный вопрос
        </label>
      </div>
      {error && <Feedback error message={error} />}
      <div className={common.actions}>
        <button className={common.primary} disabled={uploading || saving.isLoading}>
          Сохранить вопрос
        </button>
        <button type="button" className={common.secondary} onClick={onCancel}>
          Отмена
        </button>
      </div>
    </form>
  );
}
