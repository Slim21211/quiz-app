import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/quiz.js';
import {
  environment,
  request,
  responseMock,
  mockDatabase,
  jsonResponse,
  userId,
  quizId,
  questionId,
} from './helpers.mjs';
environment();

const roundId = '00000000-0000-4000-8000-000000000010';
const assetId = '00000000-0000-4000-8000-000000000011';
const body = { quiz_id: quizId, visit_id: questionId, round_id: roundId, user_id: 'forged' };

test('media preparation uses the authenticated owner and only the eligible round, without starting it', async (context) => {
  mockDatabase(context, (url, options) => {
    if (url.pathname.endsWith('/round_turn')) {
      const command = JSON.parse(options.body);
      assert.equal(command.p_action, 'state');
      assert.equal(command.p_user_id, userId);
      assert.equal(command.p_quiz_id, quizId);
      return jsonResponse({ completed: false, round: { id: roundId } });
    }
    if (url.pathname.endsWith('/questions')) {
      assert.equal(url.searchParams.get('round_id'), `eq.${roundId}`);
      assert.equal(url.searchParams.get('select'), 'media_id');
      return jsonResponse([{ media_id: assetId }, { media_id: assetId }]);
    }
    if (url.pathname.endsWith('/media_assets')) {
      assert.equal(url.searchParams.get('ready'), 'eq.true');
      assert.ok(!url.searchParams.get('id').includes('answer'));
      return jsonResponse([
        {
          id: assetId,
          object_path: 'private/question.mp3',
          content_type: 'audio/mpeg',
          size_bytes: 100,
        },
      ]);
    }
    assert.ok(url.pathname.endsWith('/object/sign/quiz-media'));
    assert.deepEqual(JSON.parse(options.body).paths, ['private/question.mp3']);
    return jsonResponse([
      {
        path: 'private/question.mp3',
        signedURL: '/object/sign/quiz-media/private/question.mp3?token=short',
        error: null,
      },
    ]);
  });
  const response = responseMock();
  await handler(request('round-media', 'POST', body), response);
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.round_id, roundId);
  assert.equal(response.body.media.length, 1);
  assert.equal(response.body.media[0].content_type, 'audio/mpeg');
  assert.equal(response.body.media[0].size_bytes, 100);
  assert.equal(response.body.media[0].object_path, undefined);
  assert.equal(response.body.questions, undefined);
});

for (const state of [
  { completed: false, round: { id: roundId }, review_round: { id: quizId } },
  { completed: true },
  { completed: false, round: { id: quizId } },
]) {
  test(`preparation refuses a completed or different round (${JSON.stringify(state)})`, async (context) => {
    mockDatabase(context, (url) => {
      assert.ok(url.pathname.endsWith('/round_turn'));
      return jsonResponse(state);
    });
    const response = responseMock();
    await handler(request('round-media', 'POST', body), response);
    assert.equal(response.statusCode, 409);
  });
}

test('preparation requires an authenticated application session', async (context) => {
  mockDatabase(context, () => {
    throw new Error('Private data was queried');
  });
  const response = responseMock();
  await handler(request('round-media', 'POST', body, false), response);
  assert.equal(response.statusCode, 401);
});

test('prepared start returns question media IDs without spending the answer timer on signing', async (context) => {
  mockDatabase(context, (url, options) => {
    assert.ok(
      url.pathname.endsWith('/round_turn'),
      'Prepared start requested media or storage again',
    );
    const command = JSON.parse(options.body);
    assert.equal(command.p_action, 'start');
    assert.equal(command.p_user_id, userId);
    return jsonResponse({
      completed: false,
      round: { id: roundId },
      questions: [{ id: questionId, media_id: assetId }],
    });
  });
  const response = responseMock();
  await handler(
    request('round-play', 'POST', { ...body, operation: 'start', media_prepared: true }),
    response,
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.questions[0].media_id, assetId);
  assert.equal(response.body.questions[0].media, undefined);
});
