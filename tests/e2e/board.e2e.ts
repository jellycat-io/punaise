// The board end to end, by keyboard where a person can use one: create a workspace and pin
// cards, move them with Alt+Arrow (focus staying on the tile), open the sheet, edit, close it
// back to the tile, archive. Each state is scanned by axe in both themes; the board reflows at 320 px.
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
  pinEveryDetail,
  serveEveryDetail,
} from './fixtures.ts';

/** A fresh person with a new workspace, created from the empty home, its board open. */
async function openNewBoard(page: Page) {
  await signIn(page, await makePerson('max'));
  await page.goto('/');
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Marrow');
  await page.getByRole('dialog').getByRole('button', { name: 'Create' }).click();
  await expect(page.getByRole('heading', { name: 'Marrow', level: 1 })).toBeVisible();
  await expect(page).toHaveURL(/\/w\/[0-9a-f-]{36}$/);
}

/** Whether the page takes its browser for a Mac's, as the app reads it for its shortcuts: the engine's profile says. */
const isMac = (page: Page) => page.evaluate(() => /Mac/.test(navigator.userAgent));

const column = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });
const tile = (page: Page, title: string) => page.getByRole('button', { name: title, exact: true });

/** Pins a card in Backlog from its own form; pinning opens the card's sheet, closed here by Escape. */
async function pin(page: Page, title: string) {
  await column(page, 'Backlog')
    .getByRole('button', { name: /^Add a card/ })
    .click();
  await page.getByRole('textbox', { name: 'New card in Backlog' }).fill(title);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: title })).toBeVisible();
  // Until the sheet takes the focus, Escape still reaches the new card's field, which it cancels.
  await expect(page.getByRole('dialog', { name: title }).and(page.locator(':focus-within'))).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
}

