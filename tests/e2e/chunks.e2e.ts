// A page's chunk gone since the page loaded, as after a deploy: the page reloads once and comes up,
// on the address the person asked for; a chunk still missing after that reload shows the failed
// page, whose Try again reloads, and never a reload loop, storage unavailable included.
import type { Page, Route } from '@playwright/test';
import { expect, expectAccessible, test, THEMES } from './fixtures.ts';

/** The app's chunk as the dev server serves it (`/assets/app-*.js` in a build). */
const APP_CHUNK = '**/src/app/app.tsx*';
const LANDING_CHUNK = '**/src/features/landing/landing.tsx*';

const gone = (route: Route) => route.fulfill({ status: 404, body: 'Not found' });

/** Counts the main frame's document loads, the first one included. */
function countLoads(page: Page): () => number {
  let loads = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads += 1;
  });
  return () => loads;
}

const failed = (page: Page) => page.getByRole('heading', { name: 'This page did not load', level: 1 });
const signInHeading = (page: Page) => page.getByRole('heading', { name: 'Sign in to Punaise', level: 1 });

test('a chunk missing once reloads the page once, and the page comes up', async ({ page }) => {
  const loads = countLoads(page);
  await page.route(APP_CHUNK, gone, { times: 1 });
  await page.goto('/sign-in');
  await expect(signInHeading(page)).toBeVisible();
  expect(loads()).toBe(2);
  await expect(page).toHaveURL(/\/sign-in$/);
});

test('a chunk missing on the way from the landing page lands on the page asked for, after a reload for another', async ({
  page,
}) => {
  // The landing page's own chunk missing once: its reload is spent, and the page that came up
  // leaves the next missing chunk its own reload.
  await page.route(LANDING_CHUNK, gone, { times: 1 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const loads = countLoads(page);
  // Missing until the reload: the warm-up on hover fails too, and the navigation still reloads.
  await page.route(APP_CHUNK, gone);
  page.on('request', (request) => {
    if (request.isNavigationRequest()) void page.unroute(APP_CHUNK);
  });
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click();
  await expect(signInHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/sign-in$/);
  expect(loads()).toBe(1);
});

for (const theme of THEMES) {
  test(`a chunk missing every time shows the failed page after one reload; Try again reloads (${theme})`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ colorScheme: theme });
    const page = await context.newPage();
    const loads = countLoads(page);
    await page.route(APP_CHUNK, gone);
    await page.goto('/sign-in');
    await expect(failed(page)).toBeVisible();
    await expect(page).toHaveTitle('Page not loaded · Punaise');
    await expect(page.getByRole('alert')).toHaveText('Check your connection, then try again.');
    expect(loads()).toBe(2);
    await expectAccessible(page, `chunk missing, ${theme}`);

    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(loads).toBe(3);
    await expect(failed(page)).toBeVisible();
    // No loop: the failed page stays, with no reload of its own.
    await page.waitForTimeout(500);
    expect(loads()).toBe(3);
    await context.close();
  });
}

test('with no session storage a missing chunk shows the failed page with no reload', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'sessionStorage', {
      get() {
        throw new DOMException('denied', 'SecurityError');
      },
    });
  });
  const loads = countLoads(page);
  await page.route(APP_CHUNK, gone);
  await page.goto('/sign-in');
  await expect(failed(page)).toBeVisible();
  await page.waitForTimeout(500);
  expect(loads()).toBe(1);
});

test('a catalogue missing every time shows the failed page after one reload, not the page with its keys', async ({
  page,
}) => {
  const loads = countLoads(page);
  await page.route('**/src/i18n/en/common.ts*', gone);
  await page.goto('/sign-in');
  await expect(failed(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  expect(loads()).toBe(2);
});

test('a language switch whose catalogues are all gone reloads once, says no failure first, and comes up in French', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await expect(signInHeading(page)).toBeVisible();
  const loads = countLoads(page);
  // A failed page drawn before the reload replaces the document would be logged here.
  let sawFailed = false;
  page.on('console', (message) => {
    if (message.text() === 'saw the failed page') sawFailed = true;
  });
  await page.evaluate(() => {
    new MutationObserver(() => {
      if (document.title.startsWith('Page not loaded')) console.log('saw the failed page');
    }).observe(document, { subtree: true, childList: true, characterData: true });
  });
  await page.route('**/src/i18n/fr/*.ts*', gone);
  page.on('request', (request) => {
    if (request.isNavigationRequest()) void page.unroute('**/src/i18n/fr/*.ts*');
  });
  // The new document is slow to come, as a deploy's can be: long enough for a flash to be drawn.
  await page.route('**/sign-in', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  await page.getByRole('contentinfo').getByRole('link', { name: 'Français' }).click();
  await expect(page.getByRole('heading', { name: 'Se connecter à Punaise', level: 1 })).toBeVisible();
  expect(loads()).toBe(1);
  expect(sawFailed).toBe(false);
});
