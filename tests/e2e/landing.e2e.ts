// The landing page in both languages and both themes, scanned for WCAG 2.2 AA; its reflow at
// 320 px and at 375, 768, 1024 and 1440 px with every MCP call open; and the demo board's loop in a real layout: the card slides between columns, no gap
// is left where it was, and the pause button holds it.
import type { Page } from '@playwright/test';
import { expect, expectAccessible, expectNoSidewaysScroll, test, THEMES } from './fixtures.ts';

const PAGES = [
  { path: '/', lang: 'en' },
  { path: '/fr', lang: 'fr' },
] as const;

for (const { path, lang } of PAGES) {
  for (const theme of THEMES) {
    test(`the landing page at ${path} in the ${theme} theme passes axe`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(path);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.locator('html')).toHaveClass(theme === 'dark' ? /dark/ : /^(?!.*dark).*$/);
      await expectAccessible(page, `${path} (${theme})`);
    });
  }

  test(`the landing page at ${path} reflows at 320 px`, async ({ page }) => {
    // Motion stays on, so the running demo's layout and its Pause button are checked; pausing it
    // first means no transition starts while axe reads the colours.
    await page.setViewportSize({ width: 320, height: 640 });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    const pause = page
      .getByRole('figure')
      .getByRole('button', { name: lang === 'en' ? 'Pause the demo' : 'Mettre la démo en pause' });
    await pause.focus();
    await page.keyboard.press('Enter');
    await expect(pause).toHaveAttribute('aria-pressed', 'true');
    await expectNoSidewaysScroll(page);
    await expectAccessible(page, `${path} at 320 px`);
  });
}

for (const width of [375, 768, 1024, 1440])
  test(`the landing page has no sideways scroll at ${width} px with every MCP call open`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    const all = page.getByRole('button', { name: 'View all 12 MCP calls' });
    await all.focus();
    await page.keyboard.press('Enter');
    await expect(all).toHaveAttribute('aria-expanded', 'true');
    await expectNoSidewaysScroll(page);
  });

/** The demo's columns, each with the tops and bottoms of the cards it holds, in layout order. */
const layout = (page: Page) =>
  page.locator('figure [data-flip]').evaluateAll((cards) =>
    cards
      .filter((el) => (el as HTMLElement).offsetParent)
      .map((el) => {
        const e = el as HTMLElement;
        return {
          id: e.dataset.flip,
          column: e.parentElement!.getBoundingClientRect().left,
          top: e.offsetTop,
          bottom: e.offsetTop + e.offsetHeight,
        };
      }),
  );

test.describe('the demo board', () => {
  test('the card slides between columns and leaves no gap behind', async ({ page }) => {
    await page.goto('/');
    const caption = page.locator('#demo figcaption');
    await expect(caption).toContainText('Step 1 of 9');
    // Step 3 moves the card from Ready to In progress: a FLIP slide carries it over. The slide is
    // polled every 50 ms, since it lasts 700 ms and expect's own polling slows to once a second.
    const card = page.locator('#demo [data-flip="demo"]');
    await expect
      .poll(
        () =>
          card.evaluate((el) =>
            el
              .getAnimations()
              .some((a) => String((a.effect as KeyframeEffect).getKeyframes()[0]?.transform).startsWith('translate')),
          ),
        { intervals: [50], timeout: 12000 },
      )
      .toBe(true);
    await expect(caption).toContainText('Step 3 of 9');
    await card.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    // Ready now holds its still card alone, at the top: nothing is left where the card was.
    const cards = await layout(page);
    const still = cards.find((c) => c.id === 'ready')!;
    const demo = cards.find((c) => c.id === 'demo')!;
    expect(demo.column).toBeGreaterThan(still.column);
    const firstInReady = Math.min(...cards.filter((c) => c.column === still.column).map((c) => c.top));
    expect(still.top).toBe(firstInReady);
  });

  test('the pause button holds the loop, and pressing it again lets it go on', async ({ page }) => {
    await page.goto('/');
    const caption = page.locator('#demo figcaption');
    const pause = page.getByRole('button', { name: 'Pause the demo' });
    await pause.focus();
    await page.keyboard.press('Enter');
    await expect(pause).toHaveAttribute('aria-pressed', 'true');
    const held = await caption.textContent();
    await page.waitForTimeout(3000);
    await expect(caption).toHaveText(held!);
    await page.keyboard.press('Enter');
    await expect(pause).toHaveAttribute('aria-pressed', 'false');
    await expect(caption).not.toHaveText(held!, { timeout: 6000 });
  });
});

test("each block's button copies its lines, and says so or how to do without", async ({ page }) => {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.assign(window, { copied });
    navigator.clipboard.writeText = async (text) => void copied.push(text);
  });
  await page.goto('/');
  const block = page.getByRole('region', { name: 'the plugin commands' });
  const button = page.getByRole('button', { name: 'Copy the plugin commands' });
  await button.click();
  await expect(page.getByRole('status').filter({ hasText: 'Copied' })).toBeAttached();
  const lines = await block.textContent();
  expect(await page.evaluate(() => (window as unknown as { copied: string[] }).copied)).toEqual([lines]);

  // Refused both ways.
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
    document.execCommand = () => false;
  });
  await button.click();
  await expect(page.getByText('Copying failed. Select the lines and copy them instead.')).toBeVisible();
});
