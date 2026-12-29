import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/quiz.js';
import { questionFields } from '../server/rounds.js';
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

test('catalog paginates and only exposes active quizzes to participants', async (context) => {
  const offsets = [];
  mockDatabase(context, (url) => {
    assert.equal(url.searchParams.get('is_active'), 'eq.true');
    const offset = Number(url.searchParams.get('offset'));
    offsets.push(offset);
    return jsonResponse(
      Array.from({ length: offset === 0 ? 500 : 1 }, (_item, index) => ({
        id: String(offset + index),
        questions: [{ count: 3 }],
      })),
    );
  });
  const response = responseMock();
  await handler(request('quizzes'), response);
  assert.equal(response.body.length, 501);
  assert.deepEqual(offsets, [0, 500]);
  assert.equal(response.body[0].question_count, 3);
});
test('only the authenticated VK user is passed to the round engine', async (context) => {
  mockDatabase(context, (url, options) => {
    assert.ok(url.pathname.endsWith('/round_turn'));
    const body = JSON.parse(options.body);
    assert.equal(body.p_user_id, userId);
    assert.equal(body.p_quiz_id, quizId);
    return jsonResponse({ questions: [], completed: false });
  });
  const response = responseMock();
  await handler(
    request('round-play', 'POST', {
      quiz_id: quizId,
      visit_id: questionId,
      operation: 'enter',
      user_id: 'forged',
      revision: 0,
    }),
    response,
  );
  assert.equal(response.statusCode, 200);
});
test('question validation enforces format, media identifier and bounded configuration', () => {
  const fields = {
    round_id: quizId,
    question_text: 'Question',
    correct_answer: 'А',
    answer_format: 'letter',
    options: ['First', 'Second'],
    field_labels: [],
    accepted_answers: [],
    auto_check: true,
    is_bonus: false,
    points: 1,
  };
  assert.equal(questionFields(fields).correct_answer, 'А');
  for (const override of [
    { options: ['Only'] },
    { answer_format: 'unknown' },
    { field_labels: [false] },
    { points: 999 },
    { media_id: 'https://attacker.test/image.svg' },
  ])
    assert.throws(() => questionFields({ ...fields, ...override }), { status: 400 });
});
test('ordinary participants cannot mutate content or request arbitrary media', async (context) => {
  mockDatabase(context, () => {
    throw new Error('Private table accessed');
  });
  for (const action of [
    'round',
    'media-upload',
    'media-preview',
    'question',
    'review',
    'quiz-test-reset',
  ]) {
    const response = responseMock();
    await handler(
      request(action, action === 'media-preview' ? 'GET' : action === 'review' ? 'PATCH' : 'POST'),
      response,
    );
    assert.equal(response.statusCode, 403, action);
  }
});
test('review count uses exact HEAD count without downloading answers', async (context) => {
  mockDatabase(
    context,
    (url, options) => {
      assert.equal(options.method, 'HEAD');
      if (url.pathname.endsWith('/answer_appeals'))
        return new Response(null, { headers: { 'Content-Range': '0-0/2' } });
      assert.equal(url.searchParams.get('is_correct'), 'is.null');
      return new Response(null, { headers: { 'Content-Range': '0-0/1234' } });
    },
    true,
  );
  const response = responseMock();
  await handler(request('review-count'), response);
  assert.equal(response.body.count, 1236);
});

test('media uploads use private random paths and reject mismatched metadata', async (context) => {
  let confirmed = false;
  mockDatabase(
    context,
    (url, options) => {
      if (url.pathname.endsWith('/participants')) return jsonResponse([]);
      if (url.pathname.endsWith('/media_assets') && options.method === 'POST') {
        const body = JSON.parse(options.body);
        assert.ok(body.object_path.startsWith(`${quizId}/`));
        assert.ok(!body.object_path.includes('secret-answer'));
        assert.equal(body.content_type, 'audio/mpeg');
        return jsonResponse({ id: questionId });
      }
      if (url.pathname.includes('/object/upload/sign/quiz-media/'))
        return jsonResponse({ url: `/object/upload/sign/quiz-media/test.mp3?token=test-token` });
      if (url.pathname.endsWith('/media_assets') && options.method === 'GET')
        return jsonResponse({
          id: questionId,
          object_path: `${quizId}/test.mp3`,
          size_bytes: 100,
          content_type: 'audio/mpeg',
        });
      if (url.pathname.includes('/object/info/quiz-media/'))
        return jsonResponse({ size: 99, content_type: 'audio/mpeg' });
      if (options.method === 'PATCH') confirmed = true;
      throw new Error('Unexpected request');
    },
    true,
  );
  const upload = responseMock();
  await handler(
    request('media-upload', 'POST', {
      quiz_id: quizId,
      size_bytes: 100,
      content_type: 'audio/mpeg',
      filename: 'secret-answer.mp3',
    }),
    upload,
  );
  assert.equal(upload.statusCode, 200);
  assert.equal(upload.body.id, questionId);
  assert.match(upload.body.url, /token=test-token/);
  const confirm = responseMock();
  await handler(request('media-confirm', 'POST', { id: questionId }), confirm);
  assert.equal(confirm.statusCode, 400);
  assert.equal(confirmed, false);
});
test('round API rejects malformed single-line drafts before the round RPC', async (context) => {
  mockDatabase(context, () => {
    throw new Error('Round RPC reached');
  });
  for (const answer of [
    { text: 'line\nline', stake: 0 },
    { text: 'line\u2028line', stake: 0 },
    { text: 'valid', stake: 999 },
    { text: [], stake: 0 },
  ]) {
    const response = responseMock();
    await handler(
      request('round-play', 'POST', {
        quiz_id: quizId,
        visit_id: questionId,
        operation: 'save',
        round_id: questionId,
        answers: { [questionId]: answer },
        revision: 1,
      }),
      response,
    );
    assert.equal(response.statusCode, 400);
  }
});

