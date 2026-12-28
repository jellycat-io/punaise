// The web app's Realtime channels: each reports its status, and resyncs what it feeds every time
// its rows start to arrive, since those written before then are never sent.
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase.ts';
import { store } from '@/lib/store.ts';

/** The channels that lost their connection and are trying to get it back, by name. */
export const realtimeTrouble = store<ReadonlySet<string>>(new Set());

/**
 * How many times a channel got its connection back. A channel also leaves the trouble set when
 * its page goes, so this tells a return from a departure.
 */
export const realtimeReturns = store(0);

function mark(name: string, troubled: boolean) {
  const now = realtimeTrouble.get();
  if (now.has(name) === troubled) return;
  const next = new Set(now);
  if (troubled) next.add(name);
  else next.delete(name);
  realtimeTrouble.set(next);
}

/**
 * Supabase's own socket reconnect steps (`RECONNECT_INTERVALS` in realtime-js): a channel the
 * server closed never rejoins by itself, so a new one opens after 1 s, then 2 s, 5 s and every 10 s.
 */
const REOPEN_MS = [1000, 2000, 5000, 10000];

/** Channels opened on this page, for a topic no other channel holds. */
let opened = 0;

export type Listen = { table: string; filter?: string };
export type Row = Record<string, unknown>;

/**
 * Listens to INSERTs on `tables` while mounted. `onResync` runs each time the server says rows
 * arrive from now on, the first included: `SUBSCRIBED` only says the channel joined, and on a cold
 * start the rows of the next seconds are lost. After a `CHANNEL_ERROR` or `TIMED_OUT`, or once the
 * server says it cannot send rows, the channel counts as in trouble until then; one closed under it
 * is replaced.
 */
export function useRealtime(
  name: string,
  tables: Listen[],
  onRow: (table: string, row: Row) => void,
  onResync: () => void,
): void {
  const row = useEffectEvent(onRow);
  const resync = useEffectEvent(onResync);
  const [reopened, setReopened] = useState(0);
  const listen = JSON.stringify(tables);
  // Kept while one channel replaces the next, reset for another name or other tables: the next
  // channel whose rows arrive after a loss is a return.
  const lost = useRef({ key: '', lost: false, reopens: 0 });

  useEffect(() => {
    const key = `${name}|${listen}`;
    if (lost.current.key !== key) lost.current = { key, lost: false, reopens: 0 };
    const state = lost.current;
    let removed = false;
    let reopen: ReturnType<typeof setTimeout> | undefined;
    // A topic of its own on every run, named for the reopening and the page's count: a channel
    // being removed keeps its topic until the server answers, and Supabase hands back the channel
    // it still holds for a topic.
    opened += 1;
    let channel = supabase.channel(`${name}:${reopened}.${opened}`);
    for (const { table, filter } of JSON.parse(listen) as Listen[])
      channel = channel.on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table, ...(filter ? { filter } : {}) },
        (payload: { new: Row }) => row(table, payload.new),
      );
    channel = channel.on('system', {}, ({ extension, status }) => {
      if (removed || extension !== 'postgres_changes') return;
      if (status !== 'ok') {
        state.lost = true;
        mark(name, true);
        return;
      }
      if (state.lost) {
        state.lost = false;
        realtimeReturns.set(realtimeReturns.get() + 1);
        mark(name, false);
      }
      resync();
    });
    channel.subscribe((status) => {
      if (removed) return;
      if (status === 'SUBSCRIBED') {
        state.reopens = 0;
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        state.lost = true;
        mark(name, true);
      } else {
        state.lost = true;
        mark(name, true);
        const wait = REOPEN_MS[Math.min(state.reopens, REOPEN_MS.length - 1)];
        state.reopens += 1;
        reopen = setTimeout(() => setReopened((n) => n + 1), wait);
      }
    });
    return () => {
      removed = true;
      clearTimeout(reopen);
      void supabase.removeChannel(channel);
    };
  }, [name, listen, reopened]);

  useEffect(() => () => mark(name, false), [name]);
}
