// Live updates: a change in one tab shows in another; a dropped socket says so (AA in both themes)
// and, once back, the board catches up with what changed meanwhile, a workspace gone included. A
// board left and come back to catches up too, without a reload.
import type { Page, WebSocketRoute } from '@playwright/test';
import { expect, expectAccessible, makePerson, makeWorkspace, signIn, test, THEMES, type Person } from './fixtures.ts';

const column = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) });
const PAUSED = 'Live updates paused. Reconnecting…';

/** Routes a page's Realtime socket through the test, which can drop it and refuse reconnects. */
async function cuttable(page: Page) {
  let current: WebSocketRoute | null = null;
  let refused = false;
  await page.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    if (refused) return void ws.close();
    current = ws;
    ws.connectToServer();
  });
  return {
    drop: async () => {
      refused = true;
      await current?.close();
    },
    restore: () => {
      refused = false;
    },
  };
}

/** Pins a card in the workspace's Backlog through the API, as another client would. */
async function pin(person: Person, workspace: string, title: string) {
  const { data, error } = await person.db
    .from('columns')
    .select('id')
    .eq('workspace_id', workspace)
    .eq('name', 'Backlog')
    .single();
  if (error) throw error;
  const made = await person.db
    .from('cards')
    .insert({ workspace_id: workspace, column_id: (data as { id: string }).id, title });
  if (made.error) throw made.error;
}

/** Opens a workspace's board from the sidebar, in the page as it is: no reload. */
async function openBoard(page: Page, name: string) {
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
}

for (const theme of THEMES) {
  test(`a change shows in another tab, and a dropped socket pauses, says so and catches up (${theme})`, async ({
    browser,
  }) => {
    const person = await makePerson('max');
    const workspace = await makeWorkspace(person, 'Marrow');
    const context = await browser.newContext({ colorScheme: theme });
    const here = await context.newPage();
    const there = await context.newPage();
    await signIn(here, person);
    await signIn(there, person);
    const socket = await cuttable(there);
    for (const page of [here, there]) {
      await page.goto(`/w/${workspace}`);
      await expect(page.getByRole('heading', { name: 'Marrow', level: 1 })).toBeVisible();
    }

    // Live: a card pinned here appears there.
    const { data: backlog } = await person.db
      .from('columns')
      .select('id')
      .eq('workspace_id', workspace)
      .eq('name', 'Backlog')
      .single();
    await column(here, 'Backlog')
      .getByRole('button', { name: /^Add a card/ })
      .click();
    await here.getByRole('textbox', { name: 'New card in Backlog' }).fill('Fix login');
    await here.keyboard.press('Enter');
    await expect(column(there, 'Backlog').getByRole('listitem')).toHaveText(['Fix login']);

    // Dropped: the line says so, in a status region, and passes axe.
    await socket.drop();
    await expect(there.getByRole('status').filter({ hasText: PAUSED })).toBeVisible({ timeout: 20_000 });
    await expectAccessible(there, `live updates paused (${theme})`);

    // A card added while the socket is down sends no row there.
    const { error } = await person.db
      .from('cards')
      .insert({ workspace_id: workspace, column_id: (backlog as { id: string }).id, title: 'Write docs' });
    expect(error).toBeNull();

    // Back: the line goes, the return is said, and the board has caught up.
    socket.restore();
    await expect(there.getByText(PAUSED)).toBeHidden({ timeout: 20_000 });
    await expect(there.getByText('Live updates are back.')).toBeAttached();
    await expect(column(there, 'Backlog').getByRole('listitem')).toHaveText(['Fix login', 'Write docs']);
    await context.close();
  });
}

for (const dropped of [false, true])
  test(`a board come back to shows what changed meanwhile${dropped ? ', when it was left before its catch-up' : ''}`, async ({
    page,
    context,
  }) => {
    const person = await makePerson('max');
    const first = await makeWorkspace(person, 'Stargate');
    await makeWorkspace(person, 'Atlantis');
    await pin(person, first, 'Fix login');
    await signIn(page, person);
    const socket = await cuttable(page);
    const elsewhere = await context.newPage();
    for (const tab of [page, elsewhere]) {
      await tab.goto(`/w/${first}`);
      await expect(column(tab, 'Backlog').getByRole('listitem')).toHaveText(['Fix login']);
    }

    if (dropped) {
      await socket.drop();
      await expect(page.getByRole('status').filter({ hasText: PAUSED })).toBeVisible({ timeout: 20_000 });
      await pin(person, first, 'Ship it');
      await openBoard(page, 'Atlantis');
      socket.restore();
      await expect(page.getByText(PAUSED)).toBeHidden({ timeout: 20_000 });
    } else {
      await openBoard(page, 'Atlantis');
      await pin(person, first, 'Ship it');
    }

    // Sent to those who listened, so its row is not still on its way as the board comes back.
    await expect(column(elsewhere, 'Backlog').getByRole('listitem')).toHaveText(['Fix login', 'Ship it']);
    await openBoard(page, 'Stargate');
    await expect(column(page, 'Backlog').getByRole('listitem')).toHaveText(['Fix login', 'Ship it']);
  });

test('a workspace that went while a card was open says the workspace went, not the card', async ({ page }) => {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Marrow');
  const made = await person.db.rpc('create_card', { ws: workspace, title: 'Fix login' }).single();
  if (made.error) throw made.error;
  const cardId = (made.data as { id: string }).id;
  await signIn(page, person);
  const socket = await cuttable(page);
  await page.goto(`/w/${workspace}/c/${cardId}`);
  await expect(page.getByRole('dialog', { name: 'Fix login' })).toBeVisible();

  // The catch-up reads the card first: the board's read waits until the card's has answered.
  let catchingUp = false;
  const cardRead = Promise.withResolvers<void>();
  page.on('response', (response) => {
    if (catchingUp && response.url().includes('/rest/v1/cards?') && response.url().includes(`id=eq.${cardId}`))
      cardRead.resolve();
  });
  await page.route(/\/rest\/v1\/workspaces\?/, async (route) => {
    if (catchingUp && route.request().method() === 'GET') await cardRead.promise;
    await route.continue();
  });
  catchingUp = true;
  const gone = await person.db.from('workspaces').delete().eq('id', workspace).select();
  if (gone.error) throw gone.error;
  await socket.drop();
  socket.restore();

  const toasts = page.getByRole('region', { name: /Notifications/ });
  await expect(toasts.getByText('That workspace was deleted, or you are no longer a member.')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(/\/$/);
  await expect(toasts.getByText('That card was deleted, or you can no longer see it.')).toHaveCount(0);
});
