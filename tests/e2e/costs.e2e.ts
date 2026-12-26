// A card's cost, end to end: the person ticks "Report token usage" on the consent page, their client
// claims a card and reports, the card and the Milestones sheet show what it cost at least, and the
// Account page deletes the counts. Costs that cannot be read say so in both sheets. Each page passes axe on a desktop and at 375 px, in both themes.
import {
  connectedClient,
  expect,
  expectAccessible,
  expectNoSidewaysScroll,
  makePerson,
  makeWorkspace,
  REDIRECT,
  signIn,
  startAuthorization,
  test,
  THEMES,
} from './fixtures.ts';

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 375, height: 812 };

for (const theme of THEMES) {
  test(`a card shows what it cost, until its counts are deleted, in the ${theme} theme`, async ({ page }) => {
    // Eight axe scans in one flow.
    test.slow();
    await page.emulateMedia({ colorScheme: theme });
    await page.setViewportSize(DESKTOP);
    const both = async (label: string) => {
      for (const size of [PHONE, DESKTOP]) {
        await page.setViewportSize(size);
        await expectNoSidewaysScroll(page);
        await expectAccessible(page, `${label} (${theme}, ${size.width})`);
      }
    };

    const person = await makePerson('max');
    const workspace = await makeWorkspace(person, 'Stargate Command');
    const columns = await person.db.from('columns').select('id').eq('workspace_id', workspace).order('position');
    const milestone = await person.db
      .from('milestones')
      .insert({ workspace_id: workspace, name: 'Abydos', position: 1 })
      .select('id')
      .single();
    const cards = await person.db
      .from('cards')
      .insert(
        ['Lock chevron 7', 'Dial from the DHD'].map((title, i) => ({
          workspace_id: workspace,
          column_id: columns.data![0]!.id as string,
          milestone_id: milestone.data!.id as string,
          title,
          position: i + 1,
        })),
      )
      .select('id, position')
      .order('position');
    expect(cards.error).toBeNull();
    const [measured, other] = cards.data!.map((c) => c.id as string);
    await signIn(page, person);

    // Unticked until the person ticks it.
    const clientId = await startAuthorization(page, 'E2E Claude Code');
    // The person's only workspace comes picked.
    await expect(page.getByText('1 workspace picked')).toBeVisible();
    const box = page.getByRole('checkbox', { name: 'Report token usage' });
    await expect(box).not.toBeChecked();
    await box.click();
    await expect(box).toBeChecked();
    await both('consent');
    await page.getByRole('button', { name: 'Authorize' }).click();
    await expect(page).toHaveURL(new RegExp(`^${REDIRECT}\\?code=`));
    const agent = await connectedClient(page, clientId);

    // Nothing measured yet: no cost anywhere.
    await page.goto(`/w/${workspace}/c/${measured}`);
    await expect(page.getByRole('heading', { name: 'Dependencies' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cost' })).toHaveCount(0);

    const claim = await agent.rpc('claim_card', { card: measured }).single();
    expect(claim.error).toBeNull();
    const counts = { cache_write_5m: 0, cache_write_1h: 402_000, cache_read: 18_600_000 };
    const report = await agent.rpc('report_usage', {
      claim: (claim.data as { id: string }).id,
      usage: [
        { model: 'claude-opus-5-6', input: 3120, output: 118_400, ...counts },
        { model: 'claude-nova-6', input: 900, output: 12_600, ...counts },
      ],
    });
    expect([report.error, report.data]).toEqual([null, { stored: true }]);

    await page.reload();
    const cost = page.getByRole('region', { name: 'Cost' });
    await expect(cost.getByText('At least $9.31 so far')).toBeVisible();
    await expect(cost.getByText('Still running. Last count just now.')).toBeVisible();
    await cost.getByRole('button', { name: 'Tokens by model' }).press('Enter');
    await expect(cost.getByRole('group', { name: 'Opus 5.6' })).toContainText('18.6M');
    await expect(cost.getByRole('group', { name: 'claude-nova-6' })).toContainText('No price');
    await both('card');

    await page.goto(`/w/${workspace}/c/${other}`);
    await expect(cost.getByText('Not measured')).toBeVisible();

    await page.goto(`/w/${workspace}`);
    await page.getByRole('button', { name: /^Milestones/ }).click();
    const board = page.getByRole('region', { name: 'Cost · whole board' });
    await expect(board).toContainText('At least $9.31');
    await expect(board).toContainText('1 of 2 cards measured');
    await both('milestones');

    await page.goto('/account');
    await page.getByRole('button', { name: 'Delete my counts' }).click();
    const ask = page.getByRole('alertdialog', { name: 'Delete your token counts?' });
    await both('delete counts');
    await ask.getByRole('button', { name: 'Delete my counts' }).click();
    await expect(page.getByRole('heading', { name: 'Your token counts' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Account', exact: true })).toBeFocused();
    await page.goto(`/w/${workspace}/c/${measured}`);
    await expect(page.getByRole('heading', { name: 'Dependencies' })).toBeVisible();
    await expect(cost).toHaveCount(0);
  });
}

for (const theme of THEMES) {
  test(`costs that cannot be read say so, and come back on a retry, in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const person = await makePerson('max');
    const workspace = await makeWorkspace(person, 'Stargate Command');
    const column = await person.db.from('columns').select('id').eq('workspace_id', workspace).limit(1).single();
    const card = await person.db
      .from('cards')
      .insert({ workspace_id: workspace, column_id: column.data!.id as string, title: 'Lock chevron 7', position: 1 })
      .select('id')
      .single();
    expect(card.error).toBeNull();
    let broken = true;
    await page.route(/\/rest\/v1\/rpc\/card_costs/, (route) =>
      broken ? route.fulfill({ status: 500, json: { message: 'broken' } }) : route.fallback(),
    );
    await signIn(page, person);
    const both = async (label: string) => {
      for (const size of [PHONE, DESKTOP]) {
        await page.setViewportSize(size);
        await expectNoSidewaysScroll(page);
        await expectAccessible(page, `${label} (${theme}, ${size.width})`);
      }
    };

    await page.goto(`/w/${workspace}/c/${card.data!.id as string}`);
    const cost = page.getByRole('region', { name: 'Cost' });
    await expect(cost.getByText('Costs, if any, could not load.')).toBeVisible();
    await expect(cost.getByRole('alert')).toHaveCount(0);
    await both('card, costs unread');
    const again = cost.getByRole('button', { name: 'Try again' });
    await again.press('Enter');
    await expect(cost.getByRole('alert')).toHaveText('Costs, if any, could not load.');
    await expect(again).toBeFocused();

    // Nothing is measured here: the section goes once a read works, and focus goes to the title.
    broken = false;
    await again.press('Enter');
    await expect(cost).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Lock chevron 7' })).toBeFocused();

    broken = true;
    await page.goto(`/w/${workspace}`);
    await page.getByRole('button', { name: /^Milestones/ }).click();
    const sheet = page.getByRole('dialog', { name: 'Milestones' });
    await expect(sheet.getByText('Costs, if any, could not load.')).toBeVisible();
    await both('milestones, costs unread');
    broken = false;
    await sheet.getByRole('button', { name: 'Try again' }).press('Enter');
    await expect(sheet.getByText('Costs, if any, could not load.')).toHaveCount(0);
    await expect(sheet.getByRole('heading', { name: 'Milestones', exact: true })).toBeFocused();
  });
}
