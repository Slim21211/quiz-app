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

test('owner review signs unique files together and maps them by path', async (context) => {
  const calls = [];
  mockDatabase(context, (url, options) => {
    calls.push(url.pathname);
    if (url.pathname.endsWith('/personal_round_review'))
      return jsonResponse({
        status: 'ready',
        answers: [
          { question: { media_id: 'photo', answer_media_id: 'audio' } },
          { question: { media_id: 'audio' } },
        ],
      });
    if (url.pathname.endsWith('/media_assets')) {
      assert.equal(url.searchParams.get('ready'), 'eq.true');
      return jsonResponse([
        { id: 'photo', object_path: 'private/photo.png', content_type: 'image/png' },
        { id: 'audio', object_path: 'private/audio.mp3', content_type: 'audio/mpeg' },
      ]);
    }
    assert.ok(url.pathname.endsWith('/object/sign/quiz-media'));
    const { paths } = JSON.parse(options.body);
    assert.deepEqual(paths, ['private/photo.png', 'private/audio.mp3']);
    return jsonResponse(
      paths.reverse().map((path) => ({
        path,
        signedURL: `/object/sign/quiz-media/${path}?token=limited`,
        error: null,
      })),
    );
  });
  const incoming = request('round-result');
  incoming.query.roundId = roundId;
  const response = responseMock();
  await handler(incoming, response);
  const [first, second] = response.body.answers;
  assert.match(first.question.media.url, /photo\.png/);
  assert.match(first.question.answer_media.url, /audio\.mp3/);
  assert.deepEqual(second.question.media, first.question.answer_media);
  assert.equal(calls.length, 3);
  const repeated = responseMock();
  await handler(incoming, repeated);
  assert.deepEqual(repeated.body, response.body);
  assert.equal(calls.filter((path) => path.endsWith('/personal_round_review')).length, 2);
  assert.equal(calls.filter((path) => path.endsWith('/media_assets')).length, 2);
  assert.equal(calls.filter((path) => path.endsWith('/object/sign/quiz-media')).length, 1);
});
