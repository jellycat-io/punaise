// A signed-in `/`: it replaces itself with the last workspace opened, else the first, and an
// account with none sees the empty state and its Create workspace dialog.
import { describe, expect, test } from 'bun:test';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, ME, WORKSPACE_ID } from './fake-backend.ts';
import { testQueryClient } from './query-client.ts';
import type { Workspace } from '@/db/board.ts';

const { WithQuery } = await import('./query.tsx');
const { Home } = await import('@/features/workspaces/home.tsx');
const { MeContext } = await import('@/app/me.ts');
const { keys } = await import('@/query/keys.ts');
const { rememberWorkspace } = await import('@/app/last-workspace.ts');

const SIDE = '00000000-0000-4000-8000-0000000000a2';
const workspace = (id: string, name: string): Workspace => ({
  id,
  name,
  created_by: ME.id,
  created_at: '2026-12-24T10:00:00.000Z',
  repository: null,
  client_id: null,
  client_name: null,
});

function renderHome(workspaces: Workspace[], forwarded: string[] = [], client = testQueryClient()) {
  backend.workspaces = workspaces;
  render(
    <WithQuery client={client}>
      <MeContext value={ME.id}>
        <Home userId={ME.id} onForward={(id) => forwarded.push(id)} />
      </MeContext>
    </WithQuery>,
  );
}

describe('signed-in home', () => {
  test('`/` replaces itself with the workspace opened last', async () => {
    rememberWorkspace(ME.id, SIDE);
    const before = history.length;
    const forwarded: string[] = [];
    renderHome([workspace(WORKSPACE_ID, 'Marrow'), workspace(SIDE, 'Side')], forwarded);
    await waitFor(() => expect(location.pathname).toBe(`/w/${SIDE}`));
    expect(history.length).toBe(before);
    expect(forwarded).toEqual([SIDE]);
  });

  test('with none remembered, or one since lost, `/` opens the first workspace', async () => {
    rememberWorkspace(ME.id, '00000000-0000-4000-8000-0000000000ff');
    renderHome([workspace(WORKSPACE_ID, 'Marrow'), workspace(SIDE, 'Side')]);
    await waitFor(() => expect(location.pathname).toBe(`/w/${WORKSPACE_ID}`));
  });

  test('with no workspace, the empty state offers Create workspace in a dialog that Escape closes', async () => {
    const user = userEvent.setup();
    renderHome([]);
    expect(await screen.findByRole('heading', { name: 'No workspace yet.' })).toBeInTheDocument();
    expect(location.pathname).toBe('/');
    const create = screen.getByRole('button', { name: 'Create workspace' });
    await user.click(create);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  test('`/` never opens a workspace from a cached list that a fresh load drops', async () => {
    rememberWorkspace(ME.id, SIDE);
    const client = testQueryClient();
    // Cached from before: Side has gone since, deleted in another tab.
    client.setQueryData(keys.workspaces(ME.id), [workspace(WORKSPACE_ID, 'Marrow'), workspace(SIDE, 'Side')]);
    const forwarded: string[] = [];
    renderHome([workspace(WORKSPACE_ID, 'Marrow')], forwarded, client);
    await waitFor(() => expect(location.pathname).toBe(`/w/${WORKSPACE_ID}`));
    expect(forwarded).toEqual([WORKSPACE_ID]);
  });

  test('a workspace that appears while another is being named waits for the dialog to close', async () => {
    const user = userEvent.setup();
    const client = testQueryClient();
    renderHome([], [], client);
    await user.click(await screen.findByRole('button', { name: 'Create workspace' }));
    await user.type(await screen.findByRole('textbox', { name: 'Name' }), 'Mine');
    backend.workspaces = [workspace(WORKSPACE_ID, 'By an agent')];
    await act(() => client.refetchQueries({ queryKey: keys.workspaces(ME.id) }));
    expect(location.pathname).toBe('/');
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Mine');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(location.pathname).toBe(`/w/${WORKSPACE_ID}`));
  });
});