test('administrator catalog exposes content locks without exposing participant IDs', async (context) => {
  mockDatabase(
    context,
    (url) => {
      if (url.pathname.endsWith('/quizzes'))
        return jsonResponse([
          { id: quizId, questions: [{ count: 7 }], participants: [{ count: 1 }] },
        ]);
      assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
      assert.equal(url.searchParams.get('select'), 'quiz_id');
      return jsonResponse([{ quiz_id: quizId }]);
    },
    true,
  );
  const response = responseMock();
  await handler(request('quizzes'), response);
  assert.equal(response.body[0].participant_count, 1);
  assert.equal(response.body[0].can_reset_test_attempt, true);
  assert.equal('participants' in response.body[0], false);
});
test('quiz names can be changed without modifying publication or content', async (context) => {
  mockDatabase(
    context,
    (url, options) => {
      assert.ok(url.pathname.endsWith('/quizzes'));
      assert.equal(options.method, 'PATCH');
      assert.deepEqual(JSON.parse(options.body), { name: 'Updated quiz' });
      assert.equal(url.searchParams.get('id'), `eq.${quizId}`);
      return jsonResponse({ id: quizId });
    },
    true,
  );
  const response = responseMock();
  await handler(
    request('quiz', 'PATCH', {
      id: quizId,
      name: 'Updated quiz',
      slug: 'forged-change',
      is_admin: true,
    }),
    response,
  );
  assert.equal(response.statusCode, 200);
});
for (const scenario of ['published', 'other-player', 'legacy-player']) {
  test(`test reset refuses ${scenario} attempts without deleting data`, async (context) => {
    mockDatabase(
      context,
      (url, options) => {
        assert.notEqual(options.method, 'DELETE');
        if (url.pathname.endsWith('/quizzes'))
          return jsonResponse({ id: quizId, is_active: scenario === 'published' });
        assert.ok(url.pathname.endsWith('/participants'));
        return jsonResponse([
          { id: questionId, user_id: scenario === 'legacy-player' ? null : 'someone-else' },
        ]);
      },
      true,
    );
    const response = responseMock();
    await handler(
      request('quiz-test-reset', 'POST', { quiz_id: quizId, user_id: 'someone-else' }),
      response,
    );
    assert.equal(response.statusCode, 409);
  });
}
test('test reset deletes only the authenticated administrator attempt from a hidden quiz', async (context) => {
  mockDatabase(
    context,
    (url, options) => {
      if (url.pathname.endsWith('/quizzes')) return jsonResponse({ id: quizId, is_active: false });
      assert.equal(url.searchParams.get('quiz_id'), `eq.${quizId}`);
      if (options.method === 'DELETE') {
        assert.equal(url.searchParams.get('user_id'), `eq.${userId}`);
        return jsonResponse([{ id: questionId }]);
      }
      return jsonResponse([{ id: questionId, user_id: userId }]);
    },
    true,
  );
  const response = responseMock();
  await handler(
    request('quiz-test-reset', 'POST', { quiz_id: quizId, user_id: 'forged-user-id' }),
    response,
  );
  assert.deepEqual(response.body, { reset_count: 1 });
});

test('missing rows never produce a successful edit, grade or delete', async (context) => {
  mockDatabase(
    context,
    (url) => {
      assert.equal(url.searchParams.get('select'), 'id');
      return jsonResponse([]);
    },
    true,
  );
  for (const [action, method, body] of [
    ['question', 'DELETE', { id: questionId }],
    ['review', 'PATCH', { id: questionId, is_correct: true }],
    ['round', 'DELETE', { id: questionId }],
  ]) {
    const response = responseMock();
    await handler(request(action, method, body), response);
    assert.equal(response.statusCode, 409);
    assert.equal(response.body.kind, 'quiz');
  }
});
