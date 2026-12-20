import { expect, test } from 'bun:test';
import { buildRevision } from '../build/revision.ts';

const repo =
  (status: string) =>
  (...args: string[]) =>
    args[0] === 'rev-parse' ? 'abc1234' : status;

const noGit = () => {
  throw new Error('not a git repository');
};

test('Vercel’s commit sha wins, cut to seven characters, without asking git', () => {
  expect(buildRevision({ VERCEL_GIT_COMMIT_SHA: '0123456789abcdef' }, noGit)).toBe('0123456');
});

test('a clean tree gives the short sha', () => {
  expect(buildRevision({}, repo(''))).toBe('abc1234');
});

test('uncommitted changes mark the sha as a dev build', () => {
  expect(buildRevision({}, repo(' M src/styles.css'))).toBe('abc1234-dev');
});

test('no Vercel sha and no git gives null', () => {
  expect(buildRevision({ VERCEL_GIT_COMMIT_SHA: '' }, noGit)).toBeNull();
});
