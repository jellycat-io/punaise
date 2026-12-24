// Focus back where it was when a dialog the app opens on a click closes, by Cancel or by Escape,
// in every engine. Safari and Firefox on macOS give a clicked button no focus (so does Playwright's
// WebKit), so these dialogs name the button that opened them instead of trusting the focus they found.
import type { Locator, Page } from '@playwright/test';
import * as board from '../../src/db/board.ts';
import { expect, makePerson, makeWorkspace, signIn, test, type Person } from './fixtures.ts';

async function setUp(page: Page): Promise<{ person: Person; workspace: string }> {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Marrow');
  await signIn(page, person);
  return { person, workspace };
}

/** Opens a dialog by a mouse click on `opener`, closes it both ways, and checks focus each time. */
async function closesBackTo(
  page: Page,
  opener: Locator,
  role: 'dialog' | 'alertdialog',
  name: string,
  cancel = 'Cancel',
) {
  for (const close of ['cancel', 'escape'] as const) {
    await opener.click();
    const dialog = page.getByRole(role, { name });
    await expect(dialog).toBeVisible();
    if (close === 'cancel') await dialog.getByRole('button', { name: cancel, exact: true }).click();
    else await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(opener, `focus after ${close}`).toBeFocused();
  }
}

test('the delete card dialog gives focus back to Delete card', async ({ page }) => {
  const { person, workspace } = await setUp(page);
  await board.createCard(person.db as board.Db, { workspaceId: workspace, title: 'Fix login' });
  await page.goto(`/w/${workspace}`);
  await page.getByRole('button', { name: 'Fix login', exact: true }).click();
  const sheet = page.getByRole('dialog', { name: 'Fix login' });
  await expect(sheet).toBeVisible();
  await closesBackTo(page, sheet.getByRole('button', { name: 'Delete card' }), 'alertdialog', 'Delete “Fix login”?');
});

test('the milestone conversion dialog gives focus back to Convert', async ({ page }) => {
  const { person, workspace } = await setUp(page);
  for (const name of ['M1', 'M2']) await board.createLabel(person.db as board.Db, workspace, { name, color: 'blue' });
  await page.goto(`/w/${workspace}`);
  await page.getByRole('button', { name: 'Milestones' }).click();
  await expect(page.getByRole('dialog', { name: 'Milestones' })).toBeVisible();
  await closesBackTo(page, page.getByRole('button', { name: 'Convert…' }), 'dialog', 'Convert labels to milestones');
});

test('the delete label dialog gives focus back to the label’s Delete', async ({ page }) => {
  const { person, workspace } = await setUp(page);
  await board.createLabel(person.db as board.Db, workspace, { name: 'bug', color: 'red' });
  await page.goto(`/w/${workspace}/settings`);
  await closesBackTo(page, page.getByRole('button', { name: 'Delete bug' }), 'alertdialog', 'Delete the label bug?');
});

test('the delete workspace dialog gives focus back to Delete workspace', async ({ page }) => {
  const { workspace } = await setUp(page);
  await page.goto(`/w/${workspace}/settings`);
  await closesBackTo(page, page.getByRole('button', { name: 'Delete workspace' }), 'alertdialog', 'Delete Marrow?');
});
