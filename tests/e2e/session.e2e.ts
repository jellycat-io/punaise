// A stored session that ran out: a refresh with no answer leaves the page waiting, and it comes
// back by itself once the server answers; a refresh token the server refuses asks to sign in.
import type { Page } from '@playwright/test';
import { expect, expectAccessible, makePerson, makeWorkspace, signIn, test, THEMES } from './fixtures.ts';

/** Steps the page clock until `check` passes: auth-js's retries and refresh tick run on it. */
async function stepUntil(page: Page, check: () => Promise<void>, step = 5_000): Promise<void> {
  await expect(async () => {
    await page.clock.runFor(step);
    await check();
  }).toPass({ timeout: 30_000 });
}

/** A person whose token ran out while the machine slept, on their board with the clock held. */
async function expiredOnBoard(page: Page, answer: { current: 'silent' | 'answer' | 'refuse' }) {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Marrow');
  await signIn(page, { ...person, session: { ...person.session, expires_at: 1 } });
  await page.route(/\/auth\/v1\/token/, (route) => {
    if (answer.current === 'answer') return route.continue();
    if (answer.current === 'refuse')
      return route.fulfill({
        status: 400,
        contentType: 'application/json',
        body: JSON.stringify({
          code: 'refresh_token_not_found',
          error_code: 'refresh_token_not_found',
          msg: 'Invalid Refresh Token: Refresh Token Not Found',
        }),
      });
    // No answer: the request hangs until the client's own bound gives up on it.
  });
  // The realtime socket's heartbeat runs on the held clock too and would outrun its replies.
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => ws.close());
  await page.clock.install();
  await page.goto(`/w/${workspace}/settings`);
  return workspace;
}

const reconnecting = (page: Page) => page.getByRole('heading', { level: 1, name: 'Reconnecting to Punaise' });
const settings = (page: Page) => page.getByRole('textbox', { name: 'Workspace name' });

for (const theme of THEMES) {
  test(`a refresh with no answer waits, then the page comes back by itself (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const answer = { current: 'silent' as 'silent' | 'answer' | 'refuse' };
    const workspace = await expiredOnBoard(page, answer);
    // No language switch while the session may still load, as its account menu has one.
    const languages = page.getByRole('banner').getByRole('group', { name: 'Language' });
    await expect(page.getByRole('banner').getByRole('group', { name: 'Theme' })).toBeVisible();
    await expect(languages).toHaveCount(0);
    await stepUntil(page, () => expect(reconnecting(page)).toBeVisible({ timeout: 200 }));
    await expect(languages).toBeVisible();
    await expect(page).toHaveTitle('Reconnecting · Punaise');
    await expect(
      page.getByRole('status').filter({ hasText: 'The page will come back as soon as the connection does.' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/sign-in');
    await expect(page.getByRole('heading', { name: 'Sign in to Punaise' })).toHaveCount(0);
    await expectAccessible(page, `reconnecting, ${theme}`);

    // The status is said once its text arrives in the region already on the page.
    await page.clock.runFor(200);
    // Focus on Sign in when the session comes back: it goes to the page's start, not the document.
    await page.getByRole('link', { name: 'Sign in' }).focus();
    answer.current = 'answer';
    await stepUntil(page, () => expect(settings(page)).toBeVisible({ timeout: 500 }));
    await expect(page).toHaveURL(new RegExp(`/w/${workspace}/settings$`));
    await expect(reconnecting(page)).toHaveCount(0);
    await stepUntil(page, () => expect(page.locator('#main')).toBeFocused({ timeout: 200 }), 100);
  });
}

test('a refresh token the server refuses asks to sign in', async ({ page }) => {
  const answer = { current: 'refuse' as 'silent' | 'answer' | 'refuse' };
  await expiredOnBoard(page, answer);
  await stepUntil(page, () =>
    expect(page.getByRole('heading', { name: 'Sign in to Punaise' })).toBeVisible({ timeout: 200 }),
  );
  await expect(reconnecting(page)).toHaveCount(0);
});

test('under reduced motion the wait shows no turning icon', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const answer = { current: 'silent' as 'silent' | 'answer' | 'refuse' };
  await expiredOnBoard(page, answer);
  await stepUntil(page, () => expect(reconnecting(page)).toBeVisible({ timeout: 200 }));
  const media = page.locator('[data-slot=empty-icon] svg');
  await expect(media.filter({ visible: true })).toHaveCount(1);
  const turning = await media
    .filter({ visible: true })
    .evaluate((svg) => getComputedStyle(svg).animationName !== 'none');
  expect(turning).toBe(false);
});

test('a hidden tab waits, and tries again once it is shown', async ({ page }) => {
  const answer = { current: 'silent' as 'silent' | 'answer' | 'refuse' };
  await expiredOnBoard(page, answer);
  await stepUntil(page, () => expect(reconnecting(page)).toBeVisible({ timeout: 200 }));
  const setVisibility = (state: 'hidden' | 'visible') =>
    page.evaluate((next) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => next });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => next === 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await setVisibility('hidden');
  answer.current = 'answer';
  // Hidden, auth-js stops its refresh tick: the page keeps waiting however long passes.
  await page.clock.runFor(120_000);
  await expect(reconnecting(page)).toBeVisible();
  await setVisibility('visible');
  await stepUntil(page, () => expect(settings(page)).toBeVisible({ timeout: 500 }));
});

test('Sign in, chosen over waiting, opens the sign-in page', async ({ page }) => {
  const answer = { current: 'silent' as 'silent' | 'answer' | 'refuse' };
  await expiredOnBoard(page, answer);
  await stepUntil(page, () => expect(reconnecting(page)).toBeVisible({ timeout: 200 }));
  await page.getByRole('link', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to Punaise' })).toBeVisible();
  await expect(reconnecting(page)).toHaveCount(0);
});
