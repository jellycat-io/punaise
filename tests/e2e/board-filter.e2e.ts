// The board's Filter menu: several labels and milestones ticked with nothing closing, by keyboard and
// by pointer, at phone width where a submenu covers the menu, and a link shared with one milestone.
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

/** More than a submenu shows at once, so its list scrolls. */
const LABELS = ['Bug', 'Docs', ...Array.from({ length: 14 }, (_, n) => `Gate ${n + 10}`)];
const CARDS = ['Dial by hand', 'Close the iris', 'Brief the team', 'Tidy up'] as const;

type Seeded = { board: string; milestones: Record<string, string> };

/** A signed-in board whose cards are in Version 1, Version 2, Alpha (closed) and no milestone. */
async function openBoard(page: Page): Promise<Seeded> {
  const me = await makePerson('max');
  const workspace_id = await makeWorkspace(me, 'Stargate');
  const add = async (table: string, rows: object[]) => {
    const { data, error } = await me.db
      .from(table)
      .insert(rows.map((row) => ({ workspace_id, ...row })))
      .select('id');
    if (error) throw error;
    return (data as { id: string }[]).map((row) => row.id);
  };
  const columns = await me.db.from('columns').select('id').eq('workspace_id', workspace_id).order('position').limit(1);
  if (columns.error) throw columns.error;
  const column_id = (columns.data as { id: string }[])[0]!.id;
  const names = ['Version 1', 'Version 2', 'Alpha'];
  const milestones = await add(
    'milestones',
    names.map((name, n) => ({ name, position: n + 1 })),
  );
  const labels = await add(
    'labels',
    LABELS.map((name) => ({ name, color: 'red' })),
  );
  const cards = await add(
    'cards',
    CARDS.map((title, n) => ({ title, column_id, position: n + 1, milestone_id: milestones[n] ?? null })),
  );
  const tagged = await me.db.from('card_labels').insert([
    { workspace_id, card_id: cards[0], label_id: labels[0] },
    { workspace_id, card_id: cards[1], label_id: labels[1] },
  ]);
  if (tagged.error) throw tagged.error;
  const closed = await me.db
    .from('milestones')
    .update({ closed_at: new Date().toISOString() })
    .eq('id', milestones[2] ?? '');
  if (closed.error) throw closed.error;
  await signIn(page, me);
  await page.goto(`/w/${workspace_id}`);
  await expect(page.getByRole('button', { name: CARDS[0], exact: true })).toBeVisible();
  return {
    board: `/w/${workspace_id}`,
    milestones: Object.fromEntries(names.map((name, n) => [name, milestones[n]!])),
  };
}

const filter = (page: Page) => page.getByRole('button', { name: /^Filter(,|$)/ });
const row = (page: Page, name: RegExp) => page.getByRole('menuitem', { name });
const box = (page: Page, name: string) => page.getByRole('menuitemcheckbox', { name, exact: true });
const expectCards = async (page: Page, shown: readonly string[]) => {
  for (const title of CARDS)
    await expect(page.getByRole('button', { name: title, exact: true, includeHidden: true })).toHaveCount(
      shown.includes(title) ? 1 : 0,
    );
};

