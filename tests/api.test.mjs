import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/quiz.js';
import { environment, request, responseMock, mockDatabase, jsonResponse } from './helpers.mjs';
environment();

test('private actions reject anonymous requests and do not query private tables', async (context) => {
  mockDatabase(context, () => {
    throw new Error('Unexpected database call');
  });
  for (const [action, method] of [
    ['questions', 'GET'],
    ['question', 'POST'],
    ['quiz', 'POST'],
    ['review', 'GET'],
    ['review-count', 'GET'],
    ['rounds', 'GET'],
    ['media-upload', 'POST'],
    ['round-play', 'POST'],
  ]) {
    const response = responseMock();
    await handler(request(action, method, {}, false), response);
    assert.ok([401, 403].includes(response.statusCode), action);
    assert.equal(response.headers['Cache-Control'], 'no-store');
  }
});
test('unknown actions, legacy login, wrong methods and cross-origin changes fail', async () => {
  for (const action of ['unknown', 'login', 'play', 'abandon', 'toString', ['quiz']]) {
    const response = responseMock();
    await handler({ method: 'GET', query: { action }, headers: {} }, response);
    assert.equal(response.statusCode, 404);
  }
  const method = responseMock();
  await handler(request('quizzes', 'DELETE'), method);
  assert.equal(method.statusCode, 405);
  const origin = responseMock();
  const incoming = request('vk-login', 'POST');
  incoming.headers.origin = 'https://attacker.test';
  await handler(incoming, origin);
  assert.equal(origin.statusCode, 403);
});
test('API rejects malformed and excessive bodies before authentication', async () => {
  for (const [body, status] of [
    [[], 400],
    ['invalid', 400],
    [{ access_token: 'test'.repeat(40000) }, 413],
  ]) {
    const response = responseMock();
    await handler(request('vk-login', 'POST', body, false), response);
    assert.equal(response.statusCode, status);
  }
});
test('VK access token is verified remotely; client IDs and roles cannot grant administration', async (context) => {
  const calls = [];
  context.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    calls.push(url.pathname);
    if (url.pathname.endsWith('/consume_rate_limit')) return jsonResponse(true);
    if (url.hostname === 'id.vk.ru') {
      assert.equal(url.searchParams.get('client_id'), '54995882');
      assert.equal(new URLSearchParams(options.body).get('access_token'), 'test-access-token');
      return jsonResponse({
        user: {
          user_id: '12345',
          first_name: 'Verified',
          last_name: 'User',
          avatar: 'https://sun9.userapi.com/test.jpg',
        },
      });
    }
    if (url.pathname.endsWith('/app_users')) {
      const body = JSON.parse(options.body);
      assert.equal(body.vk_id, 12345);
      assert.equal(body.is_admin, undefined);
      return jsonResponse({
        id: 'verified-user',
        vk_id: 12345,
        display_name: body.display_name,
        is_admin: false,
      });
    }
    if (options.method === 'DELETE') return new Response(null, { status: 204 });
    if (url.pathname.endsWith('/app_sessions')) return jsonResponse({ id: 'new-session' });
    throw new Error('Unexpected request');
  });
  const response = responseMock();
  await handler(
    request(
      'vk-login',
      'POST',
      { access_token: 'test-access-token', vk_id: 999, is_admin: true },
      false,
    ),
    response,
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.admin, false);
  assert.equal(response.body.user.vk_id, 12345);
  assert.equal(response.body.user.avatar, 'https://sun9.userapi.com/test.jpg');
  assert.ok(response.headers['X-Quiz-Player-Session']);
  assert.ok(calls.includes('/oauth2/user_info'));
});
test('a rejected VK token never creates a local user', async (context) => {
  context.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (url.hostname === 'id.vk.ru') return jsonResponse({ error: 'invalid_token' });
    assert.ok(url.pathname.endsWith('/consume_rate_limit'));
    return jsonResponse(true);
  });
  const response = responseMock();
  await handler(request('vk-login', 'POST', { access_token: 'forged' }, false), response);
  assert.equal(response.statusCode, 401);
  assert.equal(response.headers['X-Quiz-Player-Session'], undefined);
});

test('rankings and progress require authentication before database access', async (context) => {
  const calls = context.mock.method(globalThis, 'fetch', async () => {
    throw new Error('Unexpected database access');
  });
  for (const action of ['results', 'my-progress', 'round-play', 'round-media', 'appeals']) {
    const response = responseMock();
    await handler(
      request(action, action.startsWith('round-') ? 'POST' : 'GET', {}, false),
      response,
    );
    assert.equal(response.statusCode, 401);
  }
  assert.equal(calls.mock.callCount(), 0);
});

test('session responses exclude internal session identifiers', async (context) => {
  mockDatabase(context, () => {
    throw new Error('Unexpected query');
  });
  const response = responseMock();
  await handler(request('session'), response);
  assert.deepEqual(Object.keys(response.body.user).sort(), [
    'display_name',
    'id',
    'is_admin',
    'vk_id',
  ]);
});

test('ranking reads the question count with visibility and returns only public score fields', async (context) => {
  const paths = [];
  mockDatabase(context, (url) => {
    paths.push(url.pathname);
    if (url.pathname.endsWith('/quizzes')) {
      assert.match(url.searchParams.get('select'), /questions\(count\)/);
      return jsonResponse({ is_active: true, questions: [{ count: 1 }] });
    }
    assert.ok(url.pathname.endsWith('/participants'));
    assert.doesNotMatch(url.searchParams.get('select'), /answer_text|vk_id|user_id/);
    return jsonResponse([
      {
        id: 'participant',
        participant_number: 'Player',
        answers: [{ is_correct: true, points_awarded: 2 }],
      },
    ]);
  });
  const response = responseMock();
  await handler(request('results'), response);
  assert.equal(response.body.ranked[0].score, 2);
  assert.equal(paths.length, 2);
});
