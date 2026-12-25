import { describe, expect, test } from 'bun:test';
import { claudeCommand, codexPrompt } from '../src/domain/agent-handoff.ts';

const link = 'https://punaise.test/w/ws/c/card';

describe('what an agent is given', () => {
  test("Claude Code gets the plugin's pickup command, Codex one line that names the tool", () => {
    expect(claudeCommand(link)).toBe('/punaise:pickup https://punaise.test/w/ws/c/card');
    expect(codexPrompt(link)).toContain(link);
    expect(codexPrompt(link)).toContain('read_card');
    expect(codexPrompt(link)).not.toContain('\n');
  });
});
