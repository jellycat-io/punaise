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

test('a session whose refresh never answers stops loading and asks to sign in', async ({ page }) => {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Marrow');
  // The token ran out while the machine slept; the refresh it asks for is lost.
  await signIn(page, { ...person, session: { ...person.session, expires_at: 1 } });
  await page.route(/\/auth\/v1\/token/, () => {});
  await page.clock.install();
  await page.goto(`/w/${workspace}`);
  // Waiting on the session, the page shows nothing at all; once the refresh fails, the session
  // reads as none and the sign-in page shows.
  await expect(page.getByRole('main')).toBeEmpty();
  const signInPage = page.getByRole('heading', { name: 'Sign in to Punaise' });
  await expect(async () => {
    await page.clock.runFor(5_000);
    await expect(signInPage).toBeVisible({ timeout: 200 });
  }).toPass({ timeout: 30_000 });
});
