// Whole-page states: an address that leads nowhere, or to a workspace that is not the person's,
// reads the same and offers the way back that fits; a page whose load failed says so and tries
// again in place, the button keeping the focus until the page is back. Each passes axe in both
// themes and fits 320 px.
import type { Page } from '@playwright/test';
import {
  expect,
  expectAccessible,
  expectNoSidewaysScroll,
  makePerson,
  makeWorkspace,
  signIn,
  test,
  THEMES,
} from './fixtures.ts';

// A server error postgrest-js does not retry itself, so the page's own one retry is the only one.
const BROKEN = {
  status: 500,
  contentType: 'application/json',
  body: JSON.stringify({ message: 'broken', code: 'XX000' }),
};

const notFound = (page: Page) => page.getByRole('heading', { name: 'Page not found', level: 1 });

for (const theme of THEMES) {
  test(`an unknown address says so, signed in or not (${theme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: theme });
    const page = await context.newPage();
    await page.goto('/nowhere');
    await expect(notFound(page)).toBeVisible();
    await expect(page).toHaveTitle('Page not found · Punaise');
    await expect(page.getByRole('link', { name: 'Go to the home page' })).toBeVisible();
    await expectAccessible(page, `not found, signed out, ${theme}`);

    await signIn(page, await makePerson('max'));
    await page.goto('/nowhere');
    await expect(notFound(page)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Go to your workspaces' })).toBeVisible();
    await expectAccessible(page, `not found, signed in, ${theme}`);
    await context.close();
  });

  test(`a board that failed to load tries again in place (${theme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: theme });
    const page = await context.newPage();
    const person = await makePerson('max');
    const workspace = await makeWorkspace(person, 'Marrow');
    await signIn(page, person);
    let failing = true;
    let held: (() => void) | null = null;
    await page.route(/\/rest\/v1\/columns\?/, async (route) => {
      if (held !== null) await new Promise<void>((resolve) => (held = resolve));
      return failing ? route.fulfill(BROKEN) : route.continue();
    });
    await page.goto(`/w/${workspace}`);
    const heading = page.getByRole('heading', { name: 'This page did not load', level: 1 });
    await expect(heading).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveTitle('Page not loaded · Punaise');
    await expect(page.getByRole('alert').filter({ hasText: 'Check your connection, then try again.' })).toBeVisible();
    await expectAccessible(page, `load failed, ${theme}`);

    // A retry that fails again: the button says it is working, and keeps the focus.
    const retry = page.getByRole('button', { name: 'Try again' });
    held = () => {};
    await retry.focus();
    await page.keyboard.press('Enter');
    const working = page.getByRole('button', { name: 'Trying again…' });
    await expect(working).toBeFocused();
    await expect(working).toHaveAttribute('aria-disabled', 'true');
    const release = held as () => void;
    held = null;
    release();
    await expect(retry).toBeFocused({ timeout: 15_000 });

    // A retry that works: the board is back and focus is at the page's start.
    failing = false;
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Marrow', level: 1 })).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('#main')).toBeFocused();
    await context.close();
  });
}

test("a link to someone else's workspace reads as an address that leads nowhere", async ({ page }) => {
  const owner = await makePerson('ada');
  const workspace = await makeWorkspace(owner, 'Private');
  await signIn(page, await makePerson('max'));
  await page.goto(`/w/${workspace}`);
  await expect(notFound(page)).toBeVisible();
  await expect(page.getByText('Private')).toHaveCount(0);
  await page.goto(`/w/${workspace}/settings`);
  await expect(notFound(page)).toBeVisible();
});

test('the page states fit 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await signIn(page, await makePerson('max'));
  await page.goto('/nowhere');
  await expect(notFound(page)).toBeVisible();
  await expectNoSidewaysScroll(page);
  await page.route(/\/rest\/v1\/workspaces\?/, (route) => route.fulfill(BROKEN));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Your workspaces did not load', level: 1 })).toBeVisible({
    timeout: 15_000,
  });
  await expectNoSidewaysScroll(page);
});

test('signed out, a link to a board or its settings still leads to the sign-in page', async ({ page }) => {
  const workspace = crypto.randomUUID();
  for (const path of [`/w/${workspace}`, `/w/${workspace}/settings`]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Sign in to Punaise' })).toBeVisible();
    await expect(notFound(page)).toHaveCount(0);
  }
});
