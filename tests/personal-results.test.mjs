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
} from './helpers.mjs';
environment();
const answers = [
  {
    id: 'own-answer',
    answer_text: 'Own response',
    is_correct: true,
    points_awarded: 2,
    question: {
      id: 'question',
      order_number: 1,
      correct_answer: 'Reference',
      question_text: 'Question',
      explanation: 'Explanation',
    },
  },
];

test('personal review ignores forged participant and VK identifiers', async (context) => {
  mockDatabase(context, (url) => {
    assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
    assert.equal(url.searchParams.get('participant_id'), null);
    return jsonResponse({ answers, quiz: { questions: [{ count: 1 }] } });
  });
  const incoming = request('my-review');
  incoming.query.participantId = 'someone-else';
  incoming.query.user_id = 'forged';
  const response = responseMock();
  await handler(incoming, response);
  assert.equal(response.body.status, 'ready');
  assert.equal(response.body.answers[0].answer_text, 'Own response');
  assert.equal(response.body.answers[0].points_awarded, 2);
});
for (const [status, snapshot] of [
  ['not_started', null],
  ['in_progress', { answers: [], quiz: { questions: [{ count: 1 }] } }],
  [
    'pending',
    { answers: [{ ...answers[0], is_correct: null }], quiz: { questions: [{ count: 1 }] } },
  ],
]) {
  test(`personal review hides references while ${status}`, async (context) => {
    mockDatabase(context, () => jsonResponse(snapshot));
    const response = responseMock();
    await handler(request('my-review'), response);
    assert.deepEqual(response.body, { status });
    assert.ok(!JSON.stringify(response.body).includes('Reference'));
  });
}
test('personal review requires a valid application session', async (context) => {
  mockDatabase(context, () => {
    throw new Error('Private table accessed');
  });
  for (const headers of [
    {},
    { 'x-quiz-player-session': 'forged' },
    { 'x-quiz-admin-session': 'obsolete-admin-token' },
  ]) {
    const incoming = request('my-review', 'GET', {}, false);
    Object.assign(incoming.headers, headers);
    const response = responseMock();
    await handler(incoming, response);
    assert.equal(response.statusCode, 401);
  }
});

test('question media are signed only inside the eligible owner review', async (context) => {
  mockDatabase(context, (url) => {
    if (url.pathname.endsWith('/participants'))
      return jsonResponse({
        answers: [{ ...answers[0], question: { ...answers[0].question, media_id: 'asset' } }],
        quiz: { questions: [{ count: 1 }] },
      });
    if (url.pathname.endsWith('/media_assets'))
      return jsonResponse({
        id: 'asset',
        object_path: 'private/random.mp4',
        content_type: 'video/mp4',
      });
    assert.ok(url.pathname.includes('/object/sign/quiz-media/private/random.mp4'));
    return jsonResponse({ signedURL: '/object/sign/quiz-media/private/random.mp4?token=limited' });
  });
  const response = responseMock();
  await handler(request('my-review'), response);
  assert.equal(response.body.status, 'ready');
  assert.match(response.body.answers[0].question.media.url, /token=limited/);
  assert.equal(response.body.answers[0].question.media.content_type, 'video/mp4');
});

for (const mediaType of ['image/png', 'audio/mpeg', 'video/mp4']) {
  test(`answer ${mediaType} is signed only in a completed and checked owner review`, async (context) => {
    mockDatabase(context, (url) => {
      if (url.pathname.endsWith('/participants')) {
        assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
        assert.match(url.searchParams.get('select'), /answer_media_id/);
        return jsonResponse({
          answers: [
            {
              ...answers[0],
              question: { ...answers[0].question, answer_media_id: 'answer-asset' },
            },
          ],
          quiz: { questions: [{ count: 1 }] },
        });
      }
      if (url.pathname.endsWith('/media_assets'))
        return jsonResponse({
          id: 'answer-asset',
          object_path: 'private/reference',
          content_type: mediaType,
        });
      assert.ok(url.pathname.includes('/object/sign/quiz-media/private/reference'));
      return jsonResponse({ signedURL: '/object/sign/quiz-media/private/reference?token=owner' });
    });
    const response = responseMock();
    await handler(request('my-review'), response);
    assert.equal(response.body.status, 'ready');
    assert.equal(response.body.answers[0].question.answer_media.content_type, mediaType);
    assert.match(response.body.answers[0].question.answer_media.url, /token=owner/);
  });
}
for (const status of ['in_progress', 'pending']) {
  test(`answer media is neither signed nor returned while ${status}`, async (context) => {
    mockDatabase(context, (url) => {
      assert.ok(
        url.pathname.endsWith('/participants'),
        'Private media accessed before review eligibility',
      );
      return jsonResponse({
        answers: [
          {
            ...answers[0],
            is_correct: status === 'pending' ? null : true,
            question: { ...answers[0].question, answer_media_id: 'secret-answer-asset' },
          },
        ],
        quiz: { questions: [{ count: status === 'in_progress' ? 2 : 1 }] },
      });
    });
    const response = responseMock();
    await handler(request('my-review'), response);
    assert.deepEqual(response.body, { status });
  });
}

test('review signatures expire in cache and a pending review cannot reuse one', async (context) => {
  let reviewed = true;
  let signatures = 0;
  let now = Date.now();
  context.mock.method(Date, 'now', () => now);
  mockDatabase(context, (url) => {
    if (url.pathname.endsWith('/participants'))
      return jsonResponse({
        answers: [
          {
            ...answers[0],
            is_correct: reviewed ? true : null,
            question: { ...answers[0].question, media_id: 'cached' },
          },
        ],
        quiz: { questions: [{ count: 1 }] },
      });
    if (url.pathname.endsWith('/media_assets'))
      return jsonResponse({
        id: 'cached',
        object_path: 'private/cache.png',
        content_type: 'image/png',
      });
    signatures++;
    return jsonResponse({
      signedURL: '/object/sign/quiz-media/private/cache.png?token=' + signatures,
    });
  });
  async function review() {
    const response = responseMock();
    await handler(request('my-review'), response);
    return response.body;
  }
  assert.equal((await review()).status, 'ready');
  reviewed = false;
  assert.deepEqual(await review(), { status: 'pending' });
  reviewed = true;
  await review();
  assert.equal(signatures, 1);
  now += 91 * 60000;
  assert.equal((await review()).status, 'ready');
  assert.equal(signatures, 2);
});
