// The archived cards' sheet: its list reads again after a write, while it shows and when it opens
// again, and a delete clears an alert about the card it took away.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen, within } from '@testing-library/react';
import type { QueryClient } from '@tanstack/react-query';
import userEvent from '@testing-library/user-event';
import type { Card } from '@/db/board.ts';
import { backend, card, column, seed, WORKSPACE_ID } from './fake-backend.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { refreshWorkspace } = await import('@/query/board.ts');
const { ArchivedCards } = await import('@/features/board/archived-cards.tsx');
const { Toaster } = await import('@/components/ui/sonner');
const { TooltipProvider } = await import('@/components/ui/tooltip');

const backlog = column('Backlog', 1);
const archived = (title: string, columnId: string | null): Card =>
  ({ ...card(title, backlog.id, 1), column_id: columnId, archived_at: '2026-12-24T10:00:00Z' }) as Card;

const sheet = (client: QueryClient, open: boolean) => (
  <WithQuery client={client}>
    <TooltipProvider>
      <ArchivedCards
        workspaceId={WORKSPACE_ID}
        columns={[backlog]}
        open={open}
        onOpenChange={() => {}}
        canDelete={() => true}
      />
      <Toaster />
    </TooltipProvider>
  </WithQuery>
);

function renderSheet() {
  const client = testQueryClient();
  const view = render(sheet(client, true));
  return { client, reopen: (open: boolean) => view.rerender(sheet(client, open)) };
}

const dialog = () => screen.getByRole('dialog', { name: 'Archived cards' });

beforeEach(() => seed([backlog], []));

describe('archived cards', () => {
  test('a restore takes the card off the list while the sheet shows', async () => {
    backend.archived = [archived('Fix login', backlog.id)];
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Restore “Fix login”' }));
    expect(await within(dialog()).findByText('No archived card.')).toBeInTheDocument();
    expect(backend.cards.map((c) => c.title)).toEqual(['Fix login']);
  });

  test('a delete clears the alert about the card it took away', async () => {
    backend.archived = [archived('Fix login', null)];
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole('button', { name: 'Restore “Fix login”' }));
    expect(await within(dialog()).findByRole('alert')).toHaveTextContent('Choose a column to restore “Fix login” to.');
    await user.click(screen.getByRole('button', { name: 'Delete “Fix login”' }));
    await user.click(await screen.findByRole('button', { name: 'Delete card' }));
    expect(await within(dialog()).findByText('No archived card.')).toBeInTheDocument();
    expect(within(dialog()).queryByRole('alert')).toBeNull();
  });

  test('opened again, the list reads what a change while it was closed left', async () => {
    backend.archived = [archived('Fix login', backlog.id)];
    const { client, reopen } = renderSheet();
    expect(await screen.findByRole('button', { name: 'Restore “Fix login”' })).toBeInTheDocument();
    reopen(false);
    // Archived in another tab: its activity row refreshes the workspace's pages.
    backend.archived = [...backend.archived, archived('Write docs', backlog.id)];
    await act(() => refreshWorkspace(client, WORKSPACE_ID));
    reopen(true);
    expect(await screen.findByRole('button', { name: 'Restore “Write docs”' })).toBeInTheDocument();
  });
});
