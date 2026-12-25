import test from 'node:test';
import assert from 'node:assert/strict';
import { serveQuizRequest } from '../server/edge.js';
import { createApiSessions } from '../src/lib/apiSession.ts';
import { environment, mockDatabase, session, jsonResponse, token } from './helpers.mjs';
environment();
const endpoint = 'https://edge.example.test/functions/v1/quiz';

test('Edge sessions use exposed headers and exact CORS origins', async (context) => {
  mockDatabase(context, () => {
    throw new Error('Unexpected query');
  });
  const response = await serveQuizRequest(
    new Request(`${endpoint}?action=session`, {
      headers: { Origin: process.env.WEB_APP_URL, 'X-Quiz-Player-Session': token() },
    }),
  );
  assert.equal(response.status, 200);
  assert.equal((await response.json()).user.vk_id, 12345);
  assert.match(response.headers.get('Access-Control-Expose-Headers'), /X-Quiz-Player-Session/);
});
test('Edge preflight rejects unapproved headers and origins', async () => {
  for (const [origin, header, status] of [
    [process.env.WEB_APP_URL, 'content-type,x-quiz-player-session', 204],
    ['https://attacker.test', 'content-type', 403],
    [process.env.WEB_APP_URL, 'authorization', 403],
  ]) {
    const response = await serveQuizRequest(
      new Request(endpoint, {
        method: 'OPTIONS',
        headers: {
          Origin: origin,
          'Access-Control-Request-Method': 'POST',
          'Access-Control-Request-Headers': header,
        },
      }),
    );
    assert.equal(response.status, status);
  }
});
test('revoked and expired database sessions cannot authenticate', async (context) => {
  for (const snapshot of [
    null,
    { ...session(), expires_at: new Date(Date.now() - 10000).toISOString() },
  ]) {
    context.mock.method(globalThis, 'fetch', async () => jsonResponse(snapshot));
    const response = await serveQuizRequest(
      new Request(`${endpoint}?action=session`, { headers: { 'X-Quiz-Player-Session': token() } }),
    );
    assert.equal((await response.json()).user, null);
    context.mock.restoreAll();
  }
});
test('blocked browser storage retains the current in-memory session', () => {
  const storage = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
    removeItem() {
      throw new Error('blocked');
    },
  };
  const sessions = createApiSessions(endpoint, storage);
  sessions.capture(new Headers({ 'X-Quiz-Player-Session': 'test-session' }));
  const headers = new Headers();
  sessions.prepare(headers);
  assert.equal(headers.get('X-Quiz-Player-Session'), 'test-session');
  sessions.capture(new Headers({ 'X-Quiz-Player-Session': '' }));
  const cleared = new Headers();
  sessions.prepare(cleared);
  assert.equal(cleared.has('X-Quiz-Player-Session'), false);
});
test('Edge rejects malformed and oversized JSON streams', async () => {
  for (const [body, status] of [
    ['{', 400],
    ['x'.repeat(131073), 413],
  ]) {
    const response = await serveQuizRequest(
      new Request(`${endpoint}?action=vk-login`, {
        method: 'POST',
        headers: { Origin: process.env.WEB_APP_URL },
        body,
      }),
    );
    assert.equal(response.status, status);
  }
});
