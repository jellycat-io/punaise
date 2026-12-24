// What only a real page load runs (src/main.tsx): an old `/fr` link to an app page moves to its
// unprefixed address and shows it in French for the visit.
import { expect, makePerson, makeWorkspace, signIn, test } from './fixtures.ts';

test('an old /fr/w/... link opens /w/... in French, in place of itself', async ({ page }) => {
  const person = await makePerson('max');
  const workspace = await makeWorkspace(person, 'Marrow');
  await signIn(page, person);
  await page.goto(`/fr/w/${workspace}`);
  await expect(page).toHaveURL(new RegExp(`/w/${workspace}$`));
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
  await expect(page.getByRole('heading', { name: 'Marrow', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cartes archivées' })).toBeVisible();
  await page.goBack();
  await expect(page).not.toHaveURL(/\/fr\/w\//);
});
