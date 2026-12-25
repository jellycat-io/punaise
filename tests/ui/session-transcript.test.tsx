// The landing page's transcript: two sessions, the main calls shown, the others behind one
// disclosure that opens them in place, by keyboard.
import { describe, expect, test } from 'bun:test';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionTranscript } from '@/features/landing/session-transcript.tsx';

const calls = () => screen.getAllByRole('listitem').map((li) => li.textContent ?? '');

describe('landing session transcript', () => {
  test('Claude Code’s session and then Codex’s, each under its own heading', () => {
    render(<SessionTranscript />);
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual([
      'Session 1Claude Code',
      'Session 2Codex',
    ]);
  });

  test('six main calls show, from next_card to the move that goes through, with the refusal between', () => {
    render(<SessionTranscript />);
    const shown = calls();
    expect(shown).toHaveLength(6);
    expect(shown[0]).toContain('next_card');
    expect(shown[1]).toContain('Refused: 1 of 3 acceptance criteria is unmet');
    expect(shown[2]).toContain('comment_on_card');
    expect(shown[3]).toContain('read_card');
    expect(shown.at(-1)).toContain('Moved. Claim released.');
  });

  test('the disclosure opens every call in place, and closes them again', async () => {
    const user = userEvent.setup();
    render(<SessionTranscript />);
    const toggle = screen.getByRole('button', { name: 'View all 12 MCP calls' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    for (const id of toggle.getAttribute('aria-controls')!.split(' '))
      expect(document.getElementById(id)).not.toBeNull();
    toggle.focus();
    await user.keyboard('{Enter}');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(calls()).toHaveLength(12);
    const claude = within(screen.getByRole('region', { name: /^Session 1/ })).getAllByRole('listitem');
    expect(claude.map((li) => li.textContent)[1]).toContain('move_card In progress');
    await user.keyboard(' ');
    expect(calls()).toHaveLength(6);
  });
});
