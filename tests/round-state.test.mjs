import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/quiz.js';
import {
  environment,
  request,
  responseMock,
  mockDatabase,
  jsonResponse,
  quizId,
  questionId,
} from './helpers.mjs';
environment();
const absentRound = {
  id: null,
  quiz_id: null,
  name: null,
  instructions: null,
  order_number: null,
  duration_seconds: null,
  stake_mode: null,
};
const round = { id: questionId, quiz_id: quizId, name: 'Round', order_number: 1 };

test('enter returns a real null when PostgreSQL serializes the absent review as an all-null composite', async (context) => {
  mockDatabase(context, (url) => {
    assert.ok(url.pathname.endsWith('/round_turn'));
    return jsonResponse({
      completed: false,
      round,
      review_round: absentRound,
      attempt: null,
      questions: [],
    });
  });
  const response = responseMock();
  await handler(
    request('round-play', 'POST', { quiz_id: quizId, visit_id: questionId, operation: 'enter' }),
    response,
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.review_round, null);
  assert.equal(response.body.round.id, questionId);
});
test('an absent composite review does not block preparing media for a new round', async (context) => {
  mockDatabase(context, (url) => {
    if (url.pathname.endsWith('/round_turn'))
      return jsonResponse({ completed: false, round, review_round: absentRound });
    assert.ok(url.pathname.endsWith('/questions'));
    return jsonResponse([]);
  });
  const response = responseMock();
  await handler(
    request('round-media', 'POST', { quiz_id: quizId, visit_id: questionId, round_id: questionId }),
    response,
  );
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, { round_id: questionId, media: [] });
});
test('finished state normalizes an all-null next round while preserving a genuine review', async (context) => {
  mockDatabase(context, () =>
    jsonResponse({
      completed: true,
      round: absentRound,
      review_round: round,
      attempt: null,
      questions: [],
    }),
  );
  const response = responseMock();
  await handler(
    request('round-play', 'POST', { quiz_id: quizId, visit_id: questionId, operation: 'state' }),
    response,
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.round, null);
  assert.equal(response.body.review_round.id, questionId);
});

test('compact saves omit the sheet but never suppress a round transition', async (context) => {
  let finished = false;
  const saved = { id: questionId, deadline: 'deadline', revision: 3 };
  mockDatabase(context, () =>
    jsonResponse({
      server_time: 'clock',
      round: finished ? null : round,
      completed: finished,
      attempt: finished ? null : { ...saved, draft: { private: 'answer' } },
      questions: finished ? [] : [{ id: questionId }],
    }),
  );
  const submit = async () => {
    const response = responseMock();
    await handler(
      request('round-play', 'POST', {
        quiz_id: quizId,
        visit_id: questionId,
        operation: 'save',
        round_id: questionId,
        compact_save: true,
      }),
      response,
    );
    return response.body;
  };
  assert.deepEqual(await submit(), { server_time: 'clock', saved });
  finished = true;
  assert.equal((await submit()).completed, true);
});
