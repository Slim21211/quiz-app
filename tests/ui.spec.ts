import type { Page } from '@playwright/test';
import type { Question } from '../src/types';
import type { RoundCommand, QuizRound, AnswerDraft } from '../src/features/rounds/types';
import { test, expect } from '@playwright/test';
import { actorAnswers } from './fixtures/actorAnswers';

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
    answer_media_id: null,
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
    answer_media_id: null,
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
  failedSaves?: number;
  manyQuestions?: boolean;
  published?: boolean;
  ownTest?: boolean;
  otherParticipants?: boolean;
  questionFieldError?: boolean;
  answerMedia?: boolean;
}
async function mockApp(page: Page, options: MockOptions = {}) {
  const commands: RoundCommand[] = [];
  let loggedOut = options.anonymous || false;
  let started = false;
  let finished = false;
  let draft: AnswerDraft = {};
  let failuresRemaining = options.failedSaves || 0;
  let published = options.published ?? !options.admin;
  let ownTest = options.ownTest || false;
  let quizName = 'Тестовый квиз';
  const currentRound: QuizRound = {
    ...round,
    stake_mode: options.manyQuestions ? 'none' : round.stake_mode,
  };
  const roundQuestions = options.manyQuestions
    ? Array.from({ length: 7 }, (_item, index) => ({
        ...questions[0],
        id: `00000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
        order_number: index + 1,
        question_text: index === 0 ? 'Первый вопрос' : `Вопрос ${index + 1}`,
        options: Array.from(
          { length: 4 },
          (_option, optionIndex) =>
            `Вариант ${optionIndex + 1}. Длинное описание ответа, чтобы проверить прокрутку вопроса и доступность нижней навигации на телефоне.`,
        ),
      }))
    : questions;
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
          name: quizName,
          slug: 'test',
          is_active: published,
          ...(options.admin
            ? {
                participant_count: options.otherParticipants ? 2 : ownTest ? 1 : 0,
                can_reset_test_attempt: ownTest && !options.otherParticipants,
              }
            : {}),
          created_at: '2026-12-25',
          question_count: 2,
        },
      ];
    if (action === 'quiz') {
      const change: { name?: string; is_active?: boolean } = request.postDataJSON();
      if (change.name !== undefined) quizName = change.name;
      if (change.is_active !== undefined) published = change.is_active;
      body = { success: true };
    }
    if (action === 'quiz-test-reset') {
      expect(published).toBe(false);
      ownTest = false;
      body = { reset_count: 1 };
    }
    if (action === 'question' && options.questionFieldError) {
      await route.fulfill({
        status: 400,
        headers,
        body: JSON.stringify({
          message: 'Ошибка формулировок.',
          field_errors: { accepted_answers: 'Допустимые формулировки: проверьте строку 1.' },
        }),
      });
      return;
    }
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
              question: {
                ...question,
                ...(options.answerMedia
                  ? {
                      answer_media: {
                        id: question.id,
                        url: `https://media.example.test/${question.id}`,
                        content_type: index === 0 ? 'image/png' : 'audio/mpeg',
                      },
                    }
                  : {}),
              },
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
    if (action === 'rounds') body = [currentRound];
    if (action === 'questions') body = roundQuestions;
    if (action === 'review') body = [];
    if (action === 'round-play') {
      const command: RoundCommand = request.postDataJSON();
      commands.push(command);
      if (command.operation === 'save' && failuresRemaining > 0) {
        failuresRemaining -= 1;
        await route.abort('failed');
        return;
      }
      if (command.operation === 'start') started = true;
      if (command.operation === 'save') draft = command.answers || {};
      if (command.operation === 'exit' || command.operation === 'submit') {
        finished = true;
        draft = command.answers || {};
      }
      body = {
        server_time: new Date().toISOString(),
        completed: finished,
        round: finished ? null : currentRound,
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
            ? roundQuestions.map(
                ({
                  correct_answer: _private,
                  accepted_answers: _aliases,
                  explanation: _explanation,
                  answer_media_id: _answerMedia,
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
    await page.getByRole('button', { name: 'Бланк ответов', exact: true }).click();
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
  await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Кто исполнил песню?' })).toBeVisible();
  if ((page.viewportSize()?.width || 1000) < 701) await expect(input).toBeHidden();
  await page.getByRole('button', { name: 'Предыдущий вопрос', exact: true }).click();
  await openSheet(page);
  await expect(input).toHaveValue('А');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('parts, stakes and Enter are saved to the shared round sheet', async ({ page }) => {
  const commands = await mockApp(page);
  await startRound(page);
  await openSheet(page);
  await page.getByRole('button', { name: 'Ответ на вопрос 2', exact: true }).click();
  await page.getByRole('textbox', { name: 'Бонус: Исполнитель' }).fill('Группа');
  await page.getByRole('textbox', { name: 'Бонус: Песня' }).fill('Название');
  await page.getByRole('combobox', { name: 'Ставка', exact: true }).selectOption('2');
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
  await page.getByRole('button', { name: 'Ответ на вопрос 1', exact: true }).click();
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
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Отправить ответы?' })
    .getByRole('button', { name: 'Отправить', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Квиз завершён' })).toBeVisible();
  await page.waitForResponse(
    (response) =>
      response.url().includes('action=round-play') &&
      response.request().postDataJSON().operation === 'save',
  );
  await expect(page.getByRole('heading', { name: 'Квиз завершён' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Первый вопрос', exact: true })).toHaveCount(0);
});

test('background saving succeeds without a false loading error', async ({ page }) => {
  await mockApp(page);
  await startRound(page);
  await openSheet(page);
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('action=round-play') &&
      response.request().postDataJSON().operation === 'save',
  );
  await page.getByRole('textbox', { name: 'Вопрос 1: Ответ' }).fill('А');
  await saved;
  await expect(page.getByRole('textbox', { name: 'Вопрос 1: Ответ' })).toHaveValue('А');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('unchanged answer sheets do not issue background saves', async ({ page }) => {
  const commands = await mockApp(page);
  await page.clock.install();
  await startRound(page);
  await page.clock.fastForward(1500);
  expect(commands.filter((command) => command.operation === 'save')).toHaveLength(0);
});
test('a temporary save failure retries and clears its status without losing the answer', async ({
  page,
}) => {
  const commands = await mockApp(page, { failedSaves: 1 });
  await startRound(page);
  await openSheet(page);
  const input = page.getByRole('textbox', { name: 'Вопрос 1: Ответ' });
  await input.fill('Б');
  await expect(page.getByText('Не удалось сохранить изменения. Повторяем…')).toBeVisible();
  await expect(input).toHaveValue('Б');
  await expect(page.getByText('Все изменения сохранены')).toBeVisible();
  expect(commands.filter((command) => command.operation === 'save')).toHaveLength(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
test('fixed play viewport scrolls only long questions and keeps controls still', async ({
  page,
}, testInfo) => {
  await mockApp(page, { manyQuestions: true });
  await startRound(page);
  const controls = page.getByRole('navigation', { name: 'Управление раундом' });
  const before = await controls.boundingBox();
  const question = page.getByRole('article');
  await question.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page.evaluate(() => window.scrollTo(0, 1000));
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(await controls.boundingBox()).toEqual(before);
  await page.screenshot({ path: `/private/tmp/quiz-fixed-${testInfo.project.name}-question.png` });
  await expect(page.getByRole('contentinfo')).toHaveCount(0);
  await page.getByRole('button', { name: 'Бланк ответов', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Вопрос 1: Ответ' })).toBeFocused();
  await page.getByRole('button', { name: 'Ответ на вопрос 7', exact: true }).click();
  const last = page.getByRole('textbox', { name: 'Вопрос 7: Ответ' });
  await expect(last).toBeFocused();
  await last.fill('Г');
  await page.screenshot({ path: `/private/tmp/quiz-fixed-${testInfo.project.name}-sheet.png` });
  await expect(page.getByRole('textbox')).toHaveCount(1);
  await expect(
    page.getByRole('button', { name: 'Отправить ответы', exact: true }),
  ).toBeInViewport();
  expect(await controls.boundingBox()).toEqual(before);
  await page.getByRole('button', { name: 'Предыдущий вопрос', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вопрос 6', exact: true })).toBeInViewport();
  expect(await question.evaluate((element) => element.scrollTop)).toBe(0);
  await page.getByRole('button', { name: 'Бланк ответов', exact: true }).click();
  await expect(page.getByRole('textbox', { name: 'Вопрос 6: Ответ' })).toBeFocused();
});
test('sending answers uses an accessible custom confirmation and preserves the draft on cancel', async ({
  page,
}) => {
  const commands = await mockApp(page);
  let nativeDialogs = 0;
  page.on('dialog', async (dialog) => {
    nativeDialogs += 1;
    await dialog.dismiss();
  });
  await startRound(page);
  await openSheet(page);
  const input = page.getByRole('textbox', { name: 'Вопрос 1: Ответ' });
  await input.fill('А');
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Отправить ответы?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(input).toHaveValue('А');
  expect(commands.some((command) => command.operation === 'submit')).toBe(false);
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  await dialog.getByRole('button', { name: 'Отправить', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Квиз завершён' })).toBeVisible();
  expect(nativeDialogs).toBe(0);
});
test('editor deletion confirmations are custom and cancellable', async ({ page }) => {
  await mockApp(page, { admin: true });
  let deletions = 0;
  page.on('request', (request) => {
    if (request.method() === 'DELETE') deletions += 1;
  });
  await page.goto('/admin/quizzes');
  await page.getByRole('button', { name: 'Удалить', exact: true }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Удалить вопрос?' });
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  expect(deletions).toBe(0);
});

test('published quizzes have an explicit edit action that opens questions after hiding', async ({
  page,
}) => {
  await mockApp(page, { admin: true, published: true });
  await page.goto('/admin/quizzes');
  await expect(page.getByRole('button', { name: 'Добавить вопрос', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Перейти к редактированию?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Редактировать', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Добавить вопрос', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Изменить', exact: true }).first().click();
  await expect(page.getByLabel('Формат ответа')).toBeVisible();
});
test('own test attempts can be reset explicitly to unlock question editing', async ({ page }) => {
  await mockApp(page, { admin: true, published: true, ownTest: true });
  let resets = 0;
  page.on('request', (request) => {
    if (request.url().includes('action=quiz-test-reset')) resets += 1;
  });
  await page.goto('/admin/quizzes');
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Сбросить тест и редактировать?' });
  await expect(dialog).toBeVisible();
  expect(resets).toBe(0);
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  expect(resets).toBe(0);
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click();
  await dialog.getByRole('button', { name: 'Сбросить и открыть', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Добавить вопрос', exact: true })).toBeVisible();
  expect(resets).toBe(1);
});
test('other participants keep content locked while the quiz name remains editable', async ({
  page,
}) => {
  await mockApp(page, { admin: true, published: true, ownTest: true, otherParticipants: true });
  await page.goto('/admin/quizzes');
  await expect(page.getByRole('button', { name: 'Редактировать', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Добавить вопрос', exact: true })).toHaveCount(0);
  await expect(page.getByText('Есть результаты других участников', { exact: false })).toBeVisible();
  await page.getByLabel('Название квиза', { exact: true }).fill('Обновлённое название');
  await page.getByRole('button', { name: 'Сохранить название', exact: true }).click();
  await expect(page.getByLabel('Название квиза', { exact: true })).toHaveValue(
    'Обновлённое название',
  );
  await expect(page.getByText('Название сохранено.', { exact: true })).toBeVisible();
});

async function openQuestionForm(page: Page, serverError = false): Promise<void> {
  await mockApp(page, { admin: true, questionFieldError: serverError });
  await page.goto('/admin/quizzes');
  await page.getByRole('button', { name: 'Добавить вопрос', exact: true }).click();
  await page.getByLabel('Вопрос', { exact: true }).fill('Угадайте двух актеров, напишите фамилии');
  await page.getByLabel('Правильный ответ', { exact: true }).fill('Джейсон Мамоа и Дуейн Джонсон');
}
test('the question editor submits all 36 allowed actor formulations', async ({ page }) => {
  await openQuestionForm(page);
  await page
    .getByLabel('Допустимые формулировки, каждая с новой строки', { exact: true })
    .fill(actorAnswers.join('\n'));
  await expect(page.getByText('Формулировок: 36 из 100.', { exact: false })).toBeVisible();
  await page.getByLabel('Проверять точное совпадение автоматически', { exact: true }).check();
  const saving = page.waitForRequest(
    (request) =>
      new URL(request.url()).searchParams.get('action') === 'question' &&
      request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'Сохранить вопрос', exact: true }).click();
  const savedRequest = await saving;
  const body: { accepted_answers: string[]; auto_check: boolean } = savedRequest.postDataJSON();
  expect(body.accepted_answers).toEqual(actorAnswers);
  expect(body.auto_check).toBe(true);
  await expect(page.getByRole('button', { name: 'Сохранить вопрос', exact: true })).toHaveCount(0);
});
test('too many formulations highlight and focus their field without sending a request', async ({
  page,
}) => {
  await openQuestionForm(page);
  const aliases = page.getByLabel('Допустимые формулировки, каждая с новой строки', {
    exact: true,
  });
  let saves = 0;
  page.on('request', (request) => {
    if (
      new URL(request.url()).searchParams.get('action') === 'question' &&
      request.method() === 'POST'
    )
      saves += 1;
  });
  await aliases.fill(
    Array.from({ length: 101 }, (_item, index) => `Ответ ${index + 1}`).join('\n'),
  );
  await page.getByRole('button', { name: 'Сохранить вопрос', exact: true }).click();
  await expect(aliases).toHaveAttribute('aria-invalid', 'true');
  await expect(aliases).toBeFocused();
  await expect(
    page.getByText(
      '«Допустимые формулировки»: максимум 100 строк, сейчас 101. Удалите лишние строки.',
      { exact: true },
    ),
  ).toBeVisible();
  expect(saves).toBe(0);
  await aliases.fill(actorAnswers.join('\n'));
  await expect(aliases).toHaveAttribute('aria-invalid', 'false');
});
test('question form highlights missing text and invalid points with custom messages', async ({
  page,
}) => {
  await openQuestionForm(page);
  const text = page.getByLabel('Вопрос', { exact: true });
  await text.fill(' ');
  const points = page.getByLabel('Баллы', { exact: true });
  await points.fill('0');
  await page.getByRole('button', { name: 'Сохранить вопрос', exact: true }).click();
  await expect(text).toBeFocused();
  await expect(text).toHaveAttribute('aria-invalid', 'true');
  await expect(points).toHaveAttribute('aria-invalid', 'true');
  await expect(
    page.getByText('Укажите целое число баллов от 1 до 10.', { exact: true }),
  ).toBeVisible();
});
test('server validation errors also highlight and focus the related question field', async ({
  page,
}) => {
  await openQuestionForm(page, true);
  const aliases = page.getByLabel('Допустимые формулировки, каждая с новой строки', {
    exact: true,
  });
  await aliases.fill('Мамоа и Скала');
  await page.getByRole('button', { name: 'Сохранить вопрос', exact: true }).click();
  await expect(aliases).toHaveAttribute('aria-invalid', 'true');
  await expect(aliases).toBeFocused();
  await expect(
    page.getByText('Допустимые формулировки: проверьте строку 1.', { exact: true }),
  ).toBeVisible();
});

for (const contentType of ['image/png', 'audio/mpeg', 'video/mp4']) {
  test(`editor uploads separate answer ${contentType} and saves its identifier`, async ({
    page,
  }) => {
    await openQuestionForm(page);
    const answerAsset = '00000000-0000-4000-8000-000000000099';
    await page.route('https://media.example.test/**', (route) =>
      route.fulfill({ contentType, body: '' }),
    );
    await page.route('**/api/quiz?*', async (route) => {
      const action = new URL(route.request().url()).searchParams.get('action');
      if (action === 'media-upload') {
        expect(route.request().postDataJSON().content_type).toBe(contentType);
        await route.fulfill({
          json: { id: answerAsset, url: 'https://media.example.test/upload' },
        });
      } else if (action === 'media-confirm' || action === 'media-preview') {
        await route.fulfill({
          json: {
            id: answerAsset,
            url: 'https://media.example.test/answer',
            content_type: contentType,
          },
        });
      } else await route.fallback();
    });
    await page.getByLabel('Медиа к правильному ответу', { exact: true }).setInputFiles({
      name: 'answer',
      mimeType: contentType,
      buffer: Buffer.from('test-media'),
    });
    await expect(
      page.getByRole('button', { name: 'Убрать медиа из ответа', exact: true }),
    ).toBeVisible();
    const saving = page.waitForRequest(
      (request) =>
        new URL(request.url()).searchParams.get('action') === 'question' &&
        request.method() === 'POST',
    );
    await page.getByRole('button', { name: 'Сохранить вопрос', exact: true }).click();
    const payload: { media_id: string | null; answer_media_id: string | null } = (
      await saving
    ).postDataJSON();
    expect(payload.media_id).toBeNull();
    expect(payload.answer_media_id).toBe(answerAsset);
  });
}

test('removing answer media clears only the answer attachment', async ({ page }) => {
  await openQuestionForm(page);
  const questionAsset = '00000000-0000-4000-8000-000000000098';
  const answerAsset = '00000000-0000-4000-8000-000000000099';
  let uploading = questionAsset;
  await page.route('https://media.example.test/**', (route) => route.fulfill({ body: '' }));
  await page.route('**/api/quiz?*', async (route) => {
    const action = new URL(route.request().url()).searchParams.get('action');
    if (action === 'media-upload')
      await route.fulfill({ json: { id: uploading, url: 'https://media.example.test/upload' } });
    else if (action === 'media-confirm' || action === 'media-preview')
      await route.fulfill({
        json: {
          id: uploading,
          url: 'https://media.example.test/answer',
          content_type: 'image/png',
        },
      });
    else await route.fallback();
  });
  const file = { name: 'test.png', mimeType: 'image/png', buffer: Buffer.from('test-image') };
  await page.getByLabel('Медиа к вопросу', { exact: true }).setInputFiles(file);
  await expect(
    page.getByRole('button', { name: 'Убрать медиа из вопроса', exact: true }),
  ).toBeVisible();
  uploading = answerAsset;
  await page.getByLabel('Медиа к правильному ответу', { exact: true }).setInputFiles(file);
  await page.getByRole('button', { name: 'Убрать медиа из ответа', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Убрать медиа из вопроса', exact: true }),
  ).toBeVisible();
  const saving = page.waitForRequest(
    (request) =>
      new URL(request.url()).searchParams.get('action') === 'question' &&
      request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'Сохранить вопрос', exact: true }).click();
  const payload: { media_id: string | null; answer_media_id: string | null } = (
    await saving
  ).postDataJSON();
  expect(payload).toMatchObject({ media_id: questionAsset, answer_media_id: null });
});

test('checked personal review displays answer image and audio', async ({ page }) => {
  await mockApp(page, { completed: true, reviewed: true, answerMedia: true });
  await page.route('https://media.example.test/**', (route) => route.fulfill({ body: '' }));
  await page.goto('/results');
  await page.getByText('Посмотреть свои ответы', { exact: true }).click();
  await expect(
    page.getByRole('img', { name: 'Медиа к правильному ответу', exact: true }),
  ).toBeVisible();
  await expect(page.locator('audio[aria-label="Медиа к правильному ответу"]')).toBeVisible();
});

test('answer sheet follows keyboard viewport and restores the normal layout on exit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockApp(page);
  await startRound(page);
  await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
  await page.getByRole('button', { name: 'Бланк ответов', exact: true }).click();
  const firstPart = page.getByRole('textbox', { name: 'Бонус: Исполнитель' });
  await expect(firstPart).toBeFocused();
  await firstPart.fill('Группа');
  await firstPart.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Бонус: Песня' })).toBeFocused();
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Visual viewport unavailable');
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 390 });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(page.getByRole('navigation', { name: 'Управление раундом' })).toBeInViewport();
  const send = page.getByRole('button', { name: 'Отправить ответы', exact: true });
  const sendBounds = await send.boundingBox();
  expect(sendBounds).not.toBeNull();
  if (sendBounds) expect(sendBounds.y + sendBounds.height).toBeLessThanOrEqual(390);
  await expect(page.getByRole('textbox', { name: 'Бонус: Песня' })).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.getByRole('button', { name: 'Вопросы', exact: false }).click();
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Visual viewport unavailable');
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 844 });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.getByRole('link', { name: 'Квизы', exact: true }).click();
  await expect(page.getByRole('contentinfo')).toBeVisible();
  await expect(page.locator('[data-play-viewport="true"]')).toHaveCount(0);
});

test('small screens and landscape keep the question and dock within the viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mockApp(page, { manyQuestions: true });
  await startRound(page);
  await expect(page.getByRole('navigation', { name: 'Управление раундом' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.getByRole('navigation', { name: 'Управление раундом' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight)).toBe(
    true,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