for (const theme of THEMES)
  test(`by keyboard, several labels then several milestones, in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openBoard(page);
    const press = (key: string) => page.keyboard.press(key);
    await filter(page).focus();
    await press('Enter');
    await expect(row(page, /^Labels/)).toBeFocused();
    await expectAccessible(page, `filter menu (${theme})`);

    await press('ArrowRight');
    const labels = page.getByRole('searchbox', { name: 'Search labels' });
    await expect(labels).toBeFocused();
    await page.keyboard.type('bug');
    await expect(page.getByRole('menuitemcheckbox')).toHaveCount(1);
    await press('ArrowDown');
    await press('Enter');
    await expect(box(page, 'Bug')).toBeChecked();
    for (let n = 0; n < 3; n += 1) await press('Backspace');
    await expect(page.getByRole('menuitemcheckbox')).toHaveCount(LABELS.length);
    await page.keyboard.type('docs');
    await expect(page.getByRole('menuitemcheckbox')).toHaveCount(1);
    await press('ArrowDown');
    await press('Enter');
    await expect(box(page, 'Docs')).toBeChecked();
    for (let n = 0; n < 4; n += 1) await press('Backspace');
    await expect(labels).toBeFocused();
    await expectCards(page, [CARDS[0], CARDS[1]]);
    await expectAccessible(page, `filter menu, labels (${theme})`);

    // Escape closes one level, and the row that opened it has the focus.
    await press('Escape');
    await expect(labels).toBeHidden();
    await expect(row(page, /^Labels 2$/)).toBeFocused();

    await press('ArrowDown');
    await press('Enter');
    await expect(page.getByRole('searchbox', { name: 'Search milestones' })).toBeFocused();
    await expect(page.getByRole('menuitemcheckbox')).toHaveText([
      'No milestone',
      'Version 1',
      'Version 2',
      'Alpha (closed)',
    ]);
    for (const name of ['Version 1', 'Version 2']) {
      await page.keyboard.type(name);
      await expect(page.getByRole('menuitemcheckbox')).toHaveCount(1);
      await press('ArrowDown');
      await press('Enter');
      await expect(box(page, name)).toBeChecked();
      for (let n = 0; n < name.length; n += 1) await press('Backspace');
    }
    await expectAccessible(page, `filter menu, milestones (${theme})`);
    await press('Escape');
    await expect(row(page, /^Milestones 2$/)).toBeFocused();
    await press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(filter(page)).toBeFocused();

    await expectCards(page, [CARDS[0], CARDS[1]]);
    for (const chip of ['Label: Bug', 'Label: Docs', 'Milestone: Version 1', 'Milestone: Version 2'])
      await expect(page.getByRole('button', { name: `Remove filter ${chip}` })).toBeVisible();
    await expect(page.getByRole('paragraph').filter({ hasText: /^Version [12] · / })).toHaveCount(2);
    await expectAccessible(page, `board, labels and milestones filtered (${theme})`);
  });

test('by pointer, ticking closes nothing and another row takes the submenu’s place', async ({ page }) => {
  await openBoard(page);
  await filter(page).click();
  await row(page, /^Milestones/).click();
  await box(page, 'No milestone').click();
  await box(page, 'Alpha (closed)').click();
  await expect(box(page, 'No milestone')).toBeChecked();
  await expect(box(page, 'Alpha (closed)')).toBeChecked();
  await expectCards(page, [CARDS[2], CARDS[3]]);
  await row(page, /^Priority/).click();
  await expect(page.getByRole('searchbox', { name: 'Search milestones' })).toBeHidden();
  await box(page, 'High').click();
  await box(page, 'Urgent').click();
  await expect(row(page, /^Priority 2$/)).toBeVisible();
  await expectCards(page, []);
});

for (const theme of THEMES)
  test(`at phone width, a submenu covers the menu and leads back, in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize({ width: 320, height: 640 });
    await openBoard(page);
    await filter(page).click();
    await row(page, /^Labels/).click();
    for (const name of ['Bug', 'Docs']) await box(page, name).click();
    await expect(box(page, 'Bug')).toBeChecked();
    await expect(box(page, 'Docs')).toBeChecked();
    // It covers the whole menu and stays on the screen.
    const [menu, labels] = await Promise.all(
      ['dropdown-menu-content', 'dropdown-menu-sub-content'].map(async (slot) => {
        const at = await page.locator(`[data-slot="${slot}"]`).boundingBox();
        if (!at) throw new Error(`no ${slot}`);
        return at;
      }),
    );
    expect(Math.abs(labels!.x - menu!.x)).toBeLessThan(1);
    expect(Math.abs(labels!.y - menu!.y)).toBeLessThan(1);
    expect(labels!.width).toBeGreaterThanOrEqual(menu!.width - 1);
    expect(labels!.height).toBeGreaterThanOrEqual(menu!.height - 1);
    expect(labels!.y + labels!.height).toBeLessThanOrEqual(640);
    await expectAccessible(page, `filter menu, labels at 320 px (${theme})`);
    await page.getByRole('button', { name: 'Labels (back to all filters)' }).click();
    await expect(row(page, /^Labels 2$/)).toBeFocused();

    await row(page, /^Milestones/).click();
    for (const name of ['Version 1', 'No milestone']) await box(page, name).click();
    await expectAccessible(page, `filter menu, milestones at 320 px (${theme})`);
    await page.keyboard.press('Escape');
    await expect(row(page, /^Milestones 2$/)).toBeFocused();

    // A submenu with no search has its way back among its items.
    await row(page, /^Due/).click();
    await row(page, /^Due \(back/).click();
    await expect(row(page, /^Due$/)).toBeFocused();
    await expectAccessible(page, `filter menu at 320 px (${theme})`);
    await page.keyboard.press('Escape');
    await expectCards(page, [CARDS[0]]);
    await expectNoSidewaysScroll(page);
  });

test('a link shared with one milestone still filters, and another adds to it', async ({ page }) => {
  const { board, milestones } = await openBoard(page);
  await page.goto(`${board}?milestone=${milestones['Version 2']}`);
  await expect(page.getByRole('button', { name: 'Remove filter Milestone: Version 2' })).toBeVisible();
  await expectCards(page, [CARDS[1]]);
  await filter(page).click();
  await row(page, /^Milestones Version 2$/).click();
  await box(page, 'Version 1').click();
  await expect(page).toHaveURL(`${board}?milestone=${milestones['Version 2']},${milestones['Version 1']}`);
  await expectCards(page, [CARDS[0], CARDS[1]]);
});
