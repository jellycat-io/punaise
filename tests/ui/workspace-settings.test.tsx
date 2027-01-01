// The workspace's settings page: once loaded, a refetch that fails keeps the page and the forms on
// it, text typed included; only a page with nothing loaded says the load failed. Its history says who
// created the workspace and who changed its name or repository, and through which client.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, column, ME, seed, WORKSPACE_ID } from './fake-backend.ts';
import type { Activity } from '@/db/board.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { WorkspaceSettings } = await import('@/features/workspaces/workspace-settings.tsx');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { keys } = await import('@/query/keys.ts');
const { MeContext } = await import('@/app/me.ts');

function renderSettings() {
  const client = testQueryClient();
  render(
    <WithQuery client={client}>
      <MeContext value={ME.id}>
        <TooltipProvider>
          <WorkspaceSettings workspaceId={WORKSPACE_ID} />
        </TooltipProvider>
      </MeContext>
    </WithQuery>,
  );
  return client;
}

let ids = 0;
/** A history entry by the signed-in person, through `client` when one is given. */
const entry = (kind: string, data: Activity['data'], client: string | null = null): Activity => ({
  id: (ids += 1),
  workspace_id: WORKSPACE_ID,
  card_id: null,
  kind,
  data,
  actor_id: ME.id,
  actor: ME,
  client_id: client && '00000000-0000-4000-8000-0000000000c1',
  client_name: client,
  source: null,
  card_creator: null,
  card_assignee: null,
  created_at: '2026-12-30T09:02:00.000Z',
});

const historyRows = async () => {
  const section = await screen.findByRole('region', { name: 'History' });
  const list = await within(section).findByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((li) => li.textContent);
};

beforeEach(() => seed([column('Backlog', 1)], []));

describe('workspace settings', () => {
  test('a failed refetch keeps the forms and what was typed in them', async () => {
    const client = renderSettings();
    const name = await screen.findByRole('textbox', { name: 'Workspace name' });
    const user = userEvent.setup();
    await user.clear(name);
    await user.type(name, 'Marrow 2');
    backend.failWorkspaces = true;
    await act(() => client.refetchQueries({ queryKey: keys.settings(WORKSPACE_ID) }));
    await waitFor(() => expect(client.getQueryState(keys.settings(WORKSPACE_ID))?.status).toBe('error'));
    expect(screen.getByRole('textbox', { name: 'Workspace name' })).toHaveValue('Marrow 2');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  test('a first load that fails says so', async () => {
    backend.failWorkspaces = true;
    renderSettings();
    expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveTextContent(
      'Check your connection, then try again.',
    );
  });

  test('a name changed elsewhere shows in the field, unless something else was typed there', async () => {
    const client = renderSettings();
    const name = await screen.findByRole('textbox', { name: 'Workspace name' });
    const rename = async (to: string) => {
      backend.workspaces[0]!.name = to;
      await act(() => client.refetchQueries({ queryKey: keys.settings(WORKSPACE_ID) }));
    };
    await rename('By an agent');
    await waitFor(() => expect(name).toHaveValue('By an agent'));
    const user = userEvent.setup();
    await user.clear(name);
    await user.type(name, 'Mine');
    await rename('Again');
    await waitFor(() => expect(screen.getByText('Again')).toBeInTheDocument());
    expect(name).toHaveValue('Mine');
  });

  test('the history says what changed, by whom and through which client, newest first', async () => {
    backend.history = [
      entry('workspace.repository_changed', { from: 'max/lab', to: null }),
      entry('workspace.repository_changed', { from: null, to: 'max/lab' }, 'Claude Code'),
      entry('workspace.renamed', { from: 'Lab', to: 'Shader lab' }, 'Claude Code'),
      entry('workspace.created', { name: 'Lab' }, 'Claude Code'),
    ];
    renderSettings();
    expect(await historyRows()).toEqual([
      'Max cleared the repository30 Dec 2026',
      'Max set the repository to max/labvia Claude Code30 Dec 2026',
      'Max renamed it from Lab to Shader labvia Claude Code30 Dec 2026',
      'Max created the workspacevia Claude Code30 Dec 2026',
    ]);
  });

  test('a workspace with no entry for its creation still gives its date', async () => {
    renderSettings();
    expect(await historyRows()).toEqual(['Workspace created24 Dec 2026']);
  });

  test('a member who is not an owner reads the history, and is offered no change', async () => {
    backend.role = 'member';
    renderSettings();
    expect(await historyRows()).toHaveLength(1);
    expect(screen.queryByRole('textbox', { name: 'Workspace name' })).toBeNull();
  });

  test('a history that cannot load says so and tries again, and the rest of the page stays', async () => {
    backend.failHistory = true;
    renderSettings();
    expect(await screen.findByText('The history could not load.', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Workspace name' })).toBeInTheDocument();
    backend.failHistory = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    expect(await historyRows()).toHaveLength(1);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'History' })).toHaveFocus());
  });
});
