// A card's writes: in the order they were made, whichever part of the page makes them, each on
// the card as the one before left it; a refusal holds up nothing, and a write with nothing to do
// refetches nothing.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, waitFor } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import type { CardDetail } from '@/db/board.ts';
import { backend, card, column, releaseReads, seed, WORKSPACE_ID } from './fake-backend.ts';

// After the fakes: a static import would bind the real client before its mock is registered.
const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { cardQuery } = await import('@/query/board.ts');
const { useCardWrite } = await import('@/query/card.ts');
const { keys } = await import('@/query/keys.ts');
const { refused } = await import('@/db/refusal.ts');

type Write = ReturnType<typeof useCardWrite>['write'];

const backlog = column('Backlog', 1);
const fix = card('Fix login', backlog.id, 1);

/** Two parts of the page that write the same card, as the sheet and the palette do. */
function renderWriters() {
  const client = testQueryClient();
  const writers = new Map<string, Write>();
  function Writer({ name }: { name: string }) {
    useQuery(cardQuery(client, WORKSPACE_ID, fix.id));
    const { write } = useCardWrite(WORKSPACE_ID, fix.id);
    writers.set(name, write);
    return null;
  }
  render(
    <WithQuery client={client}>
      <Writer name="sheet" />
      <Writer name="palette" />
    </WithQuery>,
  );
  const writer = (name: string) => {
    const write = writers.get(name);
    if (!write) throw new Error(`no writer ${name}`);
    return write;
  };
  return { client, writer };
}

const detail = () => backend.details.get(fix.id) as CardDetail;

beforeEach(() => {
  seed([backlog], [fix]);
  backend.details.set(fix.id, { ...fix, title: 'Before' } as unknown as CardDetail);
});

describe('card writes', () => {
  test('two parts write in the order made, each on the card the write before left', async () => {
    const { client, writer } = renderWriters();
    await waitFor(() => expect(client.getQueryData(keys.card(WORKSPACE_ID, fix.id))).toBeTruthy());
    const seen: string[] = [];
    await act(() =>
      Promise.all([
        writer('sheet')(async (now) => {
          seen.push(`sheet saw ${now?.title}`);
          detail().title = 'After the sheet';
        }),
        writer('palette')(async (now) => {
          seen.push(`palette saw ${now?.title}`);
        }),
      ]),
    );
    expect(seen).toEqual(['sheet saw Before', 'palette saw After the sheet']);
  });

  test('a refused write rejects, and the next write still runs', async () => {
    const { client, writer } = renderWriters();
    await waitFor(() => expect(client.getQueryData(keys.card(WORKSPACE_ID, fix.id))).toBeTruthy());
    const seen: string[] = [];
    let refusal: unknown = null;
    await act(() =>
      Promise.all([
        writer('sheet')(() => Promise.reject(refused('update card', 'notGranted'))).catch((e: unknown) => {
          refusal = e;
        }),
        writer('palette')(async () => {
          seen.push('palette');
        }),
      ]),
    );
    expect(refusal).toBeInstanceOf(Error);
    expect(seen).toEqual(['palette']);
  });

  test('a refusal rejects before the refresh that follows it lands', async () => {
    const { client, writer } = renderWriters();
    await waitFor(() => expect(client.getQueryData(keys.card(WORKSPACE_ID, fix.id))).toBeTruthy());
    backend.holdReads = true;
    let rejected = false;
    act(() => {
      void writer('sheet')(() => Promise.reject(refused('update card', 'notGranted'))).catch(() => {
        rejected = true;
      });
    });
    await waitFor(() => expect(rejected).toBe(true));
    act(releaseReads);
  });

  test('a write with nothing to do refetches nothing, and one that wrote refetches the card', async () => {
    const { client, writer } = renderWriters();
    await waitFor(() => expect(client.getQueryData(keys.card(WORKSPACE_ID, fix.id))).toBeTruthy());
    const loads = backend.cardLoads;
    await act(() => writer('sheet')(async () => false));
    expect(backend.cardLoads).toBe(loads);
    await act(() => writer('sheet')(async () => undefined));
    expect(backend.cardLoads).toBeGreaterThan(loads);
  });
});
