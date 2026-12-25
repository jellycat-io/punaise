// The OAuth consent page an MCP client sends its user to: reached from Supabase's /authorize,
// it names the client as a claim, takes the workspaces and actions picked, and returns to the
// client with a code; the grant holds exactly what was picked. It passes axe in both themes.
import {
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

test('a person picks a workspace and actions, authorizes, and the client gets a code and only that grant', async ({
  page,
}) => {
  const person = await makePerson('max');
  const marrow = await makeWorkspace(person, 'Marrow');
  await makeWorkspace(person, 'Secret');
  await signIn(page, person);
  const clientId = await startAuthorization(page, 'E2E Claude Code');

  await expect(page.getByRole('heading', { name: 'Authorize an MCP client' })).toBeVisible();
  await expect(page.getByText(/A client that calls itself E2E Claude Code is asking for access/)).toBeVisible();
  const authorize = page.getByRole('button', { name: 'Authorize' });
  const workspaces = page.getByRole('combobox', { name: 'Workspaces' });
  await workspaces.click();
  await page.getByRole('option', { name: 'Marrow' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByText('1 workspace picked')).toBeVisible();
  await authorize.click();

  await expect(page).toHaveURL(new RegExp(`^${REDIRECT}\\?code=[^&]+&state=e2e`));
  const { data: grants, error } = await person.db
    .from('mcp_grants')
    .select('workspace_id, actions')
    .eq('client_id', clientId);
  expect(error).toBeNull();
  expect(grants?.map((g) => g.workspace_id)).toEqual([marrow]);
  expect(grants?.[0]?.actions.length).toBeGreaterThan(0);
});

for (const theme of THEMES) {
  test(`the consent page passes axe in the ${theme} theme`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme });
    const person = await makePerson('max');
    await makeWorkspace(person, 'Marrow');
    await signIn(page, person);
    await startAuthorization(page, 'E2E Codex');
    await expect(page.getByRole('combobox', { name: 'Workspaces' })).toBeVisible();
    await expectAccessible(page, `consent (${theme})`);
  });
}

test("an authorization unknown or someone else's reads as an address that leads nowhere", async ({ page }) => {
  await signIn(page, await makePerson('max'));
  await page.goto(`/oauth/consent?authorization_id=${crypto.randomUUID()}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
});

test('a lookup the server cannot answer now is a failed load, with Try again', async ({ page }) => {
  await signIn(page, await makePerson('max'));
  await page.route(/\/auth\/v1\/oauth\/authorizations\//, (route) =>
    route.fulfill({
      status: 429,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'over_request_rate_limit', msg: 'Request rate limit reached' }),
    }),
  );
  await page.goto(`/oauth/consent?authorization_id=${crypto.randomUUID()}`);
  await expect(page.getByRole('heading', { level: 1, name: 'This page did not load' })).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
});

test("someone else's authorization, or one already decided, reads as an address that leads nowhere", async ({
  browser,
}) => {
  const owner = await browser.newContext();
  const page = await owner.newPage();
  await signIn(page, await makePerson('ada'));
  await startAuthorization(page, 'Claude Code');
  const consent = page.url();
  await expect(page.getByRole('button', { name: 'Deny' })).toBeVisible();

  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage, await makePerson('max'));
  await otherPage.goto(consent);
  await expect(otherPage.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await other.close();

  await page.getByRole('button', { name: 'Deny' }).click();
  await expect(page.getByText('client callback')).toBeVisible();
  await page.goto(consent);
  await expect(page.getByRole('heading', { level: 1, name: 'Page not found' })).toBeVisible();
  await owner.close();
});
