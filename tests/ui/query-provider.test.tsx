// The query cache belongs to one person: it is emptied when they sign out or another person signs
// in on the tab, and kept across a token refresh.
import { describe, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { auth, emitAuth } from './fake-supabase.ts';
import { testQueryClient } from './query-client.ts';

const { WithQuery } = await import('./query.tsx');

function cached() {
  const client = testQueryClient();
  render(
    <WithQuery client={client}>
      <p>app</p>
    </WithQuery>,
  );
  client.setQueryData(['me', 'x'], 'data');
  return () => client.getQueryData(['me', 'x']);
}

const me = auth.session;
const other = me && { ...me, user: { ...me.user, id: '00000000-0000-4000-8000-000000000002' } };

describe('the query cache', () => {
  test('is kept on mount and across a token refresh', () => {
    const read = cached();
    expect(read()).toBe('data');
    act(() => emitAuth('TOKEN_REFRESHED', me));
    expect(read()).toBe('data');
  });

  test('is emptied on sign-out', () => {
    const read = cached();
    act(() => emitAuth('SIGNED_OUT', null));
    expect(read()).toBeUndefined();
    emitAuth('SIGNED_IN', me);
  });

  test('is emptied when another person signs in', () => {
    const read = cached();
    act(() => emitAuth('SIGNED_IN', other));
    expect(read()).toBeUndefined();
    emitAuth('SIGNED_IN', me);
  });
});
