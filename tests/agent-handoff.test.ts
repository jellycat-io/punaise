import { describe, expect, test } from 'bun:test';
import { claudeCommand, claudeTerminalLink, codexAppLink, codexPrompt } from '../src/domain/agent-handoff.ts';

const link = 'https://punaise.test/w/ws/c/card';

describe('what an agent is given', () => {
  test("Claude Code gets the plugin's pickup command, Codex one line that names the tool", () => {
    expect(claudeCommand(link)).toBe('/punaise:pickup https://punaise.test/w/ws/c/card');
    expect(codexPrompt(link)).toContain(link);
    expect(codexPrompt(link)).toContain('read_card');
    expect(codexPrompt(link)).not.toContain('\n');
  });

  test('each link carries the same text, encoded, and the repository', () => {
    const claude = new URL(claudeTerminalLink(link, 'sgc/stargate'));
    expect(claude.protocol + '//' + claude.host).toBe('claude-cli://open');
    expect(Object.fromEntries(claude.searchParams)).toEqual({ repo: 'sgc/stargate', q: claudeCommand(link) });
    const codex = new URL(codexAppLink(link, 'sgc/stargate'));
    expect(codex.protocol + '//' + codex.host).toBe('codex://new');
    expect(Object.fromEntries(codex.searchParams)).toEqual({
      originUrl: 'https://github.com/sgc/stargate.git',
      prompt: codexPrompt(link),
    });
  });

  test('a space is %20, since a link handler may read a plus as itself', () => {
    expect(claudeTerminalLink(link, null)).not.toContain('+');
    expect(codexAppLink(link, null)).not.toContain('+');
  });

  test('without a repository, the link names none', () => {
    expect(new URL(claudeTerminalLink(link, null)).searchParams.has('repo')).toBe(false);
    expect(new URL(codexAppLink(link, null)).searchParams.has('originUrl')).toBe(false);
  });
});
