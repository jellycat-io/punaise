// What a person gives an MCP client, on the consent page and in Connections: the permission to
// create workspaces is never ticked for them, may be given alone, and shows wherever it is held.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, column, ME, seed, WORKSPACE_ID } from './fake-backend.ts';
import { oauth } from './fake-supabase.ts';
import { CLIENT_ID, grantOf, held, mayCreate } from './fake-grants.ts';

const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { Consent } = await import('@/features/oauth/consent.tsx');
const { Connections } = await import('@/features/oauth/connections.tsx');
const { MeContext } = await import('@/app/me.ts');
const { keys } = await import('@/query/keys.ts');

const LAB = '00000000-0000-4000-8000-0000000000a2';
const DEFAULTS = ['read', 'comment', 'claim', 'manage_cards'];

function show(page: React.ReactNode) {
  const client = testQueryClient();
  render(
    <WithQuery client={client}>
      <MeContext value={ME.id}>{page}</MeContext>
    </WithQuery>,
  );
  return client;
}
const consent = () => show(<Consent authorizationId="an-authorization" />);
const creates = () => screen.findByRole('checkbox', { name: 'Create workspaces' });
const authorize = () => screen.getByRole('button', { name: 'Authorize' });

beforeEach(() => {
  seed([column('Backlog', 1)], []);
  held.grants = [];
  held.account = [];
  held.writes = [];
  oauth.decisions = [];
});

describe('the consent page', () => {
  test('neither permission over workspaces starts ticked, and leaving them gives neither', async () => {
    consent();
    expect(await creates()).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Manage the workspace' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Read' })).toBeChecked();
    await userEvent.setup().click(authorize());
    await waitFor(() => expect(oauth.decisions).toEqual(['approve']));
    expect(held.writes).toEqual([
      {
        fn: 'setClientGrants',
        args: [
          {
            clientId: CLIENT_ID,
            clientName: 'Claude Code',
            workspaceIds: [WORKSPACE_ID],
            actions: DEFAULTS,
            account: [],
          },
        ],
      },
    ]);
  });

  test('with no workspace the box starts unticked too, and ticking it is enough to authorize', async () => {
    backend.workspaces = [];
    consent();
    const box = await creates();
    await screen.findByText('You have no workspace yet. This client can open one if you allow it below.');
    expect(box).not.toBeChecked();
    expect(authorize()).toBeDisabled();
    expect(authorize()).toHaveAccessibleDescription('Tick the box to authorize, or create a workspace first.');
    expect(screen.queryByRole('group', { name: 'Actions' })).toBeNull();

    const user = userEvent.setup();
    await user.click(box);
    await user.click(authorize());
    await waitFor(() => expect(oauth.decisions).toEqual(['approve']));
    expect(held.writes[0]?.args).toEqual([
      expect.objectContaining({ workspaceIds: [], account: ['create_workspaces'] }),
    ]);
  });

  test('a workspace picked still needs an action, whether or not the client may create others', async () => {
    consent();
    const user = userEvent.setup();
    await user.click(await creates());
    for (const name of ['Read', 'Comment', 'Claim cards', 'Manage cards'])
      await user.click(screen.getByRole('checkbox', { name }));
    expect(authorize()).toBeDisabled();
  });

  test.each([
    ['one workspace', [grantOf(['read'])], []],
    ['several', [grantOf(['read']), grantOf(['read'], LAB, 'Lab')], []],
    ['none, only the account', [], [mayCreate]],
  ])('a client that already holds access to %s is said to, in the same words', async (_, grants, account) => {
    held.grants = grants;
    held.account = account;
    consent();
    expect(await screen.findByText(/^This client already has access\. Authorizing replaces it/)).toBeInTheDocument();
  });

  test('a client met for the first time has no such notice', async () => {
    held.grants = [{ ...grantOf(['read']), client_id: '00000000-0000-4000-8000-0000000000c2' }];
    consent();
    await creates();
    expect(screen.queryByText(/already has access/)).toBeNull();
  });

  test('nothing can be authorized until the workspaces and the access held are read', async () => {
    held.grants = [grantOf(['read'])];
    backend.failWorkspaces = true;
    consent();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('button', { name: 'Authorize' })).toBeNull();
    backend.failWorkspaces = false;
    await userEvent.setup().click(retry);
    expect(await creates()).not.toBeChecked();
    expect(screen.getByText(/^This client already has access/)).toBeInTheDocument();
  });
});

describe('Connections', () => {
  test('a client that holds only the account permission is listed, and can be changed', async () => {
    held.account = [mayCreate];
    show(<Connections />);
    const card = await screen.findByRole('region', { name: /Claude Code/ });
    expect(within(card).getByText('Your account')).toBeInTheDocument();
    expect(within(card).getByText('Create workspaces')).toBeInTheDocument();
    expect(screen.queryByText('No client authorized.')).toBeNull();

    const user = userEvent.setup();
    await user.click(within(card).getByRole('button', { name: /^Change access/ }));
    const box = await creates();
    expect(box).toBeChecked();
    await waitFor(() => expect(box).toHaveFocus());
    await user.click(box);
    expect(screen.getByText('Tick at least one box, or revoke the client.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Save/ })).toBeDisabled();
  });

  test('saving sends the account permission with the workspaces', async () => {
    held.grants = [grantOf(['read'])];
    show(<Connections />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Change access/ }));
    const box = await creates();
    expect(box).not.toBeChecked();
    await user.click(box);
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(held.writes).toHaveLength(1));
    expect(held.writes[0]).toEqual({
      fn: 'editClientGrants',
      args: [CLIENT_ID, [{ workspaceId: WORKSPACE_ID, actions: ['read'] }], ['create_workspaces']],
    });
  });

  test('a workspace the client opens while its access is being changed keeps its access', async () => {
    held.grants = [grantOf(['read'])];
    held.account = [mayCreate];
    const client = show(<Connections />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: /^Change access/ }));
    await creates();
    await user.click(screen.getByRole('checkbox', { name: 'Comment' }));

    backend.workspaces.push({ ...backend.workspaces[0]!, id: LAB, name: 'Lab' });
    held.grants.push(grantOf(['read', 'create'], LAB, 'Lab'));
    await act(async () => {
      await client.refetchQueries({ queryKey: keys.workspaces(ME.id) });
      await client.refetchQueries({ queryKey: keys.connections(ME.id) });
    });
    await screen.findByRole('group', { name: 'Lab' });
    await user.click(screen.getByRole('button', { name: /^Save/ }));
    await waitFor(() => expect(held.writes).toHaveLength(1));
    expect(held.writes[0]?.args[1]).toEqual([
      { workspaceId: WORKSPACE_ID, actions: ['read', 'comment'] },
      { workspaceId: LAB, actions: ['read', 'create'] },
    ]);
  });
});
