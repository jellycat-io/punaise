// Where the language is switched: the header on pages with no account menu, a link to the page's twin
// on a public page and a button elsewhere, and the account menu signed in. The footer has none.
import type { Page } from '@playwright/test';
import {
  expect,
  expectAccessible,
  expectNoSidewaysScroll,
  makePerson,
  signIn,
  startAuthorization,
  test,
  THEMES,
} from './fixtures.ts';

const header = (page: Page) => page.getByRole('banner');
const footer = (page: Page) => page.getByRole('contentinfo');

for (const theme of THEMES)
  test(`signed out, every public page's header leads to its twin, at 320 px too (${theme})`, async ({ page }) => {
    test.slow();
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 320, height: 800 });
    for (const path of ['/sign-in', '/legal', '/privacy', '/docs/setup']) {
      await page.goto(`/fr${path}`);
      const languages = header(page).getByRole('navigation', { name: 'Langue' });
      await expect(languages.getByRole('link', { name: 'FR Français' })).toHaveAttribute('aria-current', 'true');
      await expect(languages.getByRole('link', { name: 'EN English' })).toHaveAttribute('href', path);
      await expect(footer(page).getByRole('link', { name: 'Code source' })).toBeVisible();
      await expect(footer(page).getByText('English')).toHaveCount(0);
      await expectNoSidewaysScroll(page);
      await expectAccessible(page, `/fr${path} at 320 px (${theme})`);
      await languages.getByRole('link', { name: 'EN English' }).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(path);
      await expect(header(page).getByRole('navigation', { name: 'Language' })).toBeVisible();
    }
  });

test('an address that leads nowhere switches in place, from a button', async ({ page }) => {
  await page.goto('/nowhere');
  await header(page).getByRole('button', { name: 'FR Français' }).click();
  await expect(header(page).getByRole('group', { name: 'Langue' })).toBeVisible();
  await expect(page).toHaveURL('/nowhere');
});

test('the consent page, which has no account menu, has the languages in its header', async ({ page }) => {
  await signIn(page, await makePerson('max'));
  await startAuthorization(page, 'E2E language');
  const at = page.url();
  await header(page).getByRole('button', { name: 'FR Français' }).click();
  await expect(header(page).getByRole('group', { name: 'Langue' })).toBeVisible();
  expect(page.url()).toBe(at);
  await page.setViewportSize({ width: 320, height: 800 });
  await expectNoSidewaysScroll(page);
  await expectAccessible(page, 'consent in French at 320 px');
});

for (const width of [1280, 320])
  test(`signed in, a notice and a docs page change language from the account menu at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await signIn(page, await makePerson('max'));
    for (const path of ['/legal', '/docs/setup']) {
      await page.goto(path);
      const sidebar = header(page).getByRole('button', { name: /^(Sidebar|Barre latérale)/ });
      await expect(sidebar).toBeVisible();
      await expect(header(page).getByRole('link', { name: 'FR Français' })).toHaveCount(0);
      if (width < 768) await sidebar.click();
      await page.getByRole('button', { name: /^max/ }).click();
      await page.getByRole('menuitemradio', { name: 'Français' }).click();
      await expect(page).toHaveURL(`/fr${path}`);
      await page.evaluate(() => localStorage.setItem('punaise.lang', 'en'));
    }
  });
