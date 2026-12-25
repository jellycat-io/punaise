// The notifications reload for an activity row that may concern the person, and only then: not
// for their own web work, nor a checklist tick that completes nothing.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { backend, column, ME, seed } from './fake-backend.ts';
import { channels } from './fake-supabase.ts';

const { WithQuery } = await import('./query.tsx');
const { useNotifications } = await import('@/features/notifications/use-notifications.ts');

const OTHER = '00000000-0000-4000-8000-000000000002';
const channel = () => [...channels.values()].find((c) => c.name.startsWith(`notifications:${ME.id}`));
const wrapper = ({ children }: { children: ReactNode }) => <WithQuery>{children}</WithQuery>;

beforeEach(() => seed([column('Backlog', 1)], []));

async function mounted() {
  const hook = renderHook(() => useNotifications(ME.id), { wrapper });
  await waitFor(() => expect(hook.result.current.state).not.toBeNull());
  return hook;
}

describe('notifications over Realtime', () => {
  test('a row naming the person, by someone else, reloads them', async () => {
    const hook = await mounted();
    backend.unread = 1;
    act(() => channel()?.insert('activity', { actor_id: OTHER, card_assignee: ME.id, kind: 'card.updated' }));
    await waitFor(() => expect(hook.result.current.state?.unread).toBe(1));
  });

  test('their own web work, a quiet checklist tick and a card not theirs reload nothing', async () => {
    await mounted();
    const loads = backend.notificationLoads;
    act(() => {
      channel()?.insert('activity', { actor_id: ME.id, client_id: null, card_creator: ME.id, kind: 'card.updated' });
      channel()?.insert('activity', { actor_id: OTHER, card_creator: ME.id, kind: 'checklist.item_checked', data: {} });
      channel()?.insert('activity', { actor_id: OTHER, card_creator: OTHER, kind: 'card.updated' });
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(backend.notificationLoads).toBe(loads);
  });

  test("an agent working under the person's account does reload them", async () => {
    const hook = await mounted();
    backend.unread = 2;
    act(() =>
      channel()?.insert('activity', { actor_id: ME.id, client_id: 'codex', card_creator: ME.id, kind: 'card.updated' }),
    );
    await waitFor(() => expect(hook.result.current.state?.unread).toBe(2));
  });
});
