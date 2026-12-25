import type { Page } from '@playwright/test';
import type { Question } from '../src/types';
import type { RoundCommand, QuizRound, AnswerDraft } from '../src/features/rounds/types';
import { test, expect } from '@playwright/test';

const quizId = '00000000-0000-4000-8000-000000000001';
const roundId = '00000000-0000-4000-8000-000000000002';
const firstId = '00000000-0000-4000-8000-000000000003';
const secondId = '00000000-0000-4000-8000-000000000004';
const round: QuizRound = {
  id: roundId,
  quiz_id: quizId,
  name: 'Разминка',
  instructions: 'Впишите буквы вариантов в бланк.',
  order_number: 1,
  duration_seconds: 300,
  stake_mode: 'bonus',
};
const questions: Question[] = [
  {
    id: firstId,
    quiz_id: quizId,
    round_id: roundId,
    question_text: 'Первый вопрос',
    correct_answer: 'А',
    order_number: 1,
    answer_format: 'letter',
    options: ['Первый вариант', 'Второй вариант'],
    field_labels: [],
    accepted_answers: [],
    auto_check: true,
    points: 1,
    is_bonus: false,
    media_id: null,
    explanation: 'Пояснение',
  },
  {
    id: secondId,
    quiz_id: quizId,
    round_id: roundId,
    question_text: 'Кто исполнил песню?',
    correct_answer: 'Исполнитель | Песня',
    order_number: 2,
    answer_format: 'parts',
    options: [],
    field_labels: ['Исполнитель', 'Песня'],
    accepted_answers: [],
    auto_check: false,
    points: 2,
    is_bonus: true,
    media_id: null,
    explanation: '',
  },
];
interface MockOptions {
  admin?: boolean;
  anonymous?: boolean;
  reviewed?: boolean;
  completed?: boolean;
  endpoint?: string;
  delaySave?: boolean;
}
async function mockApp(page: Page, options: MockOptions = {}) {
  const commands: RoundCommand[] = [];
  let loggedOut = options.anonymous || false;
  let started = false;
  let finished = false;
  let draft: AnswerDraft = {};
  await page.route(options.endpoint ? `${options.endpoint}**` : '**/api/quiz?**', async (route) => {
    const request = route.request();
    const action = new URL(request.url()).searchParams.get('action');
    const headers = {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': 'http://localhost:5173',
      'Access-Control-Allow-Headers': 'Content-Type,X-Quiz-Player-Session',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE',
      'Access-Control-Expose-Headers': 'X-Quiz-Player-Session',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    let body: unknown = {};
    if (action === 'session')
      body = {
        admin: !loggedOut && !!options.admin,
        user: loggedOut
          ? null
          : { id: 'user', vk_id: 12345, display_name: 'Игрок', is_admin: !!options.admin },
      };
    if (action === 'vk-login') {
      loggedOut = false;
      expect(request.postDataJSON()).toEqual({ access_token: 'vk-test-access-token' });
      await route.fulfill({
        headers: { ...headers, 'X-Quiz-Player-Session': 'test-quizroom-session' },
        body: JSON.stringify({
          admin: false,
          user: { id: 'user', vk_id: 12345, display_name: 'Игрок', is_admin: false },
        }),
      });
      return;
    }
    if (action === 'logout') {
      loggedOut = true;
      await route.fulfill({
        headers: { ...headers, 'X-Quiz-Player-Session': '' },
        body: JSON.stringify({ success: true }),
      });
      return;
    }
    if (action === 'quizzes')
      body = [
        {
          id: quizId,
          name: 'Тестовый квиз',
          slug: 'test',
          is_active: !options.admin,
          created_at: '2026-12-25',
          question_count: 2,
        },
      ];
    if (action === 'my-progress')
      body = options.completed
        ? [
            {
              quiz_id: quizId,
              correct_count: options.reviewed ? 1 : null,
              score: options.reviewed ? 2 : undefined,
              answered_count: 2,
              pending_count: options.reviewed ? 0 : 1,
              total_count: 2,
              completed: true,
            },
          ]
        : [];
    if (action === 'my-review')
      body = options.reviewed
        ? {
            status: 'ready',
            correct_count: 1,
            score: 2,
            total_count: 2,
            answers: questions.map((question, index) => ({
              id: question.id,
              answer_text: index === 0 ? 'А' : 'Другой ответ',
              is_correct: index === 0,
              points_awarded: index === 0 ? 2 : 0,
              question,
            })),
          }
        : { status: 'pending' };
    if (action === 'results')
      body = {
        ranked: options.reviewed
          ? [{ id: 'participant', name: 'Игрок', correct_count: 1, score: 2, total_count: 2 }]
          : [],
        pending:
          options.completed && !options.reviewed
            ? [{ id: 'participant', name: 'Игрок', checked_count: 1, total_count: 2 }]
            : [],
        playing: [],
      };
    if (action === 'review-count') body = { count: 12 };
    if (action === 'rounds') body = [round];
    if (action === 'questions') body = questions;
    if (action === 'review') body = [];
    if (action === 'round-play') {
      const command: RoundCommand = request.postDataJSON();
      commands.push(command);
      if (command.operation === 'start') started = true;
      if (command.operation === 'save') draft = command.answers || {};
      if (command.operation === 'exit' || command.operation === 'submit') {
        finished = true;
        draft = command.answers || {};
      }
      body = {
        server_time: new Date().toISOString(),
        completed: finished,
        round: finished ? null : round,
        attempt:
          started && !finished
            ? {
                id: 'attempt',
                deadline: new Date(Date.now() + 300000).toISOString(),
                draft,
                revision: command.revision || 0,
              }
            : null,
        questions:
          started && !finished
            ? questions.map(
                ({
                  correct_answer: _private,
                  accepted_answers: _aliases,
                  explanation: _explanation,
                  ...question
                }) => question,
              )
            : [],
      };
    }
    if (action === 'round-play' && options.delaySave && request.postDataJSON().operation === 'save')
      await new Promise((resolve) => setTimeout(resolve, 700));
    await route.fulfill({ headers, body: JSON.stringify(body) });
  });
  return commands;
}
async function startRound(page: Page) {
  await page.goto('/quiz/test');
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Первый вопрос', exact: true })).toBeVisible();
}
async function openSheet(page: Page) {
  if ((page.viewportSize()?.width || 1000) < 701)
    await page.getByRole('button', { name: 'Открыть бланк ответов' }).click();
}

test('catalog and sticky navigation fit the viewport without Telegram requests', async ({
  page,
}) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (/telegram|vercel/.test(request.url())) external.push(request.url());
  });
  await mockApp(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Выберите квиз' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(external).toEqual([]);
});
test('anonymous users can browse but must log in to start', async ({ page }) => {
  await mockApp(page, { anonymous: true });
  await page.goto('/quiz/test');
  await expect(page.getByRole('link', { name: 'Войти через ВК' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Начать раунд' })).toHaveCount(0);
});
test('starting a round reveals questions, never the reference answer', async ({ page }) => {
  const commands = await mockApp(page);
  await page.goto('/quiz/test');
  await expect(page.getByRole('heading', { name: 'Первый вопрос' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Начать раунд' }).click();
  await expect(page.getByText('Первый вариант', { exact: false })).toBeVisible();
  await expect(page.getByText('Пояснение', { exact: true })).toHaveCount(0);
  expect(commands.map((command) => command.operation)).toContain('start');
});
test('mobile sheet starts hidden and collapses after changing question; answers survive', async ({
  page,
}) => {
  await mockApp(page);
  await startRound(page);
  const input = page.getByRole('textbox', { name: 'Вопрос 1: Ответ' });
  if ((page.viewportSize()?.width || 1000) < 701) await expect(input).toBeHidden();
  await openSheet(page);
  await input.fill('А');
  await page.getByRole('button', { name: 'Далее', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Кто исполнил песню?' })).toBeVisible();
  if ((page.viewportSize()?.width || 1000) < 701) await expect(input).toBeHidden();
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await openSheet(page);
  await expect(input).toHaveValue('А');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('parts, stakes and Enter are saved to the shared round sheet', async ({ page }) => {
  const commands = await mockApp(page);
  await startRound(page);
  await openSheet(page);
  await page.getByRole('textbox', { name: 'Бонус: Исполнитель' }).fill('Группа');
  await page.getByRole('textbox', { name: 'Бонус: Песня' }).fill('Название');
  await page.getByLabel('Ставка').nth(1).selectOption('2');
  await expect
    .poll(() =>
      commands.some(
        (command) =>
          command.operation === 'save' &&
          command.answers?.[secondId]?.text === 'Группа | Название' &&
          command.answers[secondId].stake === 2,
      ),
    )
    .toBe(true);
  await page.getByRole('textbox', { name: 'Вопрос 1: Ответ' }).fill('Б');
  await page.getByRole('textbox', { name: 'Вопрос 1: Ответ' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Кто исполнил песню?' })).toBeVisible();
});
test('minimizing locks and sends the current round draft', async ({ page }) => {
  const commands = await mockApp(page);
  await startRound(page);
  await openSheet(page);
  await page.getByRole('textbox', { name: 'Вопрос 1: Ответ' }).fill('А');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect
    .poll(() =>
      commands.some(
        (command) => command.operation === 'exit' && command.answers?.[firstId]?.text === 'А',
      ),
    )
    .toBe(true);
  await expect(page.getByRole('heading', { name: 'Квиз завершён' })).toBeVisible();
});
test('navigation away submits the active round and scrolls the next route to top', async ({
  page,
}) => {
  const commands = await mockApp(page);
  await startRound(page);
  await page.getByRole('link', { name: 'Квизы', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Выберите квиз' })).toBeVisible();
  await expect.poll(() => commands.some((command) => command.operation === 'exit')).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});
test('completed quizzes cannot be replayed and reviewed answers stay personal', async ({
  page,
}) => {
  await mockApp(page, { completed: true, reviewed: true });
  await page.goto('/');
  await expect(page.getByText('Ваш результат')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Начать игру' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Смотреть результаты' }).click();
  await page.getByText('Посмотреть свои ответы').click();
  await expect(page.getByText('Пояснение', { exact: true })).toBeVisible();
  await expect(page.getByText('Этот разбор виден только вам.', { exact: false })).toBeVisible();
});
test('pending results show no answer references', async ({ page }) => {
  await mockApp(page, { completed: true });
  await page.goto('/results');
  await expect(page.getByRole('heading', { name: 'На проверке' })).toBeVisible();
  await expect(page.getByText('Посмотреть свои ответы')).toHaveCount(0);
});
test('administrator sees pending count, rounds and the new question editor', async ({ page }) => {
  await mockApp(page, { admin: true });
  await page.goto('/admin/quizzes');
  await expect(page.getByLabel('Непроверенных ответов: 12')).toBeVisible();
  await page.getByRole('button', { name: 'Добавить вопрос', exact: true }).click();
  await expect(page.getByLabel('Формат ответа')).toBeVisible();
  await page.getByLabel('Формат ответа').selectOption('parts');
  await expect(page.getByLabel('Названия полей, каждое с новой строки')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('VK callback exchanges once with PKCE and returns to the chosen quiz', async ({ page }) => {
  await mockApp(page, { anonymous: true });
  const verifier = 'v'.repeat(64);
  await page.addInitScript(
    ({ loginVerifier }) =>
      localStorage.setItem(
        'quizroom:vk:transaction',
        JSON.stringify({
          state: 'test-state',
          verifier: loginVerifier,
          created: Date.now(),
          returnTo: '/quiz/test',
        }),
      ),
    { loginVerifier: verifier },
  );
  let exchanges = 0;
  await page.route(/^https:\/\/id\.vk\.(ru|com)\/oauth2\/auth\?/, async (route) => {
    exchanges += 1;
    const request = route.request();
    const url = new URL(request.url());
    expect(url.searchParams.get('code_verifier')).toBe(verifier);
    expect(url.searchParams.get('client_id')).toBe('54995882');
    expect(new URLSearchParams(request.postData() || '').get('code')).toBe('test-code');
    await route.fulfill({
      headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        access_token: 'vk-test-access-token',
        refresh_token: 'vk-test-refresh-token',
        token_type: 'Bearer',
        expires_in: 3600,
        user_id: 12345,
        state: 'test-state',
      }),
    });
  });
  await page.goto('/auth/vk?code=test-code&device_id=test-device&state=test-state');
  await expect(page.getByRole('button', { name: 'Начать раунд', exact: true })).toBeVisible();
  expect(exchanges).toBe(1);
  await expect(page).toHaveURL(/\/quiz\/test$/);
  expect(
    await page.evaluate(() =>
      Object.values(localStorage).some((value) =>
        /vk-test-access-token|vk-test-refresh-token/.test(value),
      ),
    ),
  ).toBe(false);
});
test('VK callback rejects a mismatched state before exchanging any code', async ({ page }) => {
  await mockApp(page, { anonymous: true });
  await page.addInitScript(() =>
    localStorage.setItem(
      'quizroom:vk:transaction',
      JSON.stringify({
        state: 'expected-state',
        verifier: 'v'.repeat(64),
        created: Date.now(),
        returnTo: '/',
      }),
    ),
  );
  let exchanged = false;
  await page.route(/^https:\/\/id\.vk\.(ru|com)\/oauth2\/auth\?/, async (route) => {
    exchanged = true;
    await route.abort();
  });
  await page.goto('/auth/vk?code=test-code&device_id=test-device&state=forged-state');
  await expect(page.getByRole('link', { name: 'Войти заново' })).toBeVisible();
  expect(exchanged).toBe(false);
  await expect(page).toHaveURL(/\/auth\/vk$/);
});

test('a delayed draft response cannot reopen a submitted round', async ({ page }) => {
  const commands = await mockApp(page, { delaySave: true });
  await startRound(page);
  await openSheet(page);
  await page.getByRole('textbox', { name: 'Вопрос 1: Ответ' }).fill('А');
  await expect
    .poll(() =>
      commands.some(
        (command) => command.operation === 'save' && command.answers?.[firstId]?.text === 'А',
      ),
    )
    .toBe(true);
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Сдать раунд', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Квиз завершён' })).toBeVisible();
  await page.waitForResponse(
    (response) =>
      response.url().includes('action=round-play') &&
      response.request().postDataJSON().operation === 'save',
  );
  await expect(page.getByRole('heading', { name: 'Квиз завершён' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Первый вопрос', exact: true })).toHaveCount(0);
});
