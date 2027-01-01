// A client that may create workspaces, from the consent page to the boards it opens: the permission
// is ticked by the person, what the client does shows at once in the pages they have open, and
// each screen passes axe in both themes and fits 320 px.
import type { Page } from '@playwright/test';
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

const creates = (page: Page) => page.getByRole('checkbox', { name: 'Create workspaces' });

/** Ticks what the consent page needs, authorizes, and gives back the client's own connection. */
async function authorize(page: Page, clientId: string) {
  await creates(page).click();
  await page.getByRole('button', { name: 'Authorize' }).click();
  await expect(page).toHaveURL(new RegExp(`^${REDIRECT}\\?code=`));
  return connectedClient(page, clientId);
}

for (const theme of THEMES) {
  test(`a client opens a person’s first workspace, and their open page goes to it (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const person = await makePerson('max');
    await signIn(page, person);
    const clientId = await startAuthorization(page, 'Claude Code');
    await expect(page.getByText(/^You have no workspace yet/)).toBeVisible();
    await expect(creates(page)).not.toBeChecked();
    await expect(page.getByRole('button', { name: 'Authorize' })).toBeDisabled();
    await expectAccessible(page, `consent with no workspace (${theme})`);
    const client = await authorize(page, clientId);

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'No workspace yet.' })).toBeVisible();
    const made = await client.rpc('create_workspace', { name: 'Shader lab', repository: 'max/shader-lab' });
    expect(made.error).toBeNull();
    await expect(page.getByRole('heading', { name: 'Shader lab', level: 1 })).toBeVisible();
  });

  test(`what a client opens and renames shows in the pages already open (${theme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const person = await makePerson('max');
    await makeWorkspace(person, 'Marrow');
    await signIn(page, person);
    const client = await authorize(page, await startAuthorization(page, 'Claude Code'));

    await page.goto('/connections');
    const card = page.getByRole('region', { name: /Claude Code/ });
    await expect(card.getByText('Create workspaces')).toBeVisible();
    await expectAccessible(page, `connections with the account permission (${theme})`);
    const made = await client.rpc('create_workspace', { name: 'Lab' });
    expect(made.error).toBeNull();
    const [lab] = made.data as { id: string }[];
    const sidebar = page.getByRole('navigation').getByRole('link', { name: 'Lab' });
    await expect(sidebar).toBeVisible();
    await expect(card.getByText('Lab')).toBeVisible();

    await card.getByRole('button', { name: /^Change access/ }).click();
    await expect(creates(page)).toBeFocused();
    await expectAccessible(page, `change access with the account permission (${theme})`);
    const boxes = page.getByRole('group', { name: 'Lab' });
    await expect(boxes.getByRole('checkbox', { name: 'Manage the workspace' })).toBeChecked();
    await expect(boxes.getByRole('checkbox', { name: 'Report token usage' })).not.toBeChecked();
    await boxes.getByRole('checkbox', { name: 'Claim cards' }).click();
    await page.getByRole('button', { name: /^Save/ }).click();
    await expect(card.getByRole('button', { name: /^Change access/ })).toBeVisible();
    const row = card.getByRole('listitem').filter({ hasText: 'Lab' });
    await expect(row.getByText('Manage the workspace')).toBeVisible();
    await expect(row.getByText('Claim cards')).toBeHidden();

    await page.goto(`/w/${lab!.id}/settings`);
    const history = page.getByRole('region', { name: 'History' });
    await expect(history.getByRole('listitem')).toHaveCount(1);
    const renamed = await client.from('workspaces').update({ name: 'Shader lab' }).eq('id', lab!.id);
    expect(renamed.error).toBeNull();
    await expect(history.getByRole('listitem').first()).toContainText('renamed it from Lab to Shader lab');
    await expect(history.getByRole('listitem').first()).toContainText('via Claude Code');
    await expect(page.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Shader lab');
    await expectAccessible(page, `workspace settings with a history (${theme})`);
    await page.setViewportSize({ width: 320, height: 720 });
    await expectNoSidewaysScroll(page);

    // Another client starts from nothing: its page comes whole, with no notice of an access to replace.
    await startAuthorization(page, 'Codex');
    await expect(creates(page)).not.toBeChecked();
    await expect(page.getByText(/already has access/)).toBeHidden();
    await expectNoSidewaysScroll(page);
  });
}
