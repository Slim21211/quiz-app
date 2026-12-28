import type { FormEvent } from 'react';
import type { QuestionField, QuestionFieldErrors } from '../../../shared/questionValidation.js';
import type { Question } from '@/types';
import type { QuizRound, QuestionInput, MediaAsset } from './types';
import { useState, useRef, useId } from 'react';
import {
  QUESTION_LIMITS,
  isQuestionField,
  parseQuestionLines,
  readQuestionFieldErrors,
  validateQuestion,
} from '../../../shared/questionValidation.js';
import {
  useSaveRoundQuestionMutation,
  useUploadMediaMutation,
  useConfirmMediaMutation,
  usePreviewMediaQuery,
} from './api';
import { Feedback, errorMessage } from '@/components/Feedback';
import { Media } from './Media';
import common from '@/App.module.scss';
import styles from './QuestionEditor.module.scss';

function responseFieldErrors(error: unknown): QuestionFieldErrors {
  if (!error || typeof error !== 'object' || !('data' in error)) return {};
  const data = error.data;
  return data && typeof data === 'object' && 'field_errors' in data
    ? readQuestionFieldErrors(data.field_errors)
    : {};
}

function FieldError({ id, message }: { id: string; message: string | undefined }) {
  return message ? (
    <span id={id} className={styles.fieldError}>
      {message}
    </span>
  ) : null;
}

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
  const [submitted, setSubmitted] = useState(false);
  const [serverErrors, setServerErrors] = useState<QuestionFieldErrors>({});
  const formRef = useRef<HTMLFormElement>(null);
  const formId = useId();
  const [uploading, setUploading] = useState(false);
  const [save, saving] = useSaveRoundQuestionMutation();
  const [initialize] = useUploadMediaMutation();
  const [confirm] = useConfirmMediaMutation();
  const existingMedia = usePreviewMediaQuery(mediaId, { skip: !mediaId || !!preview });
  const fields: QuestionInput & { id?: string } = {
    id: question?.id,
    quiz_id: round.quiz_id,
    round_id: round.id,
    question_text: text,
    correct_answer: correct,
    answer_format: format,
    options: format === 'letter' ? parseQuestionLines(options) : [],
    field_labels: format === 'parts' ? parseQuestionLines(labels) : [],
    accepted_answers: parseQuestionLines(aliases),
    auto_check: automatic,
    points,
    is_bonus: bonus,
    media_id: mediaId || null,
    explanation,
  };
  const validation = validateQuestion(fields);
  const fieldErrors: QuestionFieldErrors = { ...(submitted ? validation : {}), ...serverErrors };
  const hasFieldErrors = Object.keys(fieldErrors).length > 0;
  function errorId(field: QuestionField): string {
    return `${formId}-${field}-error`;
  }
  function controlProps(field: QuestionField): {
    name: QuestionField;
    'aria-invalid': boolean;
    'aria-labelledby': string;
    'aria-describedby': string | undefined;
  } {
    const descriptions = [
      field === 'accepted_answers' ? `${formId}-aliases-hint` : '',
      fieldErrors[field] ? errorId(field) : '',
    ].filter(Boolean);
    return {
      name: field,
      'aria-labelledby': `${formId}-${field}-label`,
      'aria-invalid': Boolean(fieldErrors[field]),
      'aria-describedby': descriptions.join(' ') || undefined,
    };
  }
  function focusFirstError(): void {
    requestAnimationFrame(() => {
      const control = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      control?.focus({ preventScroll: true });
      control?.scrollIntoView({ block: 'center' });
    });
  }
  function clearServerError(field: QuestionField): void {
    setServerErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }
  function formChanged(event: FormEvent<HTMLFormElement>): void {
    setError('');
    const control = event.target;
    if (
      (control instanceof HTMLInputElement ||
        control instanceof HTMLTextAreaElement ||
        control instanceof HTMLSelectElement) &&
      isQuestionField(control.name)
    )
      clearServerError(control.name);
  }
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
      setServerErrors((current) => ({
        ...current,
        media_id: `Не удалось загрузить медиа. ${errorMessage(requestError)}`,
      }));
      focusFirstError();
    } finally {
      setUploading(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError('');
    setSubmitted(true);
    setServerErrors({});
    if (Object.keys(validation).length) {
      focusFirstError();
      return;
    }
    try {
      await save(fields).unwrap();
      onSaved();
    } catch (requestError) {
      const errors = responseFieldErrors(requestError);
      if (Object.keys(errors).length) {
        setServerErrors(errors);
        focusFirstError();
      } else setError(errorMessage(requestError));
    }
  }
  const asset = preview || existingMedia.data;
  return (
    <form
      ref={formRef}
      noValidate
      className={`${common.stack} ${styles.form}`}
      onSubmit={submit}
      onChange={formChanged}
    >
      <h3>{question ? 'Изменить вопрос' : 'Новый вопрос'}</h3>
      {hasFieldErrors && (
        <Feedback error message="Не удалось сохранить вопрос. Исправьте отмеченные поля." />
      )}
      {error && <Feedback error message={error} />}
      <label className={common.field}>
        <span id={`${formId}-question_text-label`}>Вопрос</span>
        <textarea
          {...controlProps('question_text')}
          required
          maxLength={QUESTION_LIMITS.questionText}
          rows={4}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <FieldError id={errorId('question_text')} message={fieldErrors.question_text} />
      </label>
      <label className={common.field}>
        <span id={`${formId}-answer_format-label`}>Формат ответа</span>
        <select
          {...controlProps('answer_format')}
          value={format}
          onChange={(event) => {
            const value = event.target.value;
            setServerErrors({});
            if (value === 'text' || value === 'letter' || value === 'parts' || value === 'matching')
              setFormat(value);
          }}
        >
          <option value="text">Свободный ответ</option>
          <option value="letter">Буква варианта</option>
          <option value="parts">Несколько полей</option>
          <option value="matching">Соответствия одной строкой</option>
        </select>
        <FieldError id={errorId('answer_format')} message={fieldErrors.answer_format} />
      </label>
      {format === 'letter' && (
        <label className={common.field}>
          <span id={`${formId}-options-label`}>Варианты по порядку, каждый с новой строки</span>
          <textarea
            {...controlProps('options')}
            required
            value={options}
            onChange={(event) => setOptions(event.target.value)}
          />
          <small>
            От 2 до {QUESTION_LIMITS.options} вариантов, каждый до {QUESTION_LIMITS.optionText}{' '}
            символов. Правильный ответ укажите буквой: А, Б, В, Г.
          </small>
          <FieldError id={errorId('options')} message={fieldErrors.options} />
        </label>
      )}
      {format === 'parts' && (
        <label className={common.field}>
          <span id={`${formId}-field_labels-label`}>Названия полей, каждое с новой строки</span>
          <textarea
            {...controlProps('field_labels')}
            required
            value={labels}
            onChange={(event) => setLabels(event.target.value)}
          />
          <small>
            От 2 до {QUESTION_LIMITS.fields} полей, каждое название до {QUESTION_LIMITS.fieldLabel}{' '}
            символов. Части правильного ответа разделяйте « | ».
          </small>
          <FieldError id={errorId('field_labels')} message={fieldErrors.field_labels} />
        </label>
      )}
      {format === 'matching' && (
        <p>
          Укажите правило в вопросе, например: А–2, Б–1. Для неоднозначных записей используйте
          ручную проверку.
        </p>
      )}
      <label className={common.field}>
        <span id={`${formId}-media_id-label`}>Медиа к вопросу</span>
        <input
          {...controlProps('media_id')}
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
        <FieldError id={errorId('media_id')} message={fieldErrors.media_id} />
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
              clearServerError('media_id');
            }}
          >
            Убрать медиа из вопроса
          </button>
        </>
      )}
      <label className={common.field}>
        <span id={`${formId}-correct_answer-label`}>Правильный ответ</span>
        <input
          {...controlProps('correct_answer')}
          required
          maxLength={QUESTION_LIMITS.correctAnswer}
          value={correct}
          onChange={(event) => setCorrect(event.target.value)}
        />
        <FieldError id={errorId('correct_answer')} message={fieldErrors.correct_answer} />
      </label>
      <label className={common.field}>
        <span id={`${formId}-accepted_answers-label`}>
          Допустимые формулировки, каждая с новой строки
        </span>
        <textarea
          {...controlProps('accepted_answers')}
          rows={6}
          value={aliases}
          onChange={(event) => setAliases(event.target.value)}
        />
        <small id={`${formId}-aliases-hint`}>
          Формулировок: {fields.accepted_answers.length} из {QUESTION_LIMITS.acceptedAnswers}.
          Каждая — до {QUESTION_LIMITS.acceptedAnswerText} символов.
        </small>
        <FieldError id={errorId('accepted_answers')} message={fieldErrors.accepted_answers} />
      </label>
      <label className={common.checkbox}>
        <input
          {...controlProps('auto_check')}
          type="checkbox"
          checked={automatic}
          onChange={(event) => setAutomatic(event.target.checked)}
        />{' '}
        <span id={`${formId}-auto_check-label`}>Проверять точное совпадение автоматически</span>
        <FieldError id={errorId('auto_check')} message={fieldErrors.auto_check} />
      </label>
      <small>
        Без учёта регистра, «е/ё» и повторных пробелов. Синонимы добавляются выше; для смысловой
        проверки оставьте ручную.
      </small>
      <label className={common.field}>
        <span id={`${formId}-explanation-label`}>Пояснение к ответу</span>
        <textarea
          {...controlProps('explanation')}
          maxLength={QUESTION_LIMITS.explanation}
          value={explanation}
          onChange={(event) => setExplanation(event.target.value)}
        />
        <small>Появится только в личном разборе после завершения и проверки квиза.</small>
        <FieldError id={errorId('explanation')} message={fieldErrors.explanation} />
      </label>
      <div className={common.actions}>
        <label className={common.field}>
          <span id={`${formId}-points-label`}>Баллы</span>
          <input
            {...controlProps('points')}
            type="number"
            min={1}
            max={QUESTION_LIMITS.points}
            value={points}
            onChange={(event) => setPoints(Number(event.target.value))}
          />
          <FieldError id={errorId('points')} message={fieldErrors.points} />
        </label>
        <label className={common.checkbox}>
          <input
            {...controlProps('is_bonus')}
            type="checkbox"
            checked={bonus}
            onChange={(event) => setBonus(event.target.checked)}
          />{' '}
          <span id={`${formId}-is_bonus-label`}>Бонусный вопрос</span>
          <FieldError id={errorId('is_bonus')} message={fieldErrors.is_bonus} />
        </label>
      </div>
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
