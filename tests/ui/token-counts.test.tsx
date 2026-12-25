// The account page's token counts: absent without any, deleted behind a confirmation that keeps them
// when it is cancelled or refused.
import { beforeEach, describe, expect, test } from 'bun:test';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, ME, seed } from './fake-backend.ts';

const { WithQuery } = await import('./query.tsx');
const { Account } = await import('@/features/account/account.tsx');

const session = { user: { id: ME.id, email: 'max@test.local' } } as never;
const renderAccount = () =>
  render(
    <WithQuery>
      <Account session={session} />
    </WithQuery>,
  );

beforeEach(() => seed([], []));

describe('your token counts', () => {
  test('nothing shows while there are none', async () => {
    renderAccount();
    await screen.findByRole('heading', { name: 'Account' });
    expect(screen.queryByRole('heading', { name: 'Your token counts' })).toBeNull();
  });

  test('deletes them once confirmed, and focus goes to the page title', async () => {
    backend.measuredCards = 2;
    const user = userEvent.setup();
    renderAccount();
    expect(await screen.findByText(/reported their usage on 2 cards/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete my counts' }));
    const ask = await screen.findByRole('alertdialog', { name: 'Delete your token counts?' });
    expect(backend.writes).toEqual([]);

    backend.refuseNext = new Error('down');
    await user.click(within(ask).getByRole('button', { name: 'Delete my counts' }));
    expect(await within(ask).findByRole('alert')).toBeInTheDocument();
    expect(within(ask).getByRole('button', { name: 'Delete my counts' })).toHaveFocus();

    await user.click(within(ask).getByRole('button', { name: 'Delete my counts' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Your token counts' })).toBeNull());
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Account' })).toHaveFocus());
    expect(backend.measuredCards).toBe(0);
  });

  test('a count that cannot be read says so, rather than hiding the section', async () => {
    backend.failMeasured = true;
    renderAccount();
    expect(await screen.findByRole('heading', { name: 'Your token counts' }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });
});
