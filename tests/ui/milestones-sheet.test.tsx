// The Milestones sheet's costs: the whole board's and each milestone's, only once a card is measured,
// and what it says when they can't be read.
import { beforeEach, describe, expect, test } from 'bun:test';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MilestoneWithProgress } from '@/db/board.ts';
import { backend, card, column, ME, seed, usageOf, WORKSPACE_ID } from './fake-backend.ts';

const { WithQuery } = await import('./query.tsx');
const { Board } = await import('@/features/board/board.tsx');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');

const backlog = column('Backlog', 1);
const milestone = (id: string, name: string, total: number) =>
  ({
    id,
    workspace_id: WORKSPACE_ID,
    name,
    position: 1,
    due_on: null,
    closed_at: null,
    done: 0,
    total,
  }) as MilestoneWithProgress;

async function openMilestones() {
  render(
    <WithQuery>
      <MeContext value={ME.id}>
        <TooltipProvider>
          <Board workspaceId={WORKSPACE_ID} cardId={null} />
        </TooltipProvider>
      </MeContext>
    </WithQuery>,
  );
  await userEvent.setup().click(await screen.findByRole('button', { name: /^Milestones/ }));
  return within(await screen.findByRole('dialog', { name: 'Milestones' }));
}

const cards = () => [1, 2, 3].map((n) => ({ ...card(`Card ${n}`, backlog.id, n), milestone_id: n < 3 ? 'm1' : 'm2' }));

beforeEach(() => {
  seed([backlog], cards());
  backend.milestones = [milestone('m1', 'Version 1', 2), milestone('m2', 'Version 2', 1), milestone('m3', 'Later', 0)];
});

describe('milestone costs', () => {
  test('nothing measured, no cost', async () => {
    const sheet = await openMilestones();
    expect(sheet.getByRole('listitem', { name: 'Version 1' })).toBeInTheDocument();
    expect(sheet.queryByText(/At least|measured/i)).toBeNull();
  });

  test('costs that were never read say so once, and a retry shows them', async () => {
    backend.usage = [usageOf(backend.cards[0]!.id, 'claude-opus-5-6')];
    backend.failUsage = true;
    const sheet = await openMilestones();
    expect(await sheet.findAllByText('Costs, if any, could not load.')).toHaveLength(1);
    expect(sheet.queryByText(/At least|measured/i)).toBeNull();
    backend.failUsage = false;
    await userEvent.setup().click(sheet.getByRole('button', { name: 'Try again' }));
    expect(await sheet.findByRole('region', { name: 'Cost · whole board' })).toHaveTextContent('At least $4.00');
    expect(sheet.queryByText('Costs, if any, could not load.')).toBeNull();
    await waitFor(() => expect(sheet.getByRole('heading', { name: 'Milestones' })).toHaveFocus());
  });

  test('the board and each milestone say what they cost at least and how many cards are measured', async () => {
    const [first] = backend.cards;
    const archived = { ...card('Old', backlog.id, 9), milestone_id: 'm4', archived_at: '2026-12-24T10:00:00Z' };
    backend.milestones.push(milestone('m4', 'Dropped', 0));
    backend.archived = [archived];
    backend.usage = [
      usageOf(first!.id, 'claude-opus-5-6'),
      usageOf(archived.id, 'claude-haiku-4-5', { milestone_id: 'm4' }),
    ];
    const sheet = await openMilestones();
    const board = await sheet.findByRole('region', { name: 'Cost · whole board' });
    expect(board).toHaveTextContent('At least $5.00');
    expect(board).toHaveTextContent('2 of 4 cards measured');
    expect(board).toHaveTextContent('Estimated at API list prices. Not a bill.');
    expect(sheet.getByRole('listitem', { name: 'Version 1' })).toHaveTextContent(
      /At least \$4\.00.*1 of 2 cards measured/,
    );
    expect(sheet.getByRole('listitem', { name: 'Version 2' })).toHaveTextContent('Not measured');
    // Archived before it was done, so left out of the progress, and measured all the same.
    expect(sheet.getByRole('listitem', { name: 'Dropped' })).toHaveTextContent(
      /At least \$1\.00.*1 of 1 card measured/,
    );
    // A milestone with no card has nothing to measure.
    expect(sheet.getByRole('listitem', { name: 'Later' })).not.toHaveTextContent(/measured/i);
  });
});
