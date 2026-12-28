export const QUESTION_LIMITS = Object.freeze({
  questionText: 4000,
  correctAnswer: 1000,
  options: 12,
  optionText: 500,
  fields: 8,
  fieldLabel: 120,
  acceptedAnswers: 100,
  acceptedAnswerText: 1000,
  explanation: 4000,
  points: 10,
});

const questionFields = new Set([
  'question_text',
  'answer_format',
  'options',
  'field_labels',
  'accepted_answers',
  'correct_answer',
  'auto_check',
  'is_bonus',
  'points',
  'explanation',
  'media_id',
  'answer_media_id',
]);

export function isQuestionField(value) {
  return questionFields.has(value);
}

export function readQuestionFieldErrors(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      ([field, message]) =>
        isQuestionField(field) &&
        typeof message === 'string' &&
        message.length > 0 &&
        message.length <= 1000,
    ),
  );
}

export function parseQuestionLines(value) {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

export function validateQuestion(input) {
  const errors = {};
  function text(field, label, maximum, required = true) {
    const value = input[field];
    if (typeof value !== 'string' || (required && !value.trim()))
      errors[field] =
        `Поле «${label}» ${required ? 'нужно заполнить.' : 'должно содержать текст.'}`;
    else if (value.trim().length > maximum)
      errors[field] = `«${label}»: максимум ${maximum} символов, сейчас ${value.trim().length}.`;
  }
  function list(field, label, maximum, itemLength, minimum = 0) {
    const values = input[field];
    if (!Array.isArray(values)) {
      errors[field] = `«${label}»: укажите каждый вариант с новой строки.`;
      return;
    }
    if (values.length > maximum) {
      errors[field] =
        `«${label}»: максимум ${maximum} строк, сейчас ${values.length}. Удалите лишние строки.`;
      return;
    }
    if (values.length < minimum) {
      errors[field] = `«${label}»: нужно не меньше ${minimum} строк, сейчас ${values.length}.`;
      return;
    }
    const invalid = values.findIndex(
      (value) => typeof value !== 'string' || !value.trim() || value.trim().length > itemLength,
    );
    if (invalid >= 0)
      errors[field] =
        `«${label}», строка ${invalid + 1}: нужен непустой текст длиной до ${itemLength} символов.`;
  }
  text('question_text', 'Вопрос', QUESTION_LIMITS.questionText);
  text('correct_answer', 'Правильный ответ', QUESTION_LIMITS.correctAnswer);
  text('explanation', 'Пояснение к ответу', QUESTION_LIMITS.explanation, false);
  if (!['text', 'letter', 'parts', 'matching'].includes(input.answer_format))
    errors.answer_format = 'Выберите формат ответа из списка.';
  list(
    'options',
    'Варианты ответа',
    QUESTION_LIMITS.options,
    QUESTION_LIMITS.optionText,
    input.answer_format === 'letter' ? 2 : 0,
  );
  list(
    'field_labels',
    'Названия полей',
    QUESTION_LIMITS.fields,
    QUESTION_LIMITS.fieldLabel,
    input.answer_format === 'parts' ? 2 : 0,
  );
  list(
    'accepted_answers',
    'Допустимые формулировки',
    QUESTION_LIMITS.acceptedAnswers,
    QUESTION_LIMITS.acceptedAnswerText,
  );
  if (!Number.isInteger(input.points) || input.points < 1 || input.points > QUESTION_LIMITS.points)
    errors.points = `Укажите целое число баллов от 1 до ${QUESTION_LIMITS.points}.`;
  if (typeof input.auto_check !== 'boolean')
    errors.auto_check = 'Укажите, нужна ли автоматическая проверка.';
  if (typeof input.is_bonus !== 'boolean')
    errors.is_bonus = 'Укажите, является ли вопрос бонусным.';
  for (const field of ['media_id', 'answer_media_id']) {
    const identifier = input[field];
    if (
      identifier !== null &&
      identifier !== undefined &&
      (typeof identifier !== 'string' ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(identifier))
    )
      errors[field] = 'Не удалось определить загруженный файл. Загрузите медиа заново.';
  }
  return errors;
}
