// The landing page in both languages and both themes, scanned for WCAG 2.2 AA; its reflow at
// 320 px; and the demo board's loop in a real layout: the card slides between columns, no gap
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
    const pause = page.getByRole('figure').getByRole('button', { pressed: false });
    await pause.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('figure').getByRole('button', { pressed: true })).toBeVisible();
    await expectNoSidewaysScroll(page);
    await expectAccessible(page, `${path} at 320 px`);
  });
}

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
    const caption = page.getByRole('figure').locator('figcaption');
    await expect(caption).toContainText('step 1 of 6');
    // Step 3 moves the card from Ready to In progress: a FLIP slide carries it over. The slide is
    // polled every 50 ms, since it lasts 700 ms and expect's own polling slows to once a second.
    const card = page.locator('figure [data-flip="demo"]');
    await expect
      .poll(
        () =>
          card.evaluate((el) =>
            el
              .getAnimations()
              .some((a) => String((a.effect as KeyframeEffect).getKeyframes()[0]?.transform).startsWith('translate')),
          ),
        { intervals: [50], timeout: 8000 },
      )
      .toBe(true);
    await expect(caption).toContainText('step 3 of 6');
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
    const caption = page.getByRole('figure').locator('figcaption');
    const pause = page.getByRole('button', { name: 'Pause the demo' });
    await pause.focus();
    await page.keyboard.press('Enter');
    await expect(pause).toHaveAttribute('aria-pressed', 'true');
    const held = await caption.textContent();
    await page.waitForTimeout(3000);
    await expect(caption).toHaveText(held!);
    await page.keyboard.press('Enter');
    await expect(pause).toHaveAttribute('aria-pressed', 'false');
    await expect(caption).not.toHaveText(held!, { timeout: 4000 });
  });
});