test('pin, move by keyboard, open, edit, close and archive a card', async ({ page }) => {
  await openNewBoard(page);
  await pin(page, 'Fix login');
  // Closing the sheet gives focus back to the card's tile.
  await expect(tile(page, 'Fix login')).toBeFocused();
  await pin(page, 'Write docs');
  await expect(column(page, 'Backlog').getByRole('listitem')).toHaveText(['Fix login', 'Write docs']);

  // Up its column, then across: the tile keeps the focus, and the move is said.
  await tile(page, 'Write docs').focus();
  await page.keyboard.press('Alt+ArrowUp');
  await expect(column(page, 'Backlog').getByRole('listitem')).toHaveText(['Write docs', 'Fix login']);
  await expect(tile(page, 'Write docs')).toBeFocused();
  await expect(page.getByText('“Write docs” moved to 1 of 2 in Backlog.')).toBeAttached();
  // The board moves the tile before the write ends, so the reload below waits for the write.
  const written = page.waitForResponse(
    (r) => r.request().method() === 'PATCH' && r.url().includes('/rest/v1/cards') && r.ok(),
  );
  await page.keyboard.press('Alt+ArrowRight');
  await expect(column(page, 'In progress').getByRole('listitem')).toHaveText(['Write docs']);
  await written;
  await expect(tile(page, 'Write docs')).toBeFocused();

  // Survives a reload: the moves reached the database.
  await page.reload();
  await expect(column(page, 'In progress').getByRole('listitem')).toHaveText(['Write docs']);
  await expect(column(page, 'Backlog').getByRole('listitem')).toHaveText(['Fix login']);

  // Open by Enter, edit the description, close by the close button: focus is back on the tile.
  await tile(page, 'Fix login').focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog', { name: 'Fix login' });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Description').fill('The token expires too early.');
  await sheet.getByRole('button', { name: 'Close the card' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Description saved.' })).toBeAttached();
  await expect(tile(page, 'Fix login')).toBeFocused();
  await tile(page, 'Fix login').click();
  await expect(sheet.getByLabel('Description')).toHaveValue('The token expires too early.');

  // The delete dialog, cancelled, gives focus back to the button that opened it.
  const remove = sheet.getByRole('button', { name: 'Delete card' });
  await remove.click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await expectAccessible(page, 'delete dialog');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('alertdialog')).toBeHidden();
  await expect(remove).toBeFocused();

  // Archive: the card leaves the board, and focus goes to Archived, where it can be found again.
  await sheet.getByRole('button', { name: 'Archive card' }).click();
  await expect(tile(page, 'Fix login')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Archived' })).toBeFocused();
  await page.getByRole('button', { name: 'Archived' }).click();
  await expect(page.getByRole('dialog').getByRole('listitem').filter({ hasText: 'Fix login' })).toHaveCount(1);
});

for (const theme of THEMES) {
  test(`the board, a card's sheet and the archived cards pass axe in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await openNewBoard(page);
    await expectAccessible(page, `empty board (${theme})`);
    await pin(page, 'Fix login');
    await expectAccessible(page, `board with a card (${theme})`);
    await tile(page, 'Fix login').click();
    await expect(page.getByRole('dialog', { name: 'Fix login' })).toBeVisible();
    await expectAccessible(page, `card sheet (${theme})`);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Archived' }).click();
    await expect(page.getByRole('dialog').getByText('No archived card.')).toBeVisible();
    await expectAccessible(page, `archived cards, empty (${theme})`);
  });
}

for (const theme of THEMES)
  test(`handing a card to an agent passes axe in the ${theme} theme, at 320 px too`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    // Refused both ways, as a browser may: the text is then shown, selected.
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
      document.execCommand = () => false;
    });
    // Made through the API: pinned in the page, its toasts would leave one by one during the scans.
    const me = await makePerson('max');
    const workspaceId = await makeWorkspace(me, 'Marrow');
    const { error } = await me.db.rpc('create_card', { ws: workspaceId, title: 'Fix login' });
    if (error) throw error;
    await signIn(page, me);
    await page.goto(`/w/${workspaceId}`);
    await tile(page, 'Fix login').click();
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.getByRole('button', { name: 'Hand to agent' }).click();
      await expect(page.getByRole('menuitem', { name: 'Connect your agent' })).toBeVisible();
      await expectAccessible(page, `hand to agent, menu (${theme}, ${width})`);
      await page.getByRole('menuitem', { name: 'Copy command' }).click();
      await expect(page.getByRole('textbox', { name: 'Text for the agent' })).toBeFocused();
      await page.getByRole('button', { name: 'Copy', exact: true }).click();
      await expect(page.getByText('Your browser refused again.')).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Text for the agent' })).toBeFocused();
      // The message moves the button from under the pointer, which WebKit notices only during the scan.
      await page.mouse.move(0, 0);
      await expectAccessible(page, `hand to agent, copy refused (${theme}, ${width})`);
      await expectNoSidewaysScroll(page);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Hand to agent' })).toBeFocused();
    }
    // From the palette too, whose closing gives focus back unless the dialog has it.
    await page.keyboard.press((await isMac(page)) ? 'Meta+k' : 'Control+k');
    await page.getByRole('option', { name: 'Copy the Codex prompt' }).click();
    const byHand = page.getByRole('textbox', { name: 'Text for the agent' });
    await expect(byHand).toBeFocused();
    await expect(page.getByRole('option')).toHaveCount(0);
    await expect(byHand).toBeFocused();
    // The next palette, closed with no command, gives the focus back as ever.
    await page.keyboard.press('Escape');
    const button = page.getByRole('button', { name: 'Hand to agent' });
    await expect(button).toBeFocused();
    await page.keyboard.press((await isMac(page)) ? 'Meta+k' : 'Control+k');
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  });

test('a browser that refuses the clipboard API alone still copies, by the old command', async ({ page }) => {
  await page.addInitScript(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('refused'));
  });
  await openNewBoard(page);
  await pin(page, 'Fix login');
  await tile(page, 'Fix login').click();
  await page.getByRole('button', { name: 'Hand to agent' }).click();
  await page.getByRole('menuitem', { name: 'Copy command' }).click();
  // Some engines copy only from a selection: there the dialog opens, and its button copies.
  const dialogCopy = page.getByRole('button', { name: 'Copy', exact: true });
  await expect(page.getByText('Command copied.').first().or(dialogCopy)).toBeVisible();
  if (await dialogCopy.isVisible()) {
    await dialogCopy.click();
    await expect(page.getByRole('dialog').getByText('Command copied.')).toBeAttached();
    await page.keyboard.press('Escape');
  }
  await page.getByRole('textbox', { name: 'Description' }).click();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(page.getByRole('textbox', { name: 'Description' })).toHaveValue(/^\/punaise:pickup http/);
});

for (const theme of THEMES)
  test(`an agent's claim goes quiet as its hour passes, and passes axe in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const me = await makePerson('max');
    const workspaceId = await makeWorkspace(me, 'Stargate');
    const [first] = (await me.db.from('columns').select('id').eq('workspace_id', workspaceId).order('position')).data!;
    const made = await me.db
      .from('cards')
      .insert({ workspace_id: workspaceId, column_id: first!.id, title: 'Fix login', position: 1 })
      .select('id')
      .single();
    expect((await me.db.rpc('claim_card', { card: made.data!.id })).error).toBeNull();
    // The person's own claim, answered as if a client had made it: a client needs its consent flow.
    await page.route('**/rest/v1/live_claims*', async (route) => {
      const response = await route.fetch();
      const claims = (await response.json()) as object[];
      await route.fulfill({ response, json: claims.map((k) => ({ ...k, client_name: 'Claude Code (plugin:x:y)' })) });
    });
    await page.clock.install();
    await signIn(page, me);
    await page.goto(`/w/${workspaceId}/c/${made.data!.id}`);
    const sheet = page.getByRole('dialog', { name: 'Fix login' });
    await expect(sheet.getByText('Claude Code is working')).toBeVisible();
    await expectAccessible(page, `sheet, agent working (${theme})`);
    const ring = sheet.locator('[class*="animate-ping"]');
    const pulse = () =>
      ring.evaluate((dot) => {
        const { animationName, animationDuration, animationIterationCount } = getComputedStyle(dot);
        return animationName === 'none' ? 0 : parseFloat(animationDuration) * Number(animationIterationCount);
      });
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
    // It ends within the five seconds WCAG 2.2.2 allows.
    expect(await pulse()).toBe(3);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    expect(await pulse()).toBe(0);
    await page.keyboard.press('Escape');
    await expect(tile(page, 'Fix login')).toHaveAccessibleDescription(/Claude Code is working/);
    await expectAccessible(page, `board, agent working (${theme})`);
    // As a computer that slept: every timer due fires once, late.
    await page.clock.fastForward('01:01:00');
    await expect(tile(page, 'Fix login')).toHaveAccessibleDescription(/Claude Code, quiet/);
    await expectAccessible(page, `board, agent quiet (${theme})`);
  });

for (const theme of THEMES)
  test(`tiles showing every detail pass axe, named by their title, in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const me = await makePerson('max');
    const workspaceId = await makeWorkspace(me, 'Stargate');
    const cards = await pinEveryDetail(me, workspaceId);
    await serveEveryDetail(page, cards);
    await signIn(page, me);
    await page.goto(`/w/${workspaceId}`);
    await expect(tile(page, 'Fix login before the token expires')).toHaveAccessibleDescription(
      /^Labels: Bug, Security, Blocked, Urgent priority, Milestone Version 1, Overdue · 2 Jan 2025, 0 of 2 criteria met, 0 of 2 checklist items done, Assigned to max, Claimed by you via Claude Code since .+, until .+, Claude Code is working, Waiting on 1 card, 2 pull requests, PR #13 open, checks failing$/,
    );
    await expect(tile(page, 'Write docs')).toHaveAccessibleDescription(
      /^Low priority, Due 2 Jan 2099, Claimed by .+, Codex, quiet, PR #14, merged$/,
    );
    await expect(tile(page, 'Log out')).toHaveAccessibleDescription(/^Claimed by you since .+, until .+, PR #15$/);
    await expect(tile(page, 'Tidy up')).toHaveAccessibleDescription('');
    // The details on screen are the description again, so a screen reader finds the button alone.
    await expect(page.getByRole('listitem').filter({ has: tile(page, 'Write docs') })).toMatchAriaSnapshot(`
      - listitem:
        - /children: equal
        - button "Write docs"
    `);
    await expectAccessible(page, `tiles with every detail (${theme})`);
  });

test('a tile opens and drags from anywhere on it, and its claim keeps its tooltip', async ({ page }) => {
  const me = await makePerson('max');
  const workspaceId = await makeWorkspace(me, 'Stargate');
  const cards = await pinEveryDetail(me, workspaceId);
  await serveEveryDetail(page, cards);
  await signIn(page, me);
  await page.goto(`/w/${workspaceId}`);
  await page.setViewportSize({ width: 1500, height: 800 });
  const title = tile(page, 'Write docs');
  const card = page.getByRole('listitem').filter({ has: title });
  const claim = card.getByTitle(/^Claimed by you via Codex/);
  const due = card.getByText('Due 2 Jan 2099', { exact: true });
  // Hovering the claim reaches its own element, whose title the browser shows.
  const at = (await claim.boundingBox())!;
  const middle = { x: at.x + at.width / 2, y: at.y + at.height / 2 };
  const under = await page.evaluate(
    ({ x, y }) => document.elementFromPoint(x, y)?.closest('[title]')?.getAttribute('title'),
    middle,
  );
  expect(under).toMatch(/^Claimed by you via Codex/);
  for (const part of [claim, due]) {
    const box = (await part.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByRole('dialog', { name: 'Write docs' }).and(page.locator(':focus-within'))).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(tile(page, 'Write docs')).toBeFocused();
  }
  // From the claim, from another detail and from the title, one column further each time.
  for (const [part, name] of [
    [claim, 'In progress'],
    [due, 'Review'],
    [title, 'Done'],
  ] as const) {
    const from = (await part.boundingBox())!;
    await page.mouse.move(from.x + 10, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 40, from.y + 20, { steps: 4 });
    // The board follows the drag from the frame after it starts, when the tile hides for its lifted copy.
    await expect(title).toBeHidden();
    const to = (await column(page, name).boundingBox())!;
    await page.mouse.move(to.x + to.width / 2, to.y + 80, { steps: 6 });
    // The slot where the card would land.
    await expect(column(page, name).locator('li[aria-hidden="true"]')).toBeVisible();
    await page.mouse.up();
    await expect(column(page, name).getByRole('button', { name: 'Write docs', exact: true })).toBeVisible();
    await expect(page.getByRole('dialog')).toBeHidden();
  }
});

test('a column takes over a drag from outside', async ({ page }) => {
  const me = await makePerson('max');
  const workspaceId = await makeWorkspace(me, 'Stargate');
  await signIn(page, me);
  await page.goto(`/w/${workspaceId}`);
  for (const type of ['dragenter', 'dragover', 'drop']) {
    const prevented = await column(page, 'Done').evaluate(
      (el, name) => !el.dispatchEvent(new Event(name, { bubbles: true, cancelable: true })),
      type,
    );
    expect(prevented, type).toBe(true);
  }
});

test("a card dropped on a tall tile's upper half, below its title, lands before it", async ({ page }) => {
  const me = await makePerson('max');
  const workspaceId = await makeWorkspace(me, 'Stargate');
  await serveEveryDetail(page, await pinEveryDetail(me, workspaceId));
  await signIn(page, me);
  await page.goto(`/w/${workspaceId}`);
  const items = column(page, 'Backlog').getByRole('listitem');
  const tall = items.filter({ has: tile(page, 'Fix login before the token expires') });
  const from = (await tile(page, 'Tidy up').boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + 10);
  await page.mouse.down();
  await page.mouse.move(from.x + 20, from.y - 10, { steps: 4 });
  await expect(tile(page, 'Tidy up')).toBeHidden();
  const to = (await tall.boundingBox())!;
  await page.mouse.move(to.x + 40, to.y + to.height * 0.45, { steps: 6 });
  // The slot where the card would land comes first in the column.
  await expect(column(page, 'Backlog').locator('ul > li').first()).toHaveAttribute('aria-hidden', 'true');
  await page.mouse.up();
  await expect(items.getByRole('button')).toHaveText([
    'Tidy up',
    'Fix login before the token expires',
    'Write docs',
    'Log out',
  ]);
});

test('the board reflows at 320 px: the page never scrolls sideways, the lane scrolls inside itself', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await openNewBoard(page);
  await pin(page, 'Fix login');
  await expectNoSidewaysScroll(page);
  await expectAccessible(page, 'board at 320 px');
});

test('a board whose requests never answer stops loading and says so', async ({ page }) => {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Marrow');
  await signIn(page, person);
  // Lost with the network or a machine's sleep: the request stays open and nothing ever answers.
  await page.route(/\/rest\/v1\/columns\?/, () => {});
  // Realtime stays out: under the page's clock its heartbeat outruns the replies, and each
  // reconnect's catch-up would start the board's fetch over.
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => ws.close());
  await page.clock.install();
  await page.goto(`/w/${workspace}`);
  await expect(page.locator('[aria-busy="true"]')).toBeVisible();
  // The page's clock runs on a few seconds at a time, as each abort and the one retry come in real
  // time: the request's bound, the retry's wait, the retry's bound, about a minute in all.
  const failed = page.getByRole('alert').filter({ hasText: 'Check your connection, then try again.' });
  let ran = 25_000;
  await expect(async () => {
    if (ran < 70_000) {
      await page.clock.runFor(5_000);
      ran += 5_000;
    }
    await expect(failed).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 30_000 });
  expect(ran).toBeLessThanOrEqual(70_000);
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
});
