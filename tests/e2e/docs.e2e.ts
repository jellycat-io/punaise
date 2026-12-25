// The public docs pages: each one in both languages and both themes passes axe, reflows at 320 px
// without scrolling sideways, its header leads to Sign in and the other language, and the links
// between the pages work by keyboard.
import { expect, expectAccessible, expectNoSidewaysScroll, test, THEMES } from './fixtures.ts';

const PAGES = [
  { slug: 'setup', en: 'Connect your agent', fr: 'Connecter votre agent' },
  { slug: 'permissions', en: 'Permissions', fr: 'Autorisations' },
] as const;

for (const { slug, en, fr } of PAGES) {
  test(`the ${slug} page reads in both languages and themes, and at 320 px`, async ({ page }) => {
    // Eight axe scans: Firefox needs more than the default minute for them.
    test.slow();
    for (const [path, heading] of [
      [`/docs/${slug}`, en],
      [`/fr/docs/${slug}`, fr],
    ] as const) {
      for (const theme of THEMES) {
        await page.emulateMedia({ colorScheme: theme });
        await page.setViewportSize({ width: 1280, height: 900 });
        await page.goto(path);
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
        await expect(page).toHaveTitle(`${heading} · Punaise`);
        await expectAccessible(page, `${path} (${theme})`);
        await page.setViewportSize({ width: 320, height: 800 });
        await expectNoSidewaysScroll(page);
        await expectAccessible(page, `${path} at 320 px (${theme})`);
      }
    }
  });
}

test('the setup page’s link to the permissions page opens it by keyboard, in the same language', async ({ page }) => {
  await page.goto('/fr/docs/setup');
  const link = page.getByRole('article').getByRole('link', { name: 'Autorisations' });
  await link.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/fr\/docs\/permissions$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Autorisations' })).toBeVisible();
});

test('signed out, a docs page has Sign in and both languages, and its switch works by keyboard at 320 px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/docs/permissions');
  await expect(page.getByRole('banner').getByRole('link', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('banner').getByRole('navigation', { name: 'Language' })).toBeVisible();
  const docs = page.getByRole('navigation', { name: 'Docs pages' });
  await expect(docs.getByRole('link', { name: 'Permissions' })).toHaveAttribute('aria-current', 'page');
  // Safari leaves links out of the Tab order by default, so the link is focused, then pressed.
  await docs.getByRole('link', { name: 'Setup' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/docs\/setup$/);
  await expect(docs.getByRole('link', { name: 'Setup' })).toHaveAttribute('aria-current', 'page');
  await expectNoSidewaysScroll(page);
});
