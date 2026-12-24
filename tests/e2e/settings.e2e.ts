// The pages around the board: a workspace's settings (renaming it), the account page and the
// connections list, each scanned by axe in both themes.
import { expect, expectAccessible, makePerson, makeWorkspace, signIn, test, THEMES } from './fixtures.ts';

test('an owner renames the workspace from its settings, and the board shows the new name', async ({ page }) => {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Marrow');
  await signIn(page, person);
  await page.goto(`/w/${workspace}/settings`);
  const name = page.getByRole('textbox', { name: 'Workspace name' });
  await expect(name).toHaveValue('Marrow');
  await name.fill('Marrow 2');
  await page.getByRole('button', { name: 'Rename' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Renamed to Marrow 2.' })).toBeAttached();
  await page.getByRole('link', { name: 'Back to the board' }).click();
  await expect(page.getByRole('heading', { name: 'Marrow 2', level: 1 })).toBeVisible();
});

for (const theme of THEMES) {
  test(`workspace settings, account and connections pass axe in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const person = await makePerson('max');
    const workspace = await makeWorkspace(person, 'Marrow');
    await signIn(page, person);

    await page.goto(`/w/${workspace}/settings`);
    await expect(page.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Marrow');
    await expectAccessible(page, `workspace settings (${theme})`);

    await page.goto('/account');
    await expect(page.getByText(`Signed in as ${person.email}.`)).toBeVisible();
    await expectAccessible(page, `account (${theme})`);

    await page.goto('/connections');
    await expect(page.getByText('No client authorized.')).toBeVisible();
    await expectAccessible(page, `connections (${theme})`);
  });
}
