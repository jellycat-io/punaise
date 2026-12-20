import { describe, expect, test } from 'bun:test';
import {
  githubUrl,
  isBranch,
  linkLabel,
  parseGithubLink,
  shortRef,
  type GithubLink,
} from '../src/domain/github-link.ts';

const ok = (input: string): GithubLink => {
  const parsed = parseGithubLink(input);
  if (!parsed.ok) throw new Error(`refused ${input}: ${parsed.error}`);
  return parsed.link;
};
const error = (input: string): string => {
  const parsed = parseGithubLink(input);
  if (parsed.ok) throw new Error(`accepted ${input}`);
  return parsed.error;
};

describe('parseGithubLink', () => {
  test('reads issues, pull requests, branches and commits', () => {
    expect(ok('https://github.com/salty-max/marrow/issues/7')).toEqual({
      owner: 'salty-max',
      repo: 'marrow',
      kind: 'issue',
      ref: '7',
    });
    expect(ok('https://github.com/salty-max/marrow/pull/12')).toMatchObject({ kind: 'pr', ref: '12' });
    expect(ok('https://github.com/salty-max/marrow/tree/main')).toMatchObject({ kind: 'branch', ref: 'main' });
    expect(ok('https://github.com/salty-max/marrow/commit/ABCDEF1234567')).toMatchObject({
      kind: 'commit',
      ref: 'abcdef1234567',
    });
  });

  test('keeps a pull request whatever tab of it was pasted', () => {
    for (const suffix of ['/files', '/commits', '/commits/abc1234', '/checks', '/'])
      expect(ok(`https://github.com/o/r/pull/12${suffix}`)).toMatchObject({ kind: 'pr', ref: '12' });
  });

  test('a branch keeps its slashes, encoded or not', () => {
    expect(ok('https://github.com/o/r/tree/feature/card-links').ref).toBe('feature/card-links');
    expect(ok('https://github.com/o/r/tree/feature%2Fcard-links').ref).toBe('feature/card-links');
    expect(ok('https://github.com/o/r/tree/fix%2312').ref).toBe('fix#12');
  });

  test('drops the query string and the fragment', () => {
    expect(ok('https://github.com/o/r/issues/3#issuecomment-99')).toMatchObject({ kind: 'issue', ref: '3' });
    expect(ok('https://github.com/o/r/pull/4/files?w=1#diff-abc')).toMatchObject({ kind: 'pr', ref: '4' });
    expect(ok('https://github.com/o/r/tree/main?tab=readme')).toMatchObject({ kind: 'branch', ref: 'main' });
  });

  test('reads the short owner/repo#12 form as a number, issue or PR unknown', () => {
    expect(ok('salty-max/marrow#12')).toEqual({ owner: 'salty-max', repo: 'marrow', kind: 'number', ref: '12' });
  });

  test('accepts www, http, a missing scheme and surrounding spaces', () => {
    for (const input of [
      'https://www.github.com/o/r/pull/1',
      'http://github.com/o/r/pull/1',
      'github.com/o/r/pull/1',
      '  https://GitHub.com/o/r/pull/1  ',
    ])
      expect(ok(input)).toEqual({ owner: 'o', repo: 'r', kind: 'pr', ref: '1' });
  });

  test('refuses any other host, scheme, port or credentials', () => {
    for (const input of [
      'https://gitlab.com/o/r/issues/1',
      'https://github.com.evil.test/o/r/issues/1',
      'https://evil.test/github.com/o/r/issues/1',
      'https://gist.github.com/o/r/issues/1',
      'https://github.com:8443/o/r/issues/1',
      'https://me:secret@github.com/o/r/issues/1',
      'javascript:alert(1)//github.com/o/r/issues/1',
      'data:text/html,<a href="https://github.com/o/r/issues/1">',
      'ftp://github.com/o/r/issues/1',
    ])
      expect(error(input)).toBe('not a GitHub issue, pull request, branch or commit link');
  });

  test('refuses other GitHub pages', () => {
    for (const input of [
      'https://github.com/o/r',
      'https://github.com/o/r/issues',
      'https://github.com/o/r/pulls',
      'https://github.com/o/r/issues/1/extra',
      'https://github.com/o/r/blob/main/README.md',
      'https://github.com/o',
    ])
      expect(parseGithubLink(input).ok).toBe(false);
  });

  test('refuses names outside what GitHub allows, said in words', () => {
    expect(error('https://github.com/-o/r/issues/1')).toBe('"-o" is not a GitHub account name');
    expect(error('https://github.com/o--x/r/issues/1')).toBe('"o--x" is not a GitHub account name');
    expect(error(`https://github.com/${'a'.repeat(40)}/r/issues/1`)).toContain('account name');
    expect(error('https://github.com/o_x/r/issues/1')).toContain('account name');
    expect(error('https://github.com/o/r%20x/issues/1')).toBe('"r x" is not a GitHub repository name');
    expect(error('https://github.com/o/r/issues/0')).toBe('"0" is not an issue or pull request number');
    expect(error('https://github.com/o/r/pull/12a')).toContain('number');
    expect(error('https://github.com/o/r/commit/abc')).toContain('commit sha');
    expect(error('o/r#0')).toContain('number');
    expect(error('')).toBe('paste a GitHub link');
  });

  test('keeps dots, underscores and hyphens in a repository name', () => {
    expect(ok('https://github.com/o/my_repo.js-x/issues/1').repo).toBe('my_repo.js-x');
    expect(parseGithubLink('https://github.com/o/../issues/1').ok).toBe(false);
  });
});

