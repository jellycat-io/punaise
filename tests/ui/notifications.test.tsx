// The notifications reload for an activity row that may concern the person, and only then: not
// for their own web work, nor a checklist tick that completes nothing. Older pages follow the
// first without repeats, coming back to the tab reads them again, new unread items are said, and
// a refused mark-read reads the list back.
import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { backend, column, ME, notification, seed } from './fake-backend.ts';
import { channels } from './fake-supabase.ts';

const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { useNotifications } = await import('@/query/notifications.ts');
const { keys } = await import('@/query/keys.ts');
const { onAnnounce } = await import('@/lib/notify.ts');
const { refused } = await import('@/db/refusal.ts');

const heard: string[] = [];
const stopHearing = onAnnounce((politeness, message) => heard.push(`${politeness}: ${message}`));
afterAll(stopHearing);

const OTHER = '00000000-0000-4000-8000-000000000002';
const channel = () => [...channels.values()].find((c) => c.name.startsWith(`notifications:${ME.id}`));
const wrapper = ({ children }: { children: ReactNode }) => <WithQuery>{children}</WithQuery>;

beforeEach(() => {
  seed([column('Backlog', 1)], []);
  heard.length = 0;
});

/** `count` notifications, ids `from` down, newest first. */
const many = (count: number, from: number) => Array.from({ length: count }, (_, i) => notification(from - i));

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

  test.each(['workspace.created', 'workspace.renamed', 'workspace.repository_changed'])(
    'a %s row reads the workspaces again, and not the notifications',
    async (kind) => {
      const client = testQueryClient();
      let reads = 0;
      client.setQueryDefaults(keys.workspaces(ME.id), { staleTime: Infinity });
      const hook = renderHook(
        () => {
          useQuery({ queryKey: keys.workspaces(ME.id), queryFn: () => (reads += 1) });
          return useNotifications(ME.id);
        },
        { wrapper: ({ children }) => <WithQuery client={client}>{children}</WithQuery> },
      );
      await waitFor(() => expect(hook.result.current.state).not.toBeNull());
      await waitFor(() => expect(reads).toBe(1));
      const loads = backend.notificationLoads;
      act(() => channel()?.insert('activity', { actor_id: ME.id, client_id: OTHER, workspace_id: OTHER, kind }));
      await waitFor(() => expect(reads).toBe(2));
      expect(backend.notificationLoads).toBe(loads);
    },
  );

  test('rows that start to arrive read an open settings page again, history included', async () => {
    const client = testQueryClient();
    let reads = 0;
    const hook = renderHook(
      () => {
        useQuery({ queryKey: keys.history(OTHER), queryFn: () => (reads += 1), staleTime: Infinity });
        return useNotifications(ME.id);
      },
      { wrapper: ({ children }) => <WithQuery client={client}>{children}</WithQuery> },
    );
    await waitFor(() => expect(hook.result.current.state).not.toBeNull());
    await waitFor(() => expect(reads).toBeGreaterThan(0));
    const before = reads;
    act(() => channel()?.join());
    await waitFor(() => expect(reads).toBe(before + 1));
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

describe('notifications and the channel starting', () => {
  test('one written after the first read, before rows reach the page, shows once they do', async () => {
    const hook = await mounted();
    backend.unread = 1;
    act(() => channel()?.join());
    await waitFor(() => expect(hook.result.current.state?.unread).toBe(1));
  });

  test('one written while no page listened shows on the next', async () => {
    const client = testQueryClient();
    const kept = ({ children }: { children: ReactNode }) => <WithQuery client={client}>{children}</WithQuery>;
    const first = renderHook(() => useNotifications(ME.id), { wrapper: kept });
    await waitFor(() => expect(first.result.current.state).not.toBeNull());
    act(() => channel()?.join());
    await waitFor(() => expect(client.isFetching()).toBe(0));
    first.unmount();
    backend.unread = 1;
    const next = renderHook(() => useNotifications(ME.id), { wrapper: kept });
    act(() => channel()?.join());
    await waitFor(() => expect(next.result.current.state?.unread).toBe(1));
  });
});

describe('the notifications list', () => {
  test('older pages follow the first, each item once, and a page short of full ends the list', async () => {
    backend.notifications = many(45, 100);
    const hook = await mounted();
    expect(hook.result.current.state?.items).toHaveLength(30);
    expect(hook.result.current.state?.more).toBe(true);
    await act(async () => {
      await Promise.all([hook.result.current.loadOlder(), hook.result.current.loadOlder()]);
    });
    const ids = hook.result.current.state?.items.map((n) => n.id) ?? [];
    expect(ids).toEqual(many(45, 100).map((n) => n.id));
    expect(hook.result.current.state?.more).toBe(false);
  });

  test('a second click on "Show older" while its page loads adds no page of its own', async () => {
    backend.notifications = many(75, 100);
    const hook = await mounted();
    const gate = Promise.withResolvers<void>();
    backend.pageGate = gate.promise;
    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    act(() => {
      first = hook.result.current.loadOlder();
    });
    await waitFor(() => expect(backend.notificationPages.at(-1)).toBe(71));
    act(() => {
      second = hook.result.current.loadOlder();
    });
    await act(async () => {
      gate.resolve();
      backend.pageGate = null;
      await Promise.all([first, second]);
    });
    expect(hook.result.current.state?.items).toHaveLength(60);
    expect(hook.result.current.state?.more).toBe(true);
  });

  test('a refetch reads every loaded page again, from the newest', async () => {
    backend.notifications = many(45, 100);
    const hook = await mounted();
    await act(() => hook.result.current.loadOlder());
    backend.notifications = [notification(101), ...many(45, 100)];
    backend.notificationPages = [];
    await act(async () => {
      await hook.result.current.reload();
    });
    await waitFor(() => expect(hook.result.current.state?.items[0]?.id).toBe(101));
    expect(backend.notificationPages).toEqual([undefined, 72]);
    expect(hook.result.current.state?.items).toHaveLength(46);
  });

  test('coming back to the tab reads the list again', async () => {
    await mounted();
    const loads = backend.notificationLoads;
    act(() => {
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => expect(backend.notificationLoads).toBe(loads + 1));
  });

  test('new unread items are said once they arrive, and the first list says nothing', async () => {
    backend.notifications = [notification(1)];
    const hook = await mounted();
    expect(heard).toEqual([]);
    backend.notifications = [notification(3), notification(2), notification(1)];
    backend.unread = 3;
    act(() => channel()?.insert('activity', { actor_id: OTHER, card_assignee: ME.id, kind: 'card.updated' }));
    await waitFor(() => expect(hook.result.current.state?.unread).toBe(3));
    expect(heard).toEqual(['polite: 2 new notifications.']);
  });

  test('a mark-read shows at once, and a refused one reads the list back', async () => {
    backend.notifications = [notification(2), notification(1)];
    backend.unread = 2;
    const hook = await mounted();
    backend.refuseRead = refused('mark read', 'notGranted');
    const gate = Promise.withResolvers<void>();
    backend.readGate = gate.promise;
    let failed = false;
    const loads = backend.notificationLoads;
    let marking: Promise<void> = Promise.resolve();
    act(() => {
      marking = hook.result.current.markOpened(notification(2)).catch(() => {
        failed = true;
      });
    });
    await waitFor(() => expect(hook.result.current.state?.unread).toBe(1));
    expect(hook.result.current.state?.items.map((n) => n.unread)).toEqual([false, true]);
    await act(async () => {
      gate.resolve();
      await marking;
    });
    expect(failed).toBe(true);
    await waitFor(() => expect(backend.notificationLoads).toBe(loads + 1));
    await waitFor(() => expect(hook.result.current.state?.unread).toBe(2));
    expect(hook.result.current.state?.items.map((n) => n.unread)).toEqual([true, true]);
  });

  test('mark all read clears the count, unread items on pages not loaded included', async () => {
    backend.notifications = many(45, 100);
    backend.unread = 45;
    const hook = await mounted();
    const gate = Promise.withResolvers<void>();
    backend.readGate = gate.promise;
    let marking: Promise<void> = Promise.resolve();
    act(() => {
      marking = hook.result.current.markAllRead();
    });
    await waitFor(() => expect(hook.result.current.state?.unread).toBe(0));
    expect(hook.result.current.state?.items.every((n) => !n.unread)).toBe(true);
    await act(async () => {
      gate.resolve();
      await marking;
    });
  });

  test('"Show older" while a refetch runs keeps what the refetch brings', async () => {
    backend.notifications = many(45, 100);
    const hook = await mounted();
    backend.notifications = [notification(101), ...many(45, 100)];
    backend.unread = 1;
    const gate = Promise.withResolvers<void>();
    backend.pageGate = gate.promise;
    act(() => {
      void hook.result.current.reload();
    });
    await waitFor(() => expect(backend.notificationPages.at(-1)).toBeUndefined());
    let older: Promise<void> = Promise.resolve();
    act(() => {
      older = hook.result.current.loadOlder();
    });
    await act(async () => {
      gate.resolve();
      backend.pageGate = null;
      await older;
    });
    expect(hook.result.current.state?.items[0]?.id).toBe(101);
    expect(hook.result.current.state?.unread).toBe(1);
    expect(hook.result.current.state?.items).toHaveLength(46);
  });

  test("another person's list says nothing new on its first load", async () => {
    backend.notifications = [notification(1)];
    const hook = renderHook(({ userId }) => useNotifications(userId), { wrapper, initialProps: { userId: ME.id } });
    await waitFor(() => expect(hook.result.current.state).not.toBeNull());
    backend.notifications = [notification(3), notification(2), notification(1)];
    hook.rerender({ userId: OTHER });
    await waitFor(() => expect(hook.result.current.state?.items[0]?.id).toBe(3));
    expect(heard).toEqual([]);
  });
});
