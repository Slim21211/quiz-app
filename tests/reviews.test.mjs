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
const roundId = '00000000-0000-4000-8000-000000000080';
for (const status of ['not_started', 'in_progress', 'pending']) {
  test(`round review returns no references or signed files while ${status}`, async (context) => {
    mockDatabase(context, (url, options) => {
      assert.ok(url.pathname.endsWith('/personal_round_review'));
      assert.deepEqual(JSON.parse(options.body), {
        p_user_id: userId,
        p_quiz_id: quizId,
        p_round_id: roundId,
      });
      return jsonResponse({ status });
    });
    const incoming = request('round-result');
    incoming.query.roundId = roundId;
    incoming.query.user_id = 'forged';
    const response = responseMock();
    await handler(incoming, response);
    assert.deepEqual(response.body, { status });
  });
}
test('ready round review signs only files returned by the owner-scoped database snapshot', async (context) => {
  mockDatabase(context, (url) => {
    if (url.pathname.endsWith('/personal_round_review'))
      return jsonResponse({
        status: 'ready',
        summary: { correct_count: 1, total_count: 1, score: 1 },
        overall: { correct_count: 2, total_count: 2, score: 2 },
        answers: [{ id: questionId, question: { order_number: 9, answer_media_id: questionId } }],
      });
    if (url.pathname.endsWith('/media_assets'))
      return jsonResponse({
        id: questionId,
        object_path: 'private/answer.png',
        content_type: 'image/png',
      });
    assert.ok(url.pathname.includes('/object/sign/quiz-media/private/answer.png'));
    return jsonResponse({ signedURL: '/object/sign/quiz-media/private/answer.png?token=short' });
  });
  const incoming = request('round-result');
  incoming.query.roundId = roundId;
  const response = responseMock();
  await handler(incoming, response);
  assert.equal(response.body.status, 'ready');
  assert.equal(response.body.answers[0].question.order_number, 1);
  assert.match(response.body.answers[0].question.answer_media.url, /token=short/);
});
test('appeal submission uses the verified identity and cannot edit the answer or its grade', async (context) => {
  mockDatabase(context, (url, options) => {
    assert.ok(url.pathname.endsWith('/submit_answer_appeal'));
    assert.deepEqual(JSON.parse(options.body), {
      p_user_id: userId,
      p_answer_id: questionId,
      p_reason: 'Possible typo',
    });
    return jsonResponse({
      id: roundId,
      status: 'pending',
      reason: 'Possible typo',
      decision_note: '',
      user_id: userId,
    });
  });
  const response = responseMock();
  await handler(
    request('answer-appeal', 'POST', {
      answer_id: questionId,
      reason: 'Possible typo',
      user_id: 'forged',
      is_correct: true,
    }),
    response,
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.status, 'pending');
  assert.equal(response.body.user_id, undefined);
});
for (const action of ['round-result', 'answer-appeal', 'appeals', 'resolve-appeal']) {
  test(`${action} rejects an anonymous caller before private data is queried`, async (context) => {
    mockDatabase(context, () => {
      throw new Error('Private data queried');
    });
    const response = responseMock();
    await handler(
      request(
        action,
        ['answer-appeal', 'resolve-appeal'].includes(action) ? 'POST' : 'GET',
        {},
        false,
      ),
      response,
    );
    assert.equal(response.statusCode, 401);
  });
}
for (const action of ['appeals', 'resolve-appeal']) {
  test(`${action} is restricted to administrators`, async (context) => {
    mockDatabase(context, () => {
      throw new Error('Admin data queried');
    });
    const response = responseMock();
    await handler(request(action, action === 'appeals' ? 'GET' : 'POST'), response);
    assert.equal(response.statusCode, 403);
  });
}
test('only the verified administrator identity is passed to the decision RPC', async (context) => {
  mockDatabase(
    context,
    (url, options) => {
      assert.ok(url.pathname.endsWith('/resolve_answer_appeal'));
      assert.deepEqual(JSON.parse(options.body), {
        p_admin_id: userId,
        p_appeal_id: roundId,
        p_accept: true,
        p_note: 'Typo accepted',
      });
      return jsonResponse({ status: 'accepted' });
    },
    true,
  );
  const response = responseMock();
  await handler(
    request('resolve-appeal', 'POST', {
      id: roundId,
      accept: true,
      note: 'Typo accepted',
      admin_id: 'forged',
    }),
    response,
  );
  assert.equal(response.statusCode, 200);
});
