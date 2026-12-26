// The card sheet's Cost section: nothing before a first measured card, then the amount, its tokens
// by model behind a button, a card still held, a card without counts, and counts that can't be read.
import { beforeEach, describe, expect, test } from 'bun:test';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { backend, card, column, detailOf, ME, seed, usageOf, WORKSPACE_ID } from './fake-backend.ts';

const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { keys } = await import('@/query/keys.ts');
const { Board } = await import('@/features/board/board.tsx');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');

/** The time so many minutes ago. */
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

const backlog = column('Backlog', 1);
let fix = card('Fix login', backlog.id, 1);
let docs = card('Write docs', backlog.id, 2);

const openCard = async (cardId: string, client = testQueryClient()) => {
  render(
    <WithQuery client={client}>
      <MeContext value={ME.id}>
        <TooltipProvider>
          <Board workspaceId={WORKSPACE_ID} cardId={cardId} />
        </TooltipProvider>
      </MeContext>
    </WithQuery>,
  );
  await screen.findByRole('heading', { name: 'Dependencies' });
};
const cost = () => screen.findByRole('region', { name: 'Cost' });

beforeEach(() => {
  fix = card('Fix login', backlog.id, 1);
  docs = card('Write docs', backlog.id, 2);
  seed([backlog], [fix, docs]);
  for (const c of [fix, docs]) backend.details.set(c.id, detailOf(c));
});

