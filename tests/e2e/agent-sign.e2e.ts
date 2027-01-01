// The sign on a tile whose agent is at work, driven by a real client's own token: the edge while it
// holds the card, and a tint each time it writes, never for the person's own edit. Still under
// reduced motion, and kept as a border in forced colours.
import type { Page } from '@playwright/test';
import {
  connectedClient,
  expect,
  expectAccessible,
  makePerson,
  makeWorkspace,
  REDIRECT,
  signIn,
  startAuthorization,
  test,
  THEMES,
} from './fixtures.ts';

const tile = (page: Page, title: string) =>
  page.getByRole('listitem').filter({ has: page.getByRole('button', { name: title, exact: true }) });

/** What each tint drew as it appeared. */
type Seen = { animation: string; shown: boolean };
const tints = (page: Page) => page.evaluate(() => (window as unknown as { tints: Seen[] }).tints);
const style = (page: Page, title: string, property: string) =>
  tile(page, title).evaluate((li, name) => getComputedStyle(li).getPropertyValue(name), property);

/** The channel a Realtime frame is for: `[join ref, ref, topic, event, payload]`. */
const topicOf = (payload: string | Buffer) => (JSON.parse(String(payload)) as unknown[])[2] as string;

/** The board of a person whose card a client of theirs may claim, with every tint it draws recorded. */
async function boardWithAgent(page: Page) {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Stargate Command');
  const made = await person.db.rpc('create_card', { ws: workspace, title: 'Dial from the DHD' }).single();
  if (made.error) throw made.error;
  const card = (made.data as { id: string }).id;
  await signIn(page, person);
  const clientId = await startAuthorization(page, 'Codex');
  await expect(page.getByText('1 workspace picked')).toBeVisible();
  await page.getByRole('button', { name: 'Authorize' }).click();
  await expect(page).toHaveURL(new RegExp(`^${REDIRECT}\\?code=`));
  const agent = await connectedClient(page, clientId);
  await page.addInitScript(() => {
    const seen: Seen[] = [];
    Object.assign(window, { tints: seen });
    new MutationObserver((changes) => {
      for (const node of changes.flatMap((c) => [...c.addedNodes]))
        if (node instanceof HTMLElement)
          for (const tint of node.matches('.agent-tint') ? [node] : node.querySelectorAll('.agent-tint')) {
            const { animationName, display } = getComputedStyle(tint);
            seen.push({ animation: animationName, shown: display !== 'none' });
          }
    }).observe(document, { childList: true, subtree: true });
  });
  // Rows reach the board only once its own channel is in. The notifications' channel may be first, and
  // so may a board channel already left: in development React mounts twice, and each mount joins.
  const joined = page
    .waitForEvent('websocket', (socket) => socket.url().includes('/realtime/'))
    .then((socket) => {
      const left = new Set<string>();
      socket.on('framesent', ({ payload }) => {
        if (String(payload).includes('phx_leave')) left.add(topicOf(payload));
      });
      return socket.waitForEvent('framereceived', {
        predicate: ({ payload }) => {
          if (!String(payload).includes('Subscribed to PostgreSQL')) return false;
          const topic = topicOf(payload);
          return topic.startsWith(`realtime:activity:${workspace}:`) && !left.has(topic);
        },
      });
    });
  await page.goto(`/w/${workspace}`);
  await expect(tile(page, 'Dial from the DHD')).toBeVisible();
  await joined;
  const claim = async () => expect((await agent.rpc('claim_card', { card })).error).toBeNull();
  const comment = async (body: string) =>
    expect((await agent.from('comments').insert({ card_id: card, workspace_id: workspace, body })).error).toBeNull();
  const rename = async (by: typeof agent, title: string) => {
    expect((await by.from('cards').update({ title }).eq('id', card)).error).toBeNull();
    await expect(tile(page, title)).toBeVisible();
  };
  return { person, agent, claim, comment, rename };
}