describe('isBranch', () => {
  test("follows git's ref-name rules", () => {
    for (const name of ['main', 'feature/x', 'fix#12', 'v1.2', 'a_b-c', "it's(ok)!", '😀'.repeat(200)])
      expect(isBranch(name)).toBe(true);
    for (const name of [
      '',
      'a b',
      'a..b',
      'a~1',
      'a^',
      'a:b',
      'a?',
      'a*',
      'a[b',
      'a\\b',
      'a@{1}',
      '@',
      '/a',
      'a/',
      'a//b',
      '.a',
      'a/.b',
      'a.lock',
      'a.lock/b',
      'a.',
      'a\u0007',
      'a\u0085b',
      'x'.repeat(256),
      '😀'.repeat(256),
    ])
      expect(isBranch(name)).toBe(false);
  });
});

describe('githubUrl and labels', () => {
  test('rebuilds one canonical URL from the parts', () => {
    expect(githubUrl(ok('github.com/o/r/pull/12/files?x=1#y'))).toBe('https://github.com/o/r/pull/12');
    expect(githubUrl(ok('o/r#12'))).toBe('https://github.com/o/r/issues/12');
    expect(githubUrl(ok('https://www.github.com/o/r/issues/3'))).toBe('https://github.com/o/r/issues/3');
    expect(githubUrl(ok('https://github.com/o/r/tree/feature%2Fx%23y'))).toBe(
      'https://github.com/o/r/tree/feature/x%23y',
    );
    expect(githubUrl(ok('https://github.com/o/r/commit/ABCDEF1'))).toBe('https://github.com/o/r/commit/abcdef1');
  });

  test('labels each kind the way GitHub writes references', () => {
    expect(linkLabel(ok('https://github.com/o/r/pull/12'))).toBe('o/r#12');
    expect(linkLabel(ok('https://github.com/o/r/tree/feature/x'))).toBe('o/r@feature/x');
    expect(linkLabel(ok('https://github.com/o/r/commit/abcdef1234567890'))).toBe('o/r@abcdef1');
    expect(shortRef({ kind: 'pr', ref: '12' })).toBe('#12');
    expect(shortRef({ kind: 'commit', ref: 'abcdef1234567890' })).toBe('abcdef1');
    expect(shortRef({ kind: 'branch', ref: 'main' })).toBe('main');
  });
});
