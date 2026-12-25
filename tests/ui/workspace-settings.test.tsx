// The workspace's settings page: once loaded, a refetch that fails keeps the page and the forms on
// it, text typed included; only a page with nothing loaded says the load failed.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, column, ME, seed, WORKSPACE_ID } from './fake-backend.ts';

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
});
