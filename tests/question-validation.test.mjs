import test from 'node:test';
import assert from 'node:assert/strict';
import { questionFields } from '../server/rounds.js';
import {
  validateQuestion,
  QUESTION_LIMITS,
  parseQuestionLines,
  readQuestionFieldErrors,
} from '../shared/questionValidation.js';
import { actorAnswers } from './fixtures/actorAnswers.ts';
import handler from '../api/quiz.js';
import {
  environment,
  request,
  responseMock,
  mockDatabase,
  quizId,
  questionId,
} from './helpers.mjs';
environment();
function question(overrides = {}) {
  return {
    quiz_id: quizId,
    round_id: quizId,
    question_text: 'Угадайте двух актеров, напишите фамилии',
    answer_format: 'text',
    options: [],
    field_labels: [],
    correct_answer: 'Джейсон Мамоа и Дуейн Джонсон',
    accepted_answers: actorAnswers,
    auto_check: true,
    is_bonus: false,
    points: 1,
    media_id: questionId,
    explanation: '',
    ...overrides,
  };
}
test('all 36 actor formulations from the report are accepted with an image and automatic checking', () => {
  assert.equal(actorAnswers.length, 36);
  assert.deepEqual(validateQuestion(question()), {});
  assert.deepEqual(questionFields(question()).accepted_answers, actorAnswers);
});
test('the accepted formulation limit allows 100 and identifies the field and received count at 101', () => {
  const aliases = Array.from(
    { length: QUESTION_LIMITS.acceptedAnswers },
    (_item, index) => `Ответ ${index + 1}`,
  );
  assert.equal(
    questionFields(question({ accepted_answers: aliases })).accepted_answers.length,
    100,
  );
  assert.throws(
    () => questionFields(question({ accepted_answers: [...aliases, 'Ещё ответ'] })),
    (error) => {
      assert.equal(error.status, 400);
      assert.match(error.fieldErrors.accepted_answers, /максимум 100 строк, сейчас 101/);
      return true;
    },
  );
});
test('oversized formulation errors report the line and character limit', () => {
  const errors = validateQuestion(
    question({ accepted_answers: ['Первый', 'Второй', 'а'.repeat(1001)] }),
  );
  assert.match(errors.accepted_answers, /строка 3/);
  assert.match(errors.accepted_answers, /1000 символов/);
});
test('multiple invalid fields are reported together without silently discarding an explanation', () => {
  const errors = validateQuestion(
    question({
      question_text: ' ',
      correct_answer: '',
      points: 1.5,
      explanation: 'a'.repeat(4001),
      answer_format: 'parts',
      field_labels: ['Only'],
    }),
  );
  assert.deepEqual(Object.keys(errors).sort(), [
    'correct_answer',
    'explanation',
    'field_labels',
    'points',
    'question_text',
  ]);
});
test('API returns field-specific errors before attempting to save invalid question data', async (context) => {
  mockDatabase(
    context,
    () => {
      throw new Error('Invalid question reached a data write');
    },
    true,
  );
  const response = responseMock();
  await handler(
    request(
      'question',
      'POST',
      question({ accepted_answers: Array.from({ length: 101 }, () => 'Ответ') }),
    ),
    response,
  );
  assert.equal(response.statusCode, 400);
  assert.match(response.body.field_errors.accepted_answers, /101/);
  assert.match(response.body.message, /Допустимые формулировки/);
});
test('list parsing ignores blank lines and field error parsing ignores unknown keys', () => {
  assert.deepEqual(parseQuestionLines(' Первый \r\n\n Второй '), ['Первый', 'Второй']);
  assert.deepEqual(
    readQuestionFieldErrors({ accepted_answers: 'Too many', unknown: 'Ignore', points: 123 }),
    { accepted_answers: 'Too many' },
  );
});

test('answer media validates separately and legacy updates preserve omitted media', () => {
  assert.equal(Object.hasOwn(questionFields(question()), 'answer_media_id'), false);
  assert.equal(questionFields(question({ answer_media_id: null })).answer_media_id, null);
  assert.equal(
    questionFields(question({ answer_media_id: questionId })).answer_media_id,
    questionId,
  );
  assert.deepEqual(
    Object.keys(validateQuestion(question({ answer_media_id: 'https://example.test/answer.png' }))),
    ['answer_media_id'],
  );
});

test('invalid answer media from the database highlights its upload field', async (context) => {
  mockDatabase(
    context,
    () =>
      new Response(JSON.stringify({ code: 'P0001', message: 'Invalid answer media' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      }),
    true,
  );
  const response = responseMock();
  await handler(
    request('question', 'PATCH', question({ id: questionId, answer_media_id: questionId })),
    response,
  );
  assert.equal(response.statusCode, 400);
  assert.match(response.body.field_errors.answer_media_id, /другому квизу/);
});
