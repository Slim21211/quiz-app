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
  delayStart?: boolean;
  failedSaves?: number;
  manyQuestions?: boolean;
  published?: boolean;
  ownTest?: boolean;
  otherParticipants?: boolean;
  questionFieldError?: boolean;
  answerMedia?: boolean;
  questionMedia?: boolean;
  mediaKinds?: string[];
  emptyReviewRound?: boolean;
  joined?: boolean;
}
async function mockApp(page: Page, options: MockOptions = {}) {
  const commands: RoundCommand[] = [];
  if (!options.anonymous) {
    await page.addInitScript((endpoint) => {
      localStorage.setItem(`${endpoint}:player`, 'test-quizroom-session');
    }, options.endpoint || '/api/quiz');
  }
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
  const baseQuestions = options.manyQuestions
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
  const roundQuestions = baseQuestions.map((question, index) => ({
    ...question,
    ...(options.questionMedia || options.mediaKinds
      ? {
          question_text:
            question.order_number === 1
              ? 'Какая фигура изображена справа?'
              : `Вопрос ${question.order_number}`,
          options: [],
          media_id: question.id,
          media: {
            id: question.id,
            url: `https://question-media.example.test/${question.id}.svg`,
            content_type: options.mediaKinds?.[index] || 'image/svg+xml',
          },
        }
      : {}),
  }));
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
        : options.joined
          ? [
              {
                quiz_id: quizId,
                correct_count: null,
                answered_count: 0,
                pending_count: 0,
                total_count: 2,
                completed: false,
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
    if (action === 'round-media')
      body = {
        round_id: roundId,
        media: roundQuestions.flatMap((question) => (question.media ? [question.media] : [])),
      };
    if (action === 'questions') body = roundQuestions;
    if (action === 'review') body = [];
    if (action === 'appeals') body = [];
    if (action === 'round-play') {
      const command: RoundCommand = request.postDataJSON();
      commands.push(command);
      if (command.operation === 'save' && failuresRemaining > 0) {
        failuresRemaining -= 1;
        await route.abort('failed');
        return;
      }
      if (command.operation === 'start') started = true;
      if (command.operation === 'save' && 'compact_save' in command && command.compact_save) {
        draft = command.answers || {};
        if (options.delaySave) await new Promise((resolve) => setTimeout(resolve, 700));
        await route.fulfill({
          headers,
          json: {
            server_time: new Date().toISOString(),
            saved: {
              id: 'attempt',
              revision: command.revision,
              deadline: new Date(Date.now() + 300000).toISOString(),
            },
          },
        });
        return;
      }
      if (command.operation === 'save') draft = command.answers || {};
      if (command.operation === 'exit' || command.operation === 'submit') {
        finished = true;
        draft = command.answers || {};
      }
      body = {
        server_time: new Date().toISOString(),
        completed: finished,
        review_round: options.emptyReviewRound
          ? {
              id: null,
              quiz_id: null,
              name: null,
              instructions: null,
              order_number: null,
              duration_seconds: null,
              stake_mode: null,
            }
          : null,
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
                  media: preparedMedia,
                  ...question
                }) => ({
                  ...question,
                  ...(!command.media_prepared && preparedMedia ? { media: preparedMedia } : {}),
                }),
              )
            : [],
      };
    }
    if (
      action === 'round-play' &&
      options.delayStart &&
      request.postDataJSON().operation === 'start'
    )
      await new Promise((resolve) => setTimeout(resolve, 1600));
    await route.fulfill({ headers, body: JSON.stringify(body) });
  });
  return commands;
}
async function startRound(page: Page, heading = 'Первый вопрос') {
  await page.goto('/quiz/test');
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
}
async function openSheet(page: Page) {
  await expect(page.getByRole('complementary', { name: 'Бланк ответов' })).toBeVisible();
}
async function openReview(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Все ответы ·/ }).click();
  await expect(page.getByRole('heading', { name: 'Проверьте ответы', exact: true })).toBeVisible();
}
async function selectQuestion(page: Page, index: number): Promise<void> {
  if ((page.viewportSize()?.width || 1000) > 760) {
    await page.getByRole('button', { name: `Ответ на вопрос ${index + 1}`, exact: true }).click();
  } else {
    await openReview(page);
    await page
      .getByRole('button', { name: `Вернуться к вопросу ${index + 1}`, exact: true })
      .click();
  }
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
test('catalog has a single retry when quizzes and progress fail together', async ({ page }) => {
  await mockApp(page, { admin: true, published: true });
  let offline = true;
  const actions: string[] = [];
  const progressRequested = page.waitForRequest('**/api/quiz?action=my-progress');
  await page.route('**/api/quiz?**', async (route) => {
    const action = new URL(route.request().url()).searchParams.get('action');
    if (action) actions.push(action);
    if (!offline || (action !== 'quizzes' && action !== 'my-progress')) return route.fallback();
    if (action === 'quizzes') await progressRequested;
    await route.abort('failed');
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toHaveText(/Не удалось загрузить список квизов/);
  await expect(page.getByText(/проверке|проверки/)).toHaveCount(0);
  offline = false;
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByRole('link', { name: 'Начать игру' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(actions).not.toContain('review-count');
});

test('progress failure keeps quizzes visible and retries only progress', async ({ page }) => {
  await mockApp(page, { joined: true });
  let catalogs = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).searchParams.get('action') === 'quizzes') catalogs += 1;
  });
  await page.route('**/api/quiz?action=my-progress', (route) => route.abort(), { times: 1 });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить ваш прогресс');
  await expect(page.getByRole('heading', { name: 'Тестовый квиз' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Начать игру' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByRole('link', { name: 'Продолжить' })).toBeVisible();
  expect(catalogs).toBe(1);
});

test('VK OneTap stays visible without a separate loader or a load event', async ({ page }) => {
  await mockApp(page, { anonymous: true });
  await page.clock.install();
  await page.route(/\/@vkid_sdk\.js/, (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `
        export const Config = { init() {} }, ConfigResponseMode = {}, ConfigSource = {};
        export const WidgetEvents = { ERROR: 'error' }, OneTapInternalEvents = { LOGIN_SUCCESS: 'success' };
        export class OneTap {
          render({ container }) {
            this.button = document.createElement('button');
            this.button.textContent = 'Войти с VK ID';
            container.append(this.button);
            return this;
          }
          on(event, handler) {
            this.button.addEventListener(event, handler);
            return this;
          }
          close() { this.button.remove(); }
        }
        export default { Config, ConfigResponseMode, ConfigSource, WidgetEvents, OneTapInternalEvents, OneTap };
      `,
    }),
  );
  await page.goto('/login');
  const widget = page.getByRole('button', { name: 'Войти с VK ID' });
  await expect(widget).toBeVisible();
  await expect(page.getByRole('main').getByRole('status')).toHaveCount(0);
  await page.clock.fastForward(21000);
  await expect(widget).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await widget.dispatchEvent('error');
  await expect(page.getByRole('alert')).toContainText('Не удалось войти через ВК');
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(widget).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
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
test('the current answer is immediately visible and survives question navigation', async ({
  page,
}) => {
  await mockApp(page);
  await startRound(page);
  const input = page.getByRole('textbox', { name: 'Вопрос 1: Ответ' });
  await expect(input).toBeVisible();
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
  await selectQuestion(page, 1);
  await page.getByRole('textbox', { name: 'Бонус: Исполнитель' }).fill('Группа');
  await page.getByRole('textbox', { name: 'Бонус: Песня' }).fill('Название');
  await page
    .getByRole('group', { name: 'Ставка', exact: true })
    .getByRole('button', { name: '+2 / −2', exact: true })
    .click();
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
  await selectQuestion(page, 0);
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
  await page.getByRole('link', { name: 'В каталог', exact: true }).click();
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
test('one retry restores both personal and overall results', async ({ page }) => {
  await mockApp(page, { completed: true, reviewed: true });
  for (const action of ['results', 'my-review']) {
    await page.route(`**/api/quiz?action=${action}&**`, (route) => route.abort(), { times: 1 });
  }
  await page.goto('/results');
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить результаты.');
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByText('2 балла', { exact: false })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Итоговые результаты' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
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
  const commands = await mockApp(page, { anonymous: true, emptyReviewRound: true });
  const verifier = 'v'.repeat(64);
  await page.addInitScript(
    ({ loginVerifier }) =>
      localStorage.setItem(
        'quizroom:vk:transaction:test-state',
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
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Первый вопрос', exact: true })).toBeVisible();
  expect(commands.filter((command) => command.operation === 'start')).toHaveLength(1);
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
      'quizroom:vk:transaction:expected-state',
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
  await openReview(page);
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
  await expect(page.getByText('Повторяем сохранение…')).toBeVisible();
  await expect(input).toHaveValue('Б');
  await expect(page.getByText('Сохранено')).toBeVisible();
  expect(commands.filter((command) => command.operation === 'save')).toHaveLength(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
test('fixed play viewport keeps next visible and long question scrolling local', async ({
  page,
}) => {
  await mockApp(page, { manyQuestions: true });
  await startRound(page);
  const controls = page.getByRole('navigation', { name: 'Управление раундом' });
  const before = await controls.boundingBox();
  const copy = page.getByRole('article').locator('> div').first();
  await copy.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await page.evaluate(() => window.scrollTo(0, 1000));
  expect(await page.evaluate(() => scrollY)).toBe(0);
  expect(await controls.boundingBox()).toEqual(before);
  await expect(page.getByRole('navigation', { name: 'Главная навигация' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Отправить ответы', exact: true })).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Следующий вопрос', exact: true }),
  ).toBeInViewport();
  await selectQuestion(page, 6);
  const last = page.getByRole('textbox', { name: 'Вопрос 7: Ответ' });
  await last.fill('Г');
  await expect(
    page.getByRole('button', { name: 'Проверить ответы', exact: true }),
  ).toBeInViewport();
  expect(await controls.boundingBox()).toEqual(before);
  await page.getByRole('button', { name: 'Предыдущий вопрос', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вопрос 6', exact: true })).toBeInViewport();
  expect(await copy.evaluate((element) => element.scrollTop)).toBe(0);
});
test('sending is a separate review step and custom confirmation preserves the draft on cancel', async ({
  page,
}) => {
  const commands = await mockApp(page);
  let nativeDialogs = 0;
  page.on('dialog', async (dialog) => {
    nativeDialogs += 1;
    await dialog.dismiss();
  });
  await startRound(page);
  const input = page.getByRole('textbox', { name: 'Вопрос 1: Ответ' });
  await input.fill('А');
  await expect(page.getByRole('button', { name: 'Отправить ответы', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
  await page.getByRole('button', { name: 'Проверить ответы', exact: true }).click();
  await expect(page.getByText('Без ответа: 1.', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Отправить ответы?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Отмена', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole('button', { name: 'Вернуться к вопросу 1', exact: true }).click();
  await expect(input).toHaveValue('А');
  expect(commands.some((command) => command.operation === 'submit')).toBe(false);
  await openReview(page);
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
  await page.getByLabel('Проверять ответ автоматически', { exact: true }).check();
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
  const firstPart = page.getByRole('textbox', { name: 'Бонус: Исполнитель' });
  await firstPart.focus();
  await firstPart.fill('Группа');
  await firstPart.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Бонус: Песня' })).toBeFocused();
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Visual viewport unavailable');
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 390 });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await expect(page.getByRole('navigation', { name: 'Управление раундом' })).toBeInViewport();
  const send = page.getByRole('button', { name: 'Проверить ответы', exact: true });
  const sendBounds = await send.boundingBox();
  expect(sendBounds).not.toBeNull();
  if (sendBounds) expect(sendBounds.y + sendBounds.height).toBeLessThanOrEqual(390);
  await expect(page.getByRole('textbox', { name: 'Бонус: Песня' })).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await page.evaluate(() => {
    if (!window.visualViewport) throw new Error('Visual viewport unavailable');
    Object.defineProperty(window.visualViewport, 'height', { configurable: true, value: 844 });
    window.visualViewport.dispatchEvent(new Event('resize'));
  });
  await page.getByRole('link', { name: 'В каталог', exact: true }).click();
  await expect(page.getByRole('navigation', { name: 'Главная навигация' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Выберите квиз' })).toBeVisible();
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

function questionIllustration(identifier: string): string {
  const color = identifier.includes('000003') ? '#403963' : '#466451';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="760" viewBox="0 0 1200 760"><rect width="1200" height="760" fill="#ece9e2"/><rect x="110" y="100" width="980" height="560" rx="8" fill="${color}"/><circle cx="390" cy="380" r="150" fill="#d5c794"/><path d="M670 535V225l240 155z" fill="#b7b4f4"/></svg>`;
}

test('an Air 13 viewport fits the illustration beside a complete seven-answer sheet', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 650 });
  await mockApp(page, { manyQuestions: true, questionMedia: true });
  await page.route('https://question-media.example.test/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: questionIllustration(route.request().url()),
    }),
  );
  await startRound(page, 'Какая фигура изображена справа?');
  const image = page.getByRole('img', { name: 'Изображение к вопросу', exact: true });
  await expect(image).toBeVisible();
  const article = await page.getByRole('article').boundingBox();
  const sheet = await page.getByRole('complementary', { name: 'Бланк ответов' }).boundingBox();
  expect(article).not.toBeNull();
  expect(sheet).not.toBeNull();
  if (article && sheet) expect(article.x + article.width).toBeLessThan(sheet.x);
  for (let number = 1; number <= 7; number += 1)
    await expect(
      page.getByRole('textbox', { name: `Вопрос ${number}: Ответ`, exact: true }),
    ).toBeInViewport();
  await page.screenshot({ path: '/private/tmp/quiz-redesign-air13.png' });
  expect(
    await page
      .getByRole('complementary', { name: 'Бланк ответов' })
      .locator('div')
      .evaluateAll((elements) =>
        elements
          .filter((element) => ['auto', 'scroll'].includes(getComputedStyle(element).overflowY))
          .map((element) => ({ height: element.clientHeight, content: element.scrollHeight }))
          .filter((element) => element.content > element.height + 1),
      ),
  ).toEqual([]);
  await expect(page.getByRole('button', { name: 'Отправить ответы', exact: true })).toHaveCount(0);
  await page.screenshot({ path: '/private/tmp/quiz-redesign-air13.png' });
});

test('phone keeps the illustration, current field and next action visible together', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 660 });
  await mockApp(page, { manyQuestions: true, questionMedia: true });
  await page.route('https://question-media.example.test/**', (route) =>
    route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: questionIllustration(route.request().url()),
    }),
  );
  await startRound(page, 'Какая фигура изображена справа?');
  await expect(page.getByRole('img', { name: 'Изображение к вопросу', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Вопрос 1: Ответ' })).toBeInViewport();
  await expect(
    page.getByRole('button', { name: 'Следующий вопрос', exact: true }),
  ).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Отправить ответы', exact: true })).toHaveCount(0);
  const image = await page
    .getByRole('img', { name: 'Изображение к вопросу', exact: true })
    .boundingBox();
  expect(image).not.toBeNull();
  if (image) expect(image.height).toBeGreaterThan(180);
  await page.screenshot({ path: '/private/tmp/quiz-redesign-phone.png' });
  await page.getByRole('textbox', { name: 'Вопрос 1: Ответ' }).fill('Б');
  await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вопрос 2', exact: true })).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Вопрос 2: Ответ' })).toBeVisible();
});

test('all round images load before the server timer starts and navigation uses local files', async ({
  page,
}) => {
  const commands = await mockApp(page, { questionMedia: true });
  let releaseSecond: (() => void) | undefined;
  const secondReady = new Promise<void>((resolve) => {
    releaseSecond = resolve;
  });
  let downloads = 0;
  await page.route('https://question-media.example.test/**', async (route) => {
    downloads += 1;
    if (route.request().url().includes(secondId)) await secondReady;
    await route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: questionIllustration(route.request().url()),
    });
  });
  await page.goto('/quiz/test');
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Загрузка медиа раунда' })).toBeVisible();
  await expect.poll(() => downloads).toBe(2);
  expect(commands.some((command) => command.operation === 'start')).toBe(false);
  await expect(page.getByRole('timer')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Какая фигура изображена справа?' })).toHaveCount(
    0,
  );
  releaseSecond?.();
  await expect(
    page.getByRole('heading', { name: 'Какая фигура изображена справа?' }),
  ).toBeVisible();
  await expect(page.getByRole('timer')).toBeVisible();
  const illustration = page.getByRole('img', { name: 'Изображение к вопросу', exact: true });
  await expect(illustration).toHaveAttribute('src', /^blob:/);
  const firstSource = await illustration.getAttribute('src');
  const imageContent = () =>
    illustration.evaluate(async (element) => {
      if (!(element instanceof HTMLImageElement)) throw new Error('Expected a question image');
      return (await fetch(element.src)).text();
    });
  expect(await imageContent()).toBe(questionIllustration(firstId));
  await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Вопрос 2', exact: true })).toBeVisible();
  await expect(illustration).toBeVisible();
  await expect(illustration).toHaveAttribute('src', /^blob:/);
  expect(await illustration.getAttribute('src')).not.toBe(firstSource);
  expect(await imageContent()).toBe(questionIllustration(secondId));
  expect(downloads).toBe(2);
});

test('preparation retries only failed files while the timer remains stopped', async ({ page }) => {
  const commands = await mockApp(page, { questionMedia: true });
  let firstRequests = 0;
  let secondRequests = 0;
  await page.route('https://question-media.example.test/**', async (route) => {
    if (route.request().url().includes(secondId)) {
      secondRequests += 1;
      if (secondRequests === 1) {
        await route.fulfill({ status: 503, body: '' });
        return;
      }
    } else firstRequests += 1;
    await route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: questionIllustration(route.request().url()),
    });
  });
  await page.goto('/quiz/test');
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Не удалось загрузить все файлы');
  expect(commands.some((command) => command.operation === 'start')).toBe(false);
  await page.getByRole('button', { name: 'Повторить загрузку', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Какая фигура изображена справа?' }),
  ).toBeVisible();
  expect(secondRequests).toBe(2);
  expect(firstRequests).toBeLessThanOrEqual(2);
});

test('audio and video are fully fetched before start and players use prepared blobs', async ({
  page,
}) => {
  const commands = await mockApp(page, { mediaKinds: ['audio/mpeg', 'video/mp4'] });
  let downloads = 0;
  await page.route('https://question-media.example.test/**', async (route) => {
    downloads += 1;
    await route.fulfill({
      contentType: route.request().url().includes(firstId) ? 'audio/mpeg' : 'video/mp4',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: 'opaque-transport-test-payload',
    });
  });
  await startRound(page, 'Какая фигура изображена справа?');
  expect(downloads).toBe(2);
  expect(commands.filter((command) => command.operation === 'start')).toHaveLength(1);
  await expect(page.locator('audio')).toHaveAttribute('src', /^blob:/);
  await page.getByRole('button', { name: 'Следующий вопрос', exact: true }).click();
  await expect(page.locator('audio')).toHaveCount(0);
  await expect(page.locator('video')).toHaveAttribute('src', /^blob:/);
  expect(downloads).toBe(2);
});

test('leaving during preparation does not start a timer in the background', async ({ page }) => {
  const commands = await mockApp(page, { questionMedia: true });
  let release: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('https://question-media.example.test/**', async (route) => {
    await ready;
    await route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: questionIllustration(route.request().url()),
    });
  });
  await page.goto('/quiz/test');
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Загрузка медиа раунда' })).toBeVisible();
  await page.getByRole('link', { name: 'В каталог', exact: true }).click();
  release?.();
  await expect(page.getByRole('heading', { name: 'Выберите квиз' })).toBeVisible();
  expect(commands.some((command) => command.operation === 'start')).toBe(false);
});

test('a hidden page does not automatically start after its files finish loading', async ({
  page,
}) => {
  const commands = await mockApp(page, { questionMedia: true });
  let release: (() => void) | undefined;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });
  let downloads = 0;
  await page.route('https://question-media.example.test/**', async (route) => {
    downloads += 1;
    await ready;
    await route.fulfill({
      contentType: 'image/svg+xml',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: questionIllustration(route.request().url()),
    });
  });
  await page.goto('/quiz/test');
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('progressbar', { name: 'Загрузка медиа раунда' })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  release?.();
  await expect(page.getByRole('button', { name: 'Начать раунд', exact: true })).toBeEnabled();
  expect(commands.some((command) => command.operation === 'start')).toBe(false);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Какая фигура изображена справа?' }),
  ).toBeVisible();
  expect(downloads).toBe(2);
});

async function mockRoundReviews(page: Page) {
  await mockApp(page, { admin: true, published: true });
  const nextId = '00000000-0000-4000-8000-000000000090';
  let roundIndex = 0;
  let started = false;
  let awaitingReview = false;
  let completed = false;
  let draft: AnswerDraft = {};
  let appealed = false;
  let accepted = false;
  const operations: RoundCommand[] = [];
  const activeRound = () => ({
    ...round,
    id: roundIndex === 0 ? roundId : nextId,
    name: roundIndex === 0 ? 'Разминка' : 'Финал',
    order_number: roundIndex + 1,
  });
  await page.route('**/api/quiz?**', async (route) => {
    const action = new URL(route.request().url()).searchParams.get('action');
    let body: unknown;
    if (action === 'round-play') {
      const command: RoundCommand = route.request().postDataJSON();
      operations.push(command);
      if (command.operation === 'start') started = true;
      if (command.operation === 'save' || command.operation === 'submit')
        draft = command.answers || {};
      if (command.operation === 'submit' || command.operation === 'exit') {
        started = false;
        awaitingReview = true;
      }
      if (command.operation === 'acknowledge') {
        expect(command.round_id).toBe(activeRound().id);
        awaitingReview = false;
        if (roundIndex === 0) {
          roundIndex = 1;
          draft = {};
        } else completed = true;
      }
      body = {
        server_time: new Date().toISOString(),
        completed: completed || (awaitingReview && roundIndex === 1),
        review_round: awaitingReview ? activeRound() : null,
        round:
          completed || (awaitingReview && roundIndex === 1)
            ? null
            : awaitingReview
              ? { ...round, id: nextId, name: 'Финал', order_number: 2 }
              : activeRound(),
        attempt: started
          ? {
              id: `attempt-${roundIndex}`,
              deadline: new Date(Date.now() + 300000).toISOString(),
              draft,
              revision: 0,
            }
          : null,
        questions: started
          ? questions.map(
              ({
                correct_answer: _correct,
                accepted_answers: _aliases,
                answer_media_id: _private,
                explanation: _explanation,
                ...question
              }) => question,
            )
          : [],
      };
    } else if (action === 'round-media') {
      body = { round_id: activeRound().id, media: [] };
    } else if (action === 'round-result') {
      body = {
        status: 'ready',
        round: activeRound(),
        summary: { correct_count: accepted ? 2 : 1, total_count: 2, score: accepted ? 3 : 1 },
        overall: {
          correct_count: roundIndex * 2 + (accepted ? 2 : 1),
          total_count: (roundIndex + 1) * 2,
          score: roundIndex * 3 + (accepted ? 3 : 1),
        },
        answers: questions.map((question, index) => ({
          id: question.id,
          answer_text: draft[question.id]?.text || (index === 0 ? 'А' : 'Другой ответ'),
          is_correct: index === 0 || accepted,
          points_awarded: index === 0 ? 1 : accepted ? 2 : 0,
          check_method: index === 0 ? 'normalized' : 'unmatched',
          question,
          appeal:
            index === 1 && appealed
              ? {
                  id: secondId,
                  status: accepted ? 'accepted' : 'pending',
                  reason: 'Опечатка в фамилии',
                  decision_note: accepted ? 'Уточнение принято' : '',
                }
              : null,
        })),
      };
    } else if (action === 'answer-appeal') {
      const incoming: { answer_id: string; reason: string } = route.request().postDataJSON();
      expect(incoming.answer_id).toBe(secondId);
      appealed = true;
      body = { id: secondId, status: 'pending', reason: incoming.reason, decision_note: '' };
    } else if (action === 'appeals') {
      body =
        appealed && !accepted
          ? [
              {
                id: secondId,
                status: 'pending',
                reason: 'Опечатка в фамилии',
                decision_note: '',
                created_at: new Date().toISOString(),
                answer: {
                  id: secondId,
                  answer_text: 'Другой ответ',
                  is_correct: false,
                  participant: { participant_number: 'Игрок' },
                  question: { ...questions[1], quiz_id: quizId },
                },
              },
            ]
          : [];
    } else if (action === 'resolve-appeal') {
      const incoming: { accept: boolean } = route.request().postDataJSON();
      expect(incoming.accept).toBe(true);
      accepted = true;
      body = { success: true };
    } else if (action === 'review-count') body = { count: appealed && !accepted ? 1 : 0 };
    else {
      await route.fallback();
      return;
    }
    await route.fulfill({ json: body });
  });
  return operations;
}

test('each submitted round shows private verdicts and round/cumulative scores before continuing', async ({
  page,
}, testInfo) => {
  const operations = await mockRoundReviews(page);
  await startRound(page);
  await page.getByRole('textbox', { name: 'Вопрос 1: Ответ' }).fill('А');
  await openReview(page);
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Отправить ответы?' })
    .getByRole('button', { name: 'Отправить', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Разминка: разбор' })).toBeVisible();
  await expect(page.getByText('Правильно', { exact: true })).toBeVisible();
  await expect(page.getByText('Неправильно', { exact: true })).toBeVisible();
  await expect(page.getByText('1 / 2', { exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Следующий раунд', exact: true })).toBeInViewport();
  await page.screenshot({ path: `/private/tmp/quiz-round-result-${testInfo.project.name}.png` });
  await expect(page.getByRole('button', { name: 'Начать раунд', exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Разминка: разбор' })).toBeVisible();
  await expect(page.getByRole('timer')).toHaveCount(0);
  await page.getByRole('button', { name: 'Следующий раунд', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Финал', exact: true })).toBeVisible();
  expect(operations.some((command) => command.operation === 'acknowledge')).toBe(true);
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await openReview(page);
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Отправить ответы?' })
    .getByRole('button', { name: 'Отправить', exact: true })
    .click();
  await expect(page.getByRole('heading', { name: 'Финал: разбор' })).toBeVisible();
  await expect(page.getByText('3 / 4', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'К итогам квиза', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Квиз завершён', exact: true })).toBeVisible();
});

test('appeal is sent, reviewed by the organizer and updates the participant score', async ({
  page,
}) => {
  await mockRoundReviews(page);
  await startRound(page);
  await openReview(page);
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  await page
    .getByRole('dialog', { name: 'Отправить ответы?' })
    .getByRole('button', { name: 'Отправить', exact: true })
    .click();
  await page.getByRole('button', { name: 'Не согласен с проверкой', exact: true }).click();
  await page.getByLabel('Комментарий к обращению (необязательно)').fill('Опечатка в фамилии');
  await page.getByRole('button', { name: 'Отправить обращение', exact: true }).click();
  await expect(page.getByText('Обращение на рассмотрении', { exact: true })).toBeVisible();
  await page.goto('/admin/check');
  await expect(page.getByRole('heading', { name: 'Обращения · 1' })).toBeVisible();
  await page.getByLabel('Комментарий к решению').fill('Уточнение принято');
  await page.getByRole('button', { name: 'Принять ответ', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Обращения · 1' })).toHaveCount(0);
  await page.goto('/quiz/test');
  await expect(page.getByText('Обращение принято', { exact: true })).toBeVisible();
  await expect(page.getByText('2 / 2', { exact: true })).toHaveCount(2);
  await expect(page.getByText('Правильно', { exact: true })).toHaveCount(2);
  const badge = page.getByText('Правильно', { exact: true }).first();
  await expect(badge).toHaveCSS('color', 'rgb(123, 220, 162)');
  await expect(badge.locator('xpath=..')).toHaveCSS('border-left-color', 'rgb(123, 220, 162)');
});

test('continuing a joined quiz ignores an absent composite review and starts the first question', async ({
  page,
}) => {
  const commands = await mockApp(page, { joined: true, emptyReviewRound: true });
  const invalidReviewRequests: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.searchParams.get('action') === 'round-result')
      invalidReviewRequests.push(request.url());
  });
  await page.goto('/');
  await page.getByRole('link', { name: 'Продолжить', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Начать раунд', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Начать раунд', exact: true })).toBeVisible();
  expect(commands.filter((command) => command.operation === 'start')).toHaveLength(0);
  await page.getByRole('button', { name: 'Начать раунд', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Первый вопрос', exact: true })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(invalidReviewRequests).toEqual([]);
});

test('responsive catalog, results and studio fit narrow phones through large desktops', async ({
  page,
}) => {
  await mockApp(page, { admin: true, published: true, completed: true, reviewed: true });
  for (const [path, heading] of [
    ['/', 'Выберите квиз'],
    ['/results', 'Результаты'],
    ['/admin/quizzes', 'Студия квизов'],
    ['/admin/check', 'Проверка ответов'],
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /Профиль/ })).toBeVisible();
    const ready =
      path === '/'
        ? page.getByText('Ваш результат')
        : path === '/results'
          ? page.getByRole('heading', { name: 'Итоговые результаты' })
          : path === '/admin/quizzes'
            ? page.getByRole('heading', { name: 'Настройки квиза' })
            : page.getByRole('combobox');
    await expect(ready).toBeVisible();
    for (const width of [320, 360, 390, 600, 760, 768, 820, 960, 1024, 1280, 1440, 1920]) {
      await page.setViewportSize({ width, height: 800 });
      expect
        .soft(
          await page.evaluate(() => document.documentElement.scrollWidth),
          `${path} at ${width}px`,
        )
        .toBeLessThanOrEqual(width);
    }
  }
});

async function expectCenteredDesktopNavigation(page: Page): Promise<void> {
  const originalViewport = page.viewportSize();
  const navigation = page.getByRole('navigation', { name: 'Главная навигация' });
  for (const width of [961, 1114, 1440, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    const offset = await navigation.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return Math.abs((bounds.left + bounds.right - document.documentElement.clientWidth) / 2);
    });
    expect(offset, `navigation at ${width}px`).toBeLessThanOrEqual(1);
  }
  if (originalViewport) await page.setViewportSize(originalViewport);
}

test('guests never request progress or rankings including direct links', async ({ page }) => {
  await mockApp(page, { anonymous: true });
  const actions: string[] = [];
  page.on('request', (request) => {
    const action = new URL(request.url()).searchParams.get('action');
    if (action) actions.push(action);
  });
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Начать игру' })).toBeVisible();
  await expectCenteredDesktopNavigation(page);
  await page.getByRole('navigation').getByRole('link', { name: 'Результаты' }).click();
  await expect(page.getByRole('link', { name: 'Войти через ВК' })).toHaveAttribute(
    'href',
    '/login?returnTo=%2Fresults',
  );
  await page.goto('/quiz/test/results');
  await expect(page.getByRole('link', { name: 'Войти через ВК' })).toBeVisible();
  expect(actions).toEqual(['quizzes']);
});

test('session retry restores the account without leaking server diagnostics', async ({ page }) => {
  await mockApp(page);
  let failed = false;
  await page.route('**/api/quiz?action=session', async (route) => {
    if (failed) return route.fallback();
    failed = true;
    await route.fulfill({ status: 503, json: { message: 'SQL internal error private detail' } });
  });
  await page.goto('/results');
  await expect(page.getByRole('alert')).toContainText('Сервис временно недоступен');
  await expect(page.getByText(/SQL/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByRole('heading', { name: 'Итоговые результаты' })).toBeVisible();
  await expect(page.getByText('Вход через ВК')).toBeVisible();
});

test('an expired session removes private data and stops authenticated requests', async ({
  page,
}) => {
  await mockApp(page, { completed: true, reviewed: true });
  let expired = false;
  await page.route('**/api/quiz?action=session', async (route) => {
    if (!expired) return route.fallback();
    await route.fulfill({ json: { admin: false, user: null } });
  });
  await page.route('**/api/quiz?action=results&**', async (route) => {
    if (!expired) return route.fallback();
    await route.fulfill({ status: 401, json: { message: 'expired' } });
  });
  await page.goto('/results');
  await expect(page.getByRole('heading', { name: 'Ваш результат' })).toBeVisible();
  expired = true;
  await page.getByRole('button', { name: 'Обновить' }).click();
  await expect(page.getByRole('link', { name: 'Войти через ВК' })).toBeVisible();
  await expect(page.getByText('Посмотреть свои ответы')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('/api/quiz:player'))).toBeNull();
});

test('signing out in a second tab clears the private view', async ({ page, context }) => {
  await mockApp(page, { completed: true, reviewed: true });
  await page.route('**/api/quiz?action=session', async (route) => {
    if (route.request().headers()['x-quiz-player-session']) return route.fallback();
    await route.fulfill({ json: { admin: false, user: null } });
  });
  await page.goto('/results');
  await expect(page.getByRole('heading', { name: 'Ваш результат' })).toBeVisible();
  const otherPage = await context.newPage();
  await otherPage.route('**/storage-test', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
  );
  await otherPage.goto('/storage-test');
  await otherPage.evaluate(() => localStorage.removeItem('/api/quiz:player'));
  await expect(page.getByRole('link', { name: 'Войти через ВК' })).toBeVisible();
  await expect(page.getByText('Посмотреть свои ответы')).toHaveCount(0);
  await otherPage.close();
});

test('failed media preview retries without submitting the question form', async ({ page }) => {
  await openQuestionForm(page);
  let downloads = 0;
  let submissions = 0;
  await page.route('**/api/quiz?**', async (route) => {
    const action = new URL(route.request().url()).searchParams.get('action');
    if (action === 'media-upload')
      return route.fulfill({ json: { id: firstId, url: 'https://media.example.test/upload' } });
    if (action === 'media-confirm')
      return route.fulfill({
        json: { id: firstId, url: 'https://media.example.test/image', content_type: 'image/png' },
      });
    if (action === 'question') submissions++;
    return route.fallback();
  });
  await page.route('https://media.example.test/**', async (route) => {
    if (route.request().url().endsWith('/upload')) return route.fulfill({ body: '' });
    downloads++;
    if (downloads === 1) return route.fulfill({ status: 503, body: '' });
    return route.fulfill({ contentType: 'image/svg+xml', body: questionIllustration(firstId) });
  });
  await page
    .getByLabel('Медиа к вопросу', { exact: true })
    .setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from('test-image') });
  await expect(page.getByRole('alert')).toContainText('Не удалось открыть файл');
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect.poll(() => downloads).toBe(2);
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(submissions).toBe(0);
});

test('logout waits for the final round request after leaving the game', async ({ page }) => {
  await mockApp(page);
  let releaseExit: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    releaseExit = resolve;
  });
  let exiting = false;
  let loggedOut = false;
  await page.route('**/api/quiz?**', async (route) => {
    const action = new URL(route.request().url()).searchParams.get('action');
    if (action === 'round-play' && route.request().postDataJSON().operation === 'exit') {
      exiting = true;
      await waiting;
    }
    if (action === 'logout') loggedOut = true;
    await route.fallback();
  });
  await startRound(page);
  await page.getByRole('link', { name: 'В каталог', exact: true }).click();
  await expect.poll(() => exiting).toBe(true);
  await page.getByRole('button', { name: /Профиль/ }).click();
  const logout = page.getByRole('button', { name: 'Выйти', exact: true });
  await logout.click();
  await expect(logout).toBeDisabled();
  expect(loggedOut).toBe(false);
  releaseExit?.();
  await expect(page.getByRole('link', { name: 'Войти', exact: true })).toBeVisible();
  expect(loggedOut).toBe(true);
});

test('the VK profile shows the name and falls back to initials if a photo fails', async ({
  page,
}) => {
  await mockApp(page);
  const name = 'Александра Александровская';
  await page.route('**/api/quiz?action=session', (route) =>
    route.fulfill({
      json: {
        admin: false,
        user: {
          id: 'user',
          vk_id: 12345,
          display_name: name,
          is_admin: false,
          avatar: 'https://media.example.test/photo',
        },
      },
    }),
  );
  await page.route('https://media.example.test/photo', (route) => route.fulfill({ status: 404 }));
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const header = page.getByRole('banner');
  await expect(header.getByText(name)).toBeVisible();
  await expect(header.getByText('АА', { exact: true })).toBeVisible();
  await expectCenteredDesktopNavigation(page);
  await header.getByRole('button', { name: /Профиль/ }).click();
  await expect(header.getByRole('link', { name: 'Управление' })).toHaveCount(0);
  await expect(header.getByRole('button', { name: 'Выйти' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('slow start uses the earlier clock sample and completion keeps the selected quiz', async ({
  page,
}) => {
  await mockApp(page, { delayStart: true });
  await page.route('**/api/quiz?action=quizzes', (route) =>
    route.fulfill({
      json: [
        { id: 'other', name: 'Другой квиз', slug: 'other', is_active: true, question_count: 1 },
        { id: quizId, name: 'Выбранный квиз', slug: 'test', is_active: true, question_count: 2 },
      ],
    }),
  );
  await startRound(page);
  const clock = await page.getByRole('timer').innerText();
  expect(clock).toMatch(/^4:5[0-9]$/);
  await openReview(page);
  await page.getByRole('button', { name: 'Отправить ответы', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Отправить', exact: true }).click();
  await page.getByRole('main').getByRole('link', { name: 'Результаты' }).click();
  await expect(page).toHaveURL(/\/quiz\/test\/results$/);
  await expect(page.getByRole('combobox')).toHaveValue('Выбранный квиз');
});

test('results keep the ranking during a network failure and fetch answers only on demand', async ({
  page,
}) => {
  await mockApp(page, { completed: true, reviewed: true });
  let requests = 0;
  let offline = false;
  page.on('request', (request) => {
    const params = new URL(request.url()).searchParams;
    if (params.get('action') === 'my-review' && !params.has('summary')) requests++;
  });
  await page.route('**/api/quiz?action=results&**', (route) =>
    offline ? route.fulfill({ status: 503, json: {} }) : route.fallback(),
  );
  await page.goto('/results');
  const ranking = page.getByRole('list', { name: 'Итоговые результаты' });
  await expect(ranking).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Ваш результат' })).toBeVisible();
  expect(requests).toBe(0);
  offline = true;
  await page.getByRole('button', { name: 'Обновить' }).click();
  await expect(page.getByRole('alert')).toContainText('Показаны последние данные');
  await expect(ranking).toBeVisible();
  offline = false;
  await page.getByRole('button', { name: 'Повторить' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.getByRole('button', { name: 'Посмотреть свои ответы' }).click();
  await expect(page.getByText('Пояснение', { exact: true })).toBeVisible();
  expect(requests).toBe(1);
});

test('profile navigation and catalog groups preserve progress and search', async ({ page }) => {
  await mockApp(page, { admin: true, joined: true, published: true });
  await page.route('**/api/quiz?action=quizzes', (route) =>
    route.fulfill({
      json: Array.from({ length: 6 }, (_, index) => ({
        id: index === 0 ? quizId : String(index),
        slug: 'game-' + index,
        name: 'Викторина ' + index,
        is_active: true,
        round_count: 3,
        question_count: 12,
        duration_seconds: 900,
      })),
    }),
  );
  await page.goto('/');
  const profile = page.getByRole('button', { name: /Профиль/ });
  await expect(page.getByRole('heading', { name: 'В процессе' })).toBeVisible();
  await expect(page.getByText('3 раунда · 12 вопросов · 15 мин', { exact: true })).toBeVisible();
  await page.getByRole('searchbox').fill('Викторина 4');
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Управление' })).toHaveCount(0);
  await profile.click();
  await expect(page.getByRole('link', { name: 'Управление' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(profile).toBeFocused();
  await profile.click();
  await page.getByRole('link', { name: 'Мои прохождения' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Продолжить' })).toBeVisible();
  await profile.click();
  await page.getByRole('link', { name: 'Управление' }).click();
  await expect(page.getByRole('heading', { name: 'Студия квизов' })).toBeVisible();
});