describe('card cost', () => {
  test('a workspace with nothing measured shows no cost', async () => {
    await openCard(fix.id);
    expect(screen.queryByRole('heading', { name: 'Cost' })).toBeNull();
    expect(screen.queryByText('Not measured')).toBeNull();
  });

  test('once one card is measured, another says it is not', async () => {
    backend.usage = [usageOf(docs.id, 'claude-opus-5-6')];
    await openCard(fix.id);
    expect(await cost()).toHaveTextContent(/Not measured.*This card has no token counts\./);
  });

  test('the amount, then the tokens of each model behind a button worked by keyboard', async () => {
    backend.usage = [
      usageOf(fix.id, 'claude-nova-6', { input: 900 }),
      usageOf(fix.id, 'claude-opus-5-6', { cache_write_5m: 1000, cache_write_1h: 500 }),
      usageOf(docs.id, 'claude-opus-5-6'),
    ];
    await openCard(fix.id);
    const section = within(await cost());
    expect(section.getByText('At least $4.00')).toBeInTheDocument();
    expect(section.getByText('Estimated at API list prices. Not a bill.')).toBeInTheDocument();
    expect(section.getByText('1 model has no price here, so its tokens are not in the estimate.')).toBeInTheDocument();
    const button = section.getByRole('button', { name: 'Tokens by model' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    await userEvent.setup().keyboard('{Enter}');
    await waitFor(() => expect(button).toHaveAttribute('aria-expanded', 'true'));
    const opus = section.getByRole('group', { name: 'Opus 5.6' });
    expect(opus).toHaveTextContent('Opus 5.6$4.00Input1MOutput0Cache writes1,500Cache reads0');
    expect(section.getByRole('group', { name: 'claude-nova-6' })).toHaveTextContent('No price');
  });

  test('a claim that has reported since it began is still running; one that has not leaves the total', async () => {
    const claim = {
      id: 'claim-1',
      card_id: fix.id,
      workspace_id: WORKSPACE_ID,
      user_id: ME.id,
      holder: ME,
      client_id: 'client-1',
      client_name: 'Claude Code',
      claimed_at: at(30),
      expires_at: at(-60),
      last_active_at: at(1),
    };
    backend.usage = [usageOf(fix.id, 'claude-opus-5-6', { last_reported_at: at(6) })];
    backend.details.set(fix.id, { ...detailOf(fix), claim: claim as never });
    await openCard(fix.id);
    const section = await cost();
    expect(section).toHaveTextContent('At least $4.00 so far');
    expect(section).toHaveTextContent('Still running. Last count 6 minutes ago.');
  });

  test('a claim taken over on the web is not running, though the one it ended counted until that moment', async () => {
    const takenOver = at(5);
    backend.usage = [usageOf(fix.id, 'claude-opus-5-6', { last_reported_at: takenOver })];
    backend.details.set(fix.id, {
      ...detailOf(fix),
      claim: {
        id: 'claim-2',
        card_id: fix.id,
        user_id: ME.id,
        holder: ME,
        client_id: null,
        client_name: null,
        claimed_at: takenOver,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
      } as never,
    });
    await openCard(fix.id);
    expect(await cost()).not.toHaveTextContent(/so far|Still running/);
  });

  test("an agent's claim made after the last count is not said to be running", async () => {
    backend.usage = [usageOf(fix.id, 'claude-opus-5-6', { last_reported_at: at(6) })];
    backend.details.set(fix.id, {
      ...detailOf(fix),
      claim: {
        id: 'claim-3',
        card_id: fix.id,
        user_id: ME.id,
        holder: ME,
        client_id: 'client-2',
        client_name: 'Codex',
        claimed_at: at(5),
        expires_at: at(-60),
      } as never,
    });
    await openCard(fix.id);
    expect(await cost()).not.toHaveTextContent(/so far|Still running/);
  });

  test('counts that were never read say so, quietly until a retry fails, then show', async () => {
    backend.usage = [usageOf(fix.id, 'claude-opus-5-6')];
    backend.failUsage = true;
    await openCard(fix.id);
    const section = within(await cost());
    expect(section.getByText('Costs, if any, could not load.')).toBeInTheDocument();
    expect(section.queryByRole('alert')).toBeNull();

    const user = userEvent.setup();
    await user.click(section.getByRole('button', { name: 'Try again' }));
    const said = await section.findByRole('alert');
    expect(said).toHaveTextContent('Costs, if any, could not load.');
    expect(section.getByRole('button', { name: 'Try again' })).toHaveFocus();
    // A second failure is a new alert node, so it is said again.
    await user.click(section.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(section.getByRole('alert')).not.toBe(said));

    backend.failUsage = false;
    await user.click(section.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('At least $4.00')).toBeInTheDocument();
    expect(screen.queryByText('Costs, if any, could not load.')).toBeNull();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Fix login' })).toHaveFocus());
  });

  test('a refresh that fails before any read has worked stays quiet', async () => {
    const client = testQueryClient();
    backend.failUsage = true;
    await openCard(fix.id, client);
    const section = within(await cost());
    await act(() => client.refetchQueries({ queryKey: keys.costs(WORKSPACE_ID) }));
    expect(section.getByText('Costs, if any, could not load.')).toBeInTheDocument();
    expect(section.queryByRole('alert')).toBeNull();
  });

  test('a retry that finds nothing measured takes the section away', async () => {
    backend.failUsage = true;
    await openCard(fix.id);
    await cost();
    backend.failUsage = false;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Cost' })).toBeNull());
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Fix login' })).toHaveFocus());
  });

  test('a refresh that fails keeps the last known costs', async () => {
    const client = testQueryClient();
    backend.usage = [usageOf(fix.id, 'claude-opus-5-6')];
    await openCard(fix.id, client);
    expect(await cost()).toHaveTextContent('At least $4.00');
    backend.failUsage = true;
    await act(() => client.refetchQueries({ queryKey: keys.costs(WORKSPACE_ID) }));
    expect(client.getQueryState(keys.costs(WORKSPACE_ID))?.status).toBe('error');
    expect(await cost()).toHaveTextContent('At least $4.00');
    expect(screen.queryByText('Costs, if any, could not load.')).toBeNull();
  });

  test('a refresh that fails shows nothing where nothing was measured', async () => {
    const client = testQueryClient();
    await openCard(fix.id, client);
    backend.failUsage = true;
    await act(() => client.refetchQueries({ queryKey: keys.costs(WORKSPACE_ID) }));
    expect(client.getQueryState(keys.costs(WORKSPACE_ID))?.status).toBe('error');
    expect(screen.queryByRole('heading', { name: 'Cost' })).toBeNull();
  });
});
