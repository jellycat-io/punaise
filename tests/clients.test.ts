import { expect, test } from 'bun:test';
import { knownClient } from '../src/domain/clients.ts';

test('Claude Code by its name, with or without the server it registered for', () => {
  expect(knownClient('Claude Code')).toBe('claude');
  expect(knownClient('claude code')).toBe('claude');
  expect(knownClient('Claude Code (punaise)')).toBe('claude');
});

test('Codex by its name, any case', () => {
  expect(knownClient('Codex')).toBe('codex');
  expect(knownClient('CODEX')).toBe('codex');
});

test('a name that only contains a known one is not known', () => {
  for (const name of [
    'Claude Code Helper',
    'Not Claude Code',
    'Codex CLI',
    'Claude',
    'Claude Code (a) (b)',
    'Punaise debug client',
  ])
    expect(knownClient(name)).toBeNull();
});