for (const theme of THEMES)
  test(`an agent's claim and writes tint its tile, the person's edit does not (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'no-preference' });
    const { person, agent, claim, comment, rename } = await boardWithAgent(page);
    expect(await style(page, 'Dial from the DHD', 'box-shadow')).not.toContain('5px 0px 0px 0px inset');
    expect(await tints(page)).toEqual([]);

    // Work starts: the edge, and one tint that comes and goes.
    await claim();
    const drawn = { animation: 'agent-tint', shown: true };
    await expect.poll(() => tints(page)).toEqual([drawn]);
    expect(await style(page, 'Dial from the DHD', 'box-shadow')).toContain('5px 0px 0px 0px inset');
    await expect(page.locator('.agent-tint')).toHaveCount(0);
    await expect(tile(page, 'Dial from the DHD').getByRole('button')).toHaveAccessibleDescription(/Codex is working/);
    await expectAccessible(page, `board, agent at work (${theme})`);

    // Within thirty seconds, its next write shows on the board and tints nothing.
    await rename(agent, 'Dial by hand');
    expect(await tints(page)).toHaveLength(1);

    // Past them, the person's own edit tints nothing, then the agent's comment does.
    await page.clock.setFixedTime(Date.now() + 60_000);
    await rename(person.db as typeof agent, 'Dial from the gate room');
    await page.waitForTimeout(300);
    expect(await tints(page)).toHaveLength(1);
    await comment('Seven chevrons locked.');
    await expect.poll(() => tints(page)).toEqual([drawn, drawn]);
  });

test('a tile moved while tinted carries on its tint, instead of starting it again', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const { claim } = await boardWithAgent(page);
  // How far the tint has got, frame by frame, with the column that shows it.
  await page.evaluate(() => {
    const progress: [string, number][] = [];
    Object.assign(window, { progress });
    const look = () => {
      const tint = document.querySelector('.agent-tint');
      const time = tint?.getAnimations()[0]?.currentTime;
      if (typeof time === 'number') progress.push([tint!.closest('section')!.querySelector('h2')!.textContent!, time]);
      requestAnimationFrame(look);
    };
    look();
  });
  await tile(page, 'Dial from the DHD').getByRole('button').focus();
  await claim();
  await expect(page.locator('.agent-tint')).toBeAttached();
  await page.waitForTimeout(700);
  // The person's own move, drawn at once.
  await page.keyboard.press('Alt+ArrowRight');
  await expect(page.locator('.agent-tint')).toHaveCount(0);
  const progress = await page.evaluate(() => (window as unknown as { progress: [string, number][] }).progress);
  const moved = progress.filter(([column]) => column !== progress[0]![0]).map(([, time]) => time);
  // An engine may hold it at 0 for a few frames as it is drawn; one started again would pass through 100 to 600.
  const running = moved.filter((time) => time > 100);
  expect(running.length).toBeGreaterThan(0);
  expect(Math.min(...running)).toBeGreaterThan(600);
});

test('under reduced motion the edge stays and nothing tints', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const { claim } = await boardWithAgent(page);
  await claim();
  await expect.poll(() => tints(page)).toEqual([{ animation: 'agent-tint', shown: false }]);
  expect(await style(page, 'Dial from the DHD', 'box-shadow')).toContain('5px 0px 0px 0px inset');
});

test('in forced colours the edge is a border, with no tint', async ({ page, browserName }) => {
  test.skip(browserName === 'webkit', 'WebKit has no forced colours.');
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'no-preference' });
  const { claim } = await boardWithAgent(page);
  const width = () => style(page, 'Dial from the DHD', 'border-left-width');
  const text = async () => (await page.getByRole('button', { name: 'Dial from the DHD' }).boundingBox())!.x;
  expect(await width()).toBe('1px');
  const before = await text();
  await claim();
  await expect.poll(width).toBe('5px');
  await expect.poll(() => tints(page)).toEqual([{ animation: 'agent-tint', shown: false }]);
  // The wider border takes its room from the padding, so the title does not move.
  expect(await text()).toBe(before);
});
