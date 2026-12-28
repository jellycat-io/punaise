// A write of the workspace's structure settles once the board shows it, and a refusal rejects at
// once, before the refresh that follows it.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, waitFor } from '@testing-library/react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { backend, card, column, ME, releaseReads, seed, WORKSPACE_ID } from './fake-backend.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { boardQuery, useWorkspaceWrite } = await import('@/query/board.ts');
const { refused } = await import('@/db/refusal.ts');

type Write = ReturnType<typeof useWorkspaceWrite>['write'];

const backlog = column('Backlog', 1);

function renderWriter(writerWorkspace = WORKSPACE_ID) {
  let write: Write | null = null;
  let titles: string[] = [];
  function Writer() {
    const board = useQuery(boardQuery(useQueryClient(), ME.id, WORKSPACE_ID));
    titles = board.data?.cards.map((c) => c.title) ?? [];
    write = useWorkspaceWrite(writerWorkspace).write;
    return null;
  }
  render(
    <WithQuery>
      <Writer />
    </WithQuery>,
  );
  return {
    write: <T,>(change: () => Promise<T>, workspace?: string) => {
      if (!write) throw new Error('no writer');
      return write(change, workspace);
    },
    titles: () => titles,
  };
}

beforeEach(() => seed([backlog], [card('Fix login', backlog.id, 1)]));

describe('workspace writes', () => {
  test('a write settles once the board shows it, with what the write returned', async () => {
    const writer = renderWriter();
    await waitFor(() => expect(writer.titles()).toEqual(['Fix login']));
    const made = await act(() =>
      writer.write(async () => {
        backend.cards.push(card('Write docs', backlog.id, 2));
        return 'made';
      }),
    );
    expect(made).toBe('made');
    expect(writer.titles()).toEqual(['Fix login', 'Write docs']);
  });

  test('a refusal rejects before the refresh that follows it', async () => {
    const writer = renderWriter();
    await waitFor(() => expect(writer.titles()).toEqual(['Fix login']));
    backend.holdReads = true;
    let rejected = false;
    act(() => {
      void writer
        .write(() => Promise.reject(refused('create column', 'notGranted')))
        .catch(() => {
          rejected = true;
        });
    });
    await waitFor(() => expect(rejected).toBe(true));
    act(releaseReads);
  });

  test('a write that names its workspace refreshes that one, wherever the board has moved on to', async () => {
    const writer = renderWriter('00000000-0000-4000-8000-0000000000ff');
    await waitFor(() => expect(writer.titles()).toEqual(['Fix login']));
    await act(() =>
      writer.write(async () => {
        backend.cards.push(card('Write docs', backlog.id, 2));
      }, WORKSPACE_ID),
    );
    expect(writer.titles()).toEqual(['Fix login', 'Write docs']);
  });
});
