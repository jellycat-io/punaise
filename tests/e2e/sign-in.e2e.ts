// Signing in by magic link through the local mail catcher (Mailpit), as a person does: ask for
// the link, open it from the email, land signed in on `/`, whose empty state offers a workspace. The sign-in page passes axe in both themes.
import { expect, expectAccessible, emailFor, MAILPIT_URL, test, THEMES } from './fixtures.ts';

type MailpitList = { messages: { ID: string; To: { Address: string }[] }[] };

/** The sign-in link in the newest email to `to`, once it has arrived. */
async function magicLinkFor(to: string): Promise<string> {
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const list = (await (
          await fetch(`${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(`to:${to}`)}`)
        ).json()) as MailpitList;
        id = list.messages[0]?.ID;
        return id;
      },
      { timeout: 15_000 },
    )
    .toBeTruthy();
  const message = (await (await fetch(`${MAILPIT_URL}/api/v1/message/${id}`)).json()) as { Text: string };
  const link = /https?:\/\/\S+\/auth\/v1\/verify\?\S+/.exec(message.Text)?.[0];
  if (!link) throw new Error(`no sign-in link in the email to ${to}`);
  return link.replace(/[)\]>]+$/, '');
}

for (const theme of THEMES) {
  test(`the sign-in page in the ${theme} theme passes axe`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    await page.goto('/sign-in');
    await expect(page.getByRole('heading', { name: 'Sign in to Punaise' })).toBeVisible();
    await expectAccessible(page, `/sign-in (${theme})`);
  });
}

test('a magic link from the email signs the person in and opens `/`', async ({ page }) => {
  const email = emailFor('magic');
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Check your inbox for the link.' })).toBeVisible();

  await page.goto(await magicLinkFor(email));
  // A new account has no workspace: `/` offers to create one, inside the signed-in shell.
  await expect(page.getByRole('heading', { name: 'No workspace yet.' })).toBeVisible();
  await expect(page).toHaveURL(/127\.0\.0\.1:5199\/(\?.*)?$/);
  const create = page.getByRole('button', { name: 'Create workspace' });
  await expectAccessible(page, 'empty home');
  // Its dialog, closed by Escape, gives focus back to the button that opened it.
  await create.click();
  await expect(page.getByRole('dialog', { name: 'New workspace' })).toBeVisible();
  await expectAccessible(page, 'new workspace dialog');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(create).toBeFocused();
});
