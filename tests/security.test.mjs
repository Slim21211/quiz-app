import test from 'node:test';
import assert from 'node:assert/strict';
import {
  signSession,
  readSession,
  requireSameOrigin,
  textField,
  uuidField,
} from '../server/security.js';
import { normalizeAnswer, answerHint } from '../src/lib/answerComparison.ts';
import { questionCountLabel } from '../src/lib/text.ts';
import { remainingSeconds, sampleClock } from '../src/hooks/useTimer.ts';

const secret = 'test-only-session-secret-with-at-least-32-characters';
process.env.SESSION_SECRET = secret;
process.env.WEB_APP_URL = 'https://quiz.example.test';

test('signed sessions expire and cannot be changed or signed with another key', () => {
  const value = signSession({ role: 'player', id: -1, expires: 2000 }, secret);
  assert.equal(readSession(value, secret, 1000)?.id, -1);
  assert.equal(readSession(value, secret, 2000), null);
  assert.equal(readSession(`${value}x`, secret, 1000), null);
  assert.equal(readSession(`${value}.`, secret, 1000), null);
  assert.equal(readSession(value, `${secret}other`, 1000), null);
  assert.equal(readSession('invalid', secret), null);
});
test('state changes require the exact configured Origin', () => {
  assert.doesNotThrow(() =>
    requireSameOrigin({ headers: { origin: 'https://quiz.example.test' } }),
  );
  for (const origin of [
    undefined,
    'null',
    'https://attacker.test',
    'https://quiz.example.test.attacker.test',
  ]) {
    assert.throws(() => requireSameOrigin({ headers: { origin } }), { status: 403 });
  }
});
test('validates input length and UUID syntax', () => {
  assert.equal(textField(' answer ', 'Answer', 20), 'answer');
  for (const value of ['', '   ', 1, '123456'])
    assert.throws(() => textField(value, 'Answer', 5), { status: 400 });
  assert.throws(() => uuidField('not-a-uuid'), { status: 400 });
  assert.equal(
    uuidField('00000000-0000-4000-8000-000000000001'),
    '00000000-0000-4000-8000-000000000001',
  );
});
test('comparison normalizes punctuation, spaces and е/ё without deciding synonyms', () => {
  assert.equal(normalizeAnswer('  Ёлочные, ШАРЫ! '), 'елочные шары');
  assert.match(answerHint('ёлочные ШАРЫ', 'Елочные шары'), /Совпадает/);
  assert.match(answerHint('шары ёлочные', 'Ёлочные шары'), /другом порядке/);
  assert.equal(answerHint('Новогодняя игрушка на елку', 'Елочные шары'), null);
  assert.equal(answerHint('', ''), null);
  assert.equal(answerHint('15', '1.5'), null);
  assert.equal(answerHint('-5', '5'), null);
  assert.equal(answerHint('3,14', '314'), null);
});
test('deadline calculation handles throttled clocks and never returns negative seconds', () => {
  assert.equal(remainingSeconds(60000, 0), 60);
  assert.equal(remainingSeconds(60000, 59001), 1);
  assert.equal(remainingSeconds(60000, 60000), 0);
  assert.equal(remainingSeconds(60000, 90000), 0);
});

test('question counts use Russian plural forms', () => {
  assert.equal(questionCountLabel(1), '1 вопрос');
  assert.equal(questionCountLabel(2), '2 вопроса');
  assert.equal(questionCountLabel(5), '5 вопросов');
  assert.equal(questionCountLabel(11), '11 вопросов');
  assert.equal(questionCountLabel(21), '21 вопрос');
});

test('the fastest clock sample accounts for a delayed start and ignores device clock skew', () => {
  const sample = sampleClock(null, 100, 140, new Date(50120).toISOString());
  const delayed = sampleClock(sample, 500, 2500, new Date(50500).toISOString());
  assert.equal(remainingSeconds(65500 - delayed.offset, 2500), 13);
  assert.equal(remainingSeconds(65500 - delayed.offset, 15600), 0);
});
