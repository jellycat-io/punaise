import { expect, test } from 'bun:test';
import { clientShortName, clientSource, knownClient } from '../src/domain/clients.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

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

test('a claim names Claude Code without its plugin, any other client whole', () => {
  expect(clientShortName('Claude Code (plugin:punaise:punaise)')).toBe('Claude Code');
  for (const name of [
    'Claude Code',
    'Claude Code (punaise)',
    'Codex',
    'My agent (plugin:mine)',
    'Punaise debug client',
  ])
    expect(clientShortName(name)).toBe(name);
});

const CLAUDE_AI = 'https://claude.ai/api/mcp/auth_callback';

test('Claude.ai or Desktop by its callback, whatever its name', () => {
  expect(clientSource(t, CLAUDE_AI)).toBe('Claude.ai or Desktop');
  expect(clientSource(t, 'https://claude.com/api/mcp/auth_callback')).toBe('Claude.ai or Desktop');
  expect(clientSource(t, `${CLAUDE_AI},https://claude.com/api/mcp/auth_callback`)).toBe('Claude.ai or Desktop');
});

test('no source when the registration does not settle it', () => {
  for (const uris of [
    null,
    '',
    'https://evil.test/api/mcp/auth_callback',
    `${CLAUDE_AI},https://evil.test/cb`,
    'https://claude.ai.evil.test/api/mcp/auth_callback',
    'http://claude.ai/api/mcp/auth_callback',
    'http://localhost:64262/callback',
    'http://127.0.0.1:49403/callback/jo3oVAWQjNhp',
  ])
    expect(clientSource(t, uris)).toBeNull();
});

test('French names the Claude.ai source in French', () => {
  expect(clientSource(fr, CLAUDE_AI)).toBe('Claude.ai ou Desktop');
});
