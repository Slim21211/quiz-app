import { test, expect } from '@playwright/test';
const endpoint = 'https://edge.example.test/functions/v1/quiz';
test('Edge API uses the VK application session across reload and clears it on logout', async ({
  page,
  context,
}) => {
  await context.addCookies([
    { name: 'irrelevant', value: 'do-not-send', domain: 'edge.example.test', path: '/' },
  ]);
  await page.addInitScript(
    (address) => localStorage.setItem(`${address}:player`, 'test-only-vk-session'),
    endpoint,
  );
  let loggedOut = false;
  await page.route(`${endpoint}**`, async (route) => {
    const request = route.request();
    const headers = {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': 'http://localhost:5173',
      'Access-Control-Allow-Headers': 'Content-Type,X-Quiz-Player-Session',
      'Access-Control-Allow-Methods': 'GET,POST',
      'Access-Control-Expose-Headers': 'X-Quiz-Player-Session',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers });
      return;
    }
    expect(request.headers().cookie).toBeUndefined();
    const action = new URL(request.url()).searchParams.get('action');
    if (action === 'logout') {
      loggedOut = true;
      await route.fulfill({ headers: { ...headers, 'X-Quiz-Player-Session': '' }, body: '{}' });
      return;
    }
    let body: unknown = [];
    if (action === 'session') {
      expect(request.headers()['x-quiz-player-session']).toBe(
        loggedOut ? undefined : 'test-only-vk-session',
      );
      body = {
        admin: false,
        user: loggedOut
          ? null
          : { id: 'user', vk_id: 12345, display_name: 'Test user', is_admin: false },
      };
    }
    await route.fulfill({ headers, body: JSON.stringify(body) });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: /Профиль/ })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /Профиль/ })).toBeVisible();
  await page.getByRole('button', { name: /Профиль/ }).click();
  await page.getByRole('button', { name: 'Выйти', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Войти', exact: true })).toBeVisible();
});
