import { expect, test } from 'bun:test';
import { githubAvatar, initials } from '../src/domain/avatar.ts';

test('a GitHub avatar URL passes as it is', () => {
  const url = 'https://avatars.githubusercontent.com/u/123?v=4';
  expect(githubAvatar(url)).toBe(url);
});

test('any other host, scheme, port or credentials gives null', () => {
  for (const url of [
    'http://avatars.githubusercontent.com/u/1',
    'https://avatars.githubusercontent.com.evil.test/u/1',
    'https://evil.test/avatars.githubusercontent.com/u/1',
    'https://avatars.githubusercontent.com:8443/u/1',
    'https://user:pass@avatars.githubusercontent.com/u/1',
    'javascript:alert(1)',
    'not a url',
    '',
    null,
    undefined,
  ])
    expect(githubAvatar(url)).toBeNull();
});

test('initials take the first and last words', () => {
  expect(initials('Maxime Blanc')).toBe('MB');
  expect(initials('ada lovelace byron')).toBe('AB');
  expect(initials('salty-max')).toBe('SM');
  expect(initials('max')).toBe('M');
  expect(initials('élise')).toBe('É');
});

test('initials keep a letter outside the BMP and a decomposed accent whole', () => {
  expect(initials('𠮷田')).toBe('𠮷');
  expect(initials('E\u0301lise')).toBe('É');
});

test('a name with no letter or digit has no initials', () => {
  expect(initials('  -- ')).toBeNull();
});
