// The live updates' strip: empty while they flow, a polite status while a channel reconnects, and
// a polite "back" once it has, with the strip gone. A paused channel whose page goes says nothing.
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { act, render, screen } from '@testing-library/react';
import './fake-supabase.ts';

const { RealtimeStatus } = await import('@/app/realtime-status.tsx');
const { realtimeReturns, realtimeTrouble } = await import('@/query/realtime.ts');
const { onAnnounce } = await import('@/lib/notify.ts');

const heard: string[] = [];
const stop = onAnnounce((politeness, message) => heard.push(`${politeness}: ${message}`));
afterEach(() => {
  realtimeTrouble.set(new Set());
  heard.length = 0;
});
afterAll(stop);

describe('the live updates status', () => {
  test('says the pause in a status region, then announces the return politely', () => {
    render(<RealtimeStatus />);
    const region = screen.getByRole('status');
    expect(region).toBeEmptyDOMElement();

    act(() => realtimeTrouble.set(new Set(['activity:w'])));
    expect(region).toHaveTextContent('Live updates paused. Reconnecting…');

    act(() => {
      realtimeReturns.set(realtimeReturns.get() + 1);
      realtimeTrouble.set(new Set());
    });
    expect(region).toBeEmptyDOMElement();
    expect(heard).toEqual(['polite: Live updates are back.']);
  });

  test('a paused channel whose page goes clears the strip without saying it is back', () => {
    render(<RealtimeStatus />);
    act(() => realtimeTrouble.set(new Set(['activity:w'])));
    act(() => realtimeTrouble.set(new Set()));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(heard).toEqual([]);
  });
});
