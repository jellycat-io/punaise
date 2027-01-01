// The board's filter row: the Filter menu's rows and what each says is on, ticking several labels and
// milestones with nothing closing, the search in a submenu, and the chip and progress line of each pick.
import { beforeEach, describe, expect, test } from 'bun:test';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { ME, WORKSPACE_ID } from './fake-backend.ts';
import type { Label, MilestoneWithProgress } from '@/db/board.ts';
import { EMPTY_VIEW, type CardView } from '@/domain/card-filter.ts';

const { BoardFilter } = await import('@/features/board/board-filter.tsx');
const { TooltipProvider } = await import('@/components/ui/tooltip');

const at = '2026-12-24T10:00:00.000Z';
const label = (id: string, name: string): Label => ({
  id,
  workspace_id: WORKSPACE_ID,
  name,
  color: 'red',
  created_by: ME.id,
  client_id: null,
  client_name: null,
  created_at: at,
});
const milestone = (id: string, name: string, closed = false): MilestoneWithProgress => ({
  id,
  workspace_id: WORKSPACE_ID,
  name,
  position: 1,
  due_on: null,
  closed_at: closed ? at : null,
  created_by: ME.id,
  client_id: null,
  client_name: null,
  created_at: at,
  updated_at: at,
  total: 4,
  done: 1,
});

/** The view as the row last changed it. */
let view = EMPTY_VIEW;

function Row({ start }: { start: Partial<CardView> }) {
  const [now, setNow] = useState<CardView>({ ...EMPTY_VIEW, ...start });
  return (
    <TooltipProvider>
      <BoardFilter
        view={now}
        labels={[label('l1', 'Bug'), label('l2', 'Docs'), label('l3', 'Élan')]}
        milestones={[milestone('m1', 'Version 1'), milestone('m2', 'Version 2'), milestone('m3', 'Alpha', true)]}
        members={[ME]}
        me={ME.id}
        today="2027-01-01"
        hasDone
        onChange={(next) => {
          view = next;
          setNow(next);
        }}
        searchField={createRef()}
      />
    </TooltipProvider>
  );
}

const user = userEvent.setup();
const openMenu = async (start: Partial<CardView> = {}) => {
  render(<Row start={start} />);
  await user.click(screen.getByRole('button', { name: /^Filter/ }));
  await screen.findByRole('menuitem', { name: /^Labels/ });
};
// Clicks with no pointer move before them: nothing has a place in this DOM, so a pointer going from a
// row to its submenu would read as leaving both. The end-to-end flow has the real pointer.
const openRow = (name: RegExp) => fireEvent.click(screen.getByRole('menuitem', { name }));
const tick = async (name: string) => fireEvent.click(await screen.findByRole('menuitemcheckbox', { name }));
const choose = async (name: string) => fireEvent.click(await screen.findByRole('menuitemradio', { name }));

beforeEach(() => {
  view = EMPTY_VIEW;
});

describe('the Filter menu', () => {
  test('has six rows in order, each saying what is on: a name for one, a count for several', async () => {
    await openMenu({
      labels: ['l1', 'l2'],
      milestones: ['none'],
      priorities: ['high'],
      assignee: ME.id,
      due: 'overdue',
    });
    expect(screen.getAllByRole('menuitem').map((row) => row.textContent)).toEqual([
      'Labels 2',
      'Milestones No milestone',
      'Priority High',
      'Assignee Me',
      'Due Overdue',
      'Blocked',
    ]);
  });

  test('ticking several labels closes nothing, and each has its chip', async () => {
    await openMenu();
    openRow(/^Labels/);
    await tick('Bug');
    await tick('Docs');
    expect(view.labels).toEqual(['l1', 'l2']);
    expect(screen.getByRole('menuitemcheckbox', { name: 'Bug' })).toBeChecked();
    await tick('Bug');
    expect(view.labels).toEqual(['l2']);
    expect(screen.getByRole('menuitem', { name: 'Labels Docs' })).toBeInTheDocument();
    expect(screen.getByText('Label: Docs')).toBeInTheDocument();
  });

  test('milestones list none first and the closed ones last, and several have a chip and a progress line each', async () => {
    await openMenu();
    openRow(/^Milestones/);
    await tick('No milestone');
    expect(screen.getAllByRole('menuitemcheckbox').map((item) => item.textContent)).toEqual([
      'No milestone',
      'Version 1',
      'Version 2',
      'Alpha (closed)',
    ]);
    expect(
      within(screen.getByRole('group', { name: 'Closed' })).getByRole('menuitemcheckbox', { name: 'Alpha (closed)' }),
    ).toBeInTheDocument();
    await tick('Version 1');
    await tick('Alpha (closed)');
    expect(view.milestones).toEqual(['none', 'm1', 'm3']);
    for (const chip of ['No milestone', 'Milestone: Version 1', 'Milestone: Alpha'])
      expect(document.querySelector(`[data-filter-chip][aria-label="Remove filter ${chip}"]`)).not.toBeNull();
    const lines = [...document.querySelectorAll('p')].map((p) => p.textContent);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toStartWith('Version 1 · ');
    expect(lines[1]).toStartWith('Alpha (closed) · ');
  });

  test('a submenu’s search narrows its list, accents ignored, and says when nothing matches', async () => {
    await openMenu();
    openRow(/^Labels/);
    const field = await screen.findByRole('searchbox', { name: 'Search labels' });
    field.focus();
    await user.keyboard('elan');
    await waitFor(() => expect(screen.getAllByRole('menuitemcheckbox')).toHaveLength(1));
    await tick('Élan');
    expect(view.labels).toEqual(['l3']);
    await user.keyboard('x');
    expect(await screen.findByText('No label matches.')).toBeInTheDocument();
  });

  test('priority takes several, assignee and due one each, and blocked both of its two', async () => {
    await openMenu();
    openRow(/^Priority/);
    await tick('Urgent');
    await tick('High');
    openRow(/^Assignee/);
    await choose('Nobody');
    await choose('Me');
    openRow(/^Due/);
    await choose('Overdue');
    await choose('Any time');
    openRow(/^Blocked/);
    await tick('Blocked only');
    await tick('Waiting on other cards');
    expect(view).toEqual({
      ...EMPTY_VIEW,
      priorities: ['urgent', 'high'],
      assignee: 'me',
      blocked: true,
      waiting: true,
    });
    expect(screen.getByRole('menuitem', { name: 'Blocked 2' })).toBeInTheDocument();
  });
});
