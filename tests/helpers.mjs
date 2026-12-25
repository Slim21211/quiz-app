import assert from 'node:assert/strict';
import { signSession } from '../server/security.js';
export const quizId = '00000000-0000-4000-8000-000000000001';
export const userId = '00000000-0000-4000-8000-000000000002';
export const sessionId = '00000000-0000-4000-8000-000000000003';
export const questionId = '00000000-0000-4000-8000-000000000004';
export function environment() {
  process.env.SESSION_SECRET = 'test-only-session-secret-with-at-least-32-characters';
  process.env.WEB_APP_URL = 'https://quiz.example.test';
  process.env.SUPABASE_URL = 'https://database.example.test';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only-server-key';
  process.env.VK_APP_ID = '54995882';
}
export function jsonResponse(body, headers = {}) {
  return new Response(JSON.stringify(body), {
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}
export function session(admin = false) {
  return {
    id: sessionId,
    expires_at: new Date(Date.now() + 60000).toISOString(),
    user: { id: userId, vk_id: 12345, display_name: 'Test player', is_admin: admin },
  };
}
export function token() {
  return signSession({ provider: 'vk', session_id: sessionId, expires: Date.now() + 60000 });
}
export function request(action, method = 'GET', body = {}, authenticated = true) {
  return {
    method,
    query: { action, quizId },
    body,
    headers: {
      origin: process.env.WEB_APP_URL,
      ...(authenticated ? { 'x-quiz-player-session': token() } : {}),
    },
    socket: { remoteAddress: '127.0.0.1' },
  };
}
export function responseMock() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(value) {
      this.statusCode = value;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
    end() {
      return this;
    },
  };
}
export function mockDatabase(context, respond, admin = false) {
  context.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    assert.equal(url.hostname, 'database.example.test');
    if (url.pathname.endsWith('/app_sessions')) return jsonResponse(session(admin));
    if (url.pathname.endsWith('/consume_rate_limit')) return jsonResponse(true);
    return respond(url, options);
  });
}
