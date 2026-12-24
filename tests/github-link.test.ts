import { describe, expect, test } from 'bun:test';
import {
  githubUrl,
  linkLabel,
  FULL_URL,
  ONLY_PULL_REQUESTS,
  parseGithubLink,
  parseGithubRepository,
  refusalWords,
  repositoryUrl,
  type GithubLink,
} from '../src/domain/github-link.ts';
import { sentence } from '../src/lib/utils.ts';
import { tFor } from './i18n-fixture.ts';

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
  test('reads a pull request', () => {
    expect(ok('https://github.com/salty-max/marrow/pull/12')).toEqual({
      owner: 'salty-max',
      repo: 'marrow',
      kind: 'pr',
      ref: '12',
    });
  });

  test('keeps a pull request whatever tab of it was pasted', () => {
    for (const suffix of ['/files', '/commits', '/commits/abc1234', '/checks', '/'])
      expect(ok(`https://github.com/o/r/pull/12${suffix}`)).toMatchObject({ kind: 'pr', ref: '12' });
  });

  test('drops the query string and the fragment', () => {
    expect(ok('https://github.com/o/r/pull/4/files?w=1#diff-abc')).toMatchObject({ kind: 'pr', ref: '4' });
    expect(ok('https://github.com/o/r/pull/3#issuecomment-99')).toMatchObject({ kind: 'pr', ref: '3' });
  });

  test('refuses the short owner/repo#12 form, which may name an issue', () => {
    expect(FULL_URL).toBe('paste the pull request URL');
    for (const input of ['salty-max/marrow#12', ' o/r#1 ']) expect(error(input)).toBe(FULL_URL);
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

  test('refuses issues, branches and commits for now, said in words', () => {
    expect(ONLY_PULL_REQUESTS).toBe('only pull request links for now');
    for (const input of [
      'https://github.com/o/r/issues/7',
      'https://github.com/o/r/tree/feature/x',
      'https://github.com/o/r/commit/abcdef1',
    ])
      expect(error(input)).toBe(ONLY_PULL_REQUESTS);
  });

  test('refuses any other host, scheme, port or credentials', () => {
    for (const input of [
      'https://gitlab.com/o/r/pull/1',
      'https://github.com.evil.test/o/r/pull/1',
      'https://evil.test/github.com/o/r/pull/1',
      'https://gist.github.com/o/r/pull/1',
      'https://github.com:8443/o/r/pull/1',
      'https://me:secret@github.com/o/r/pull/1',
      'javascript:alert(1)//github.com/o/r/pull/1',
      'data:text/html,<a href="https://github.com/o/r/pull/1">',
      'ftp://github.com/o/r/pull/1',
    ])
      expect(error(input)).toBe('not a GitHub pull request link');
  });

  test('refuses other GitHub pages', () => {
    for (const input of [
      'https://github.com/o/r',
      'https://github.com/o/r/pulls',
      'https://github.com/o/r/pull',
      'https://github.com/o/r/blob/main/README.md',
      'https://github.com/o',
    ])
      expect(parseGithubLink(input).ok).toBe(false);
  });

  test('refuses names outside what GitHub allows, said in words', () => {
    expect(error('https://github.com/-o/r/pull/1')).toBe('"-o" is not a GitHub account name');
    expect(error('https://github.com/o--x/r/pull/1')).toBe('"o--x" is not a GitHub account name');
    expect(error(`https://github.com/${'a'.repeat(40)}/r/pull/1`)).toContain('account name');
    expect(error('https://github.com/o_x/r/pull/1')).toContain('account name');
    expect(error('https://github.com/o/r%20x/pull/1')).toBe('"r x" is not a GitHub repository name');
    expect(error('https://github.com/o/r/pull/0')).toBe('"0" is not a pull request number');
    expect(error('https://github.com/o/r/pull/12a')).toContain('number');
    expect(error('')).toBe('paste a pull request link');
  });

  test('keeps dots, underscores and hyphens in a repository name', () => {
    expect(ok('https://github.com/o/my_repo.js-x/pull/1').repo).toBe('my_repo.js-x');
    expect(parseGithubLink('https://github.com/o/../pull/1').ok).toBe(false);
  });
});

describe('githubUrl and linkLabel', () => {
  test('rebuild one canonical URL and the reference GitHub writes', () => {
    expect(githubUrl(ok('github.com/o/r/pull/12/files?x=1#y'))).toBe('https://github.com/o/r/pull/12');
    expect(githubUrl(ok('https://www.github.com/o/r/pull/3'))).toBe('https://github.com/o/r/pull/3');
    expect(linkLabel(ok('https://github.com/o/r/pull/12'))).toBe('o/r#12');
    expect(githubUrl({ owner: 'o', repo: 'r', kind: 'issue', ref: '1' })).toBe('');
  });
});

const repo = (input: string): string => {
  const parsed = parseGithubRepository(input);
  if (!parsed.ok) throw new Error(`refused ${input}: ${parsed.error}`);
  return parsed.repository;
};
const refusal = (input: string): string => {
  const parsed = parseGithubRepository(input);
  if (parsed.ok) throw new Error(`accepted ${input}`);
  return parsed.error;
};

describe('parseGithubRepository', () => {
  test('reads owner/name as typed, trimmed', () => {
    expect(repo('salty-max/marrow')).toBe('salty-max/marrow');
    expect(repo('  jellycat-io/punaise \n')).toBe('jellycat-io/punaise');
    expect(repo('a/.github')).toBe('a/.github');
  });

  test('normalises a pasted GitHub URL', () => {
    for (const input of [
      'https://github.com/jellycat-io/punaise',
      'https://github.com/jellycat-io/punaise/',
      'https://github.com/jellycat-io/punaise.git',
      'http://www.github.com/jellycat-io/punaise.git/',
      'github.com/jellycat-io/punaise',
      'https://github.com/jellycat-io/punaise?tab=readme#top',
    ])
      expect(repo(input)).toBe('jellycat-io/punaise');
  });

  test('keeps the case it was given', () => {
    expect(repo('https://github.com/Jellycat-IO/Punaise')).toBe('Jellycat-IO/Punaise');
  });

  test('refuses deeper pages, other hosts and schemes', () => {
    for (const input of [
      'https://github.com/jellycat-io/punaise/pull/12',
      'https://github.com/jellycat-io/punaise/tree/main',
      'https://github.com/jellycat-io',
      'https://gitlab.com/jellycat-io/punaise',
      'https://github.com:8443/jellycat-io/punaise',
      'https://me:pw@github.com/jellycat-io/punaise',
      'javascript:alert(1)',
      'jellycat-io',
      'a/b/c',
      '',
      '   ',
    ])
      expect(refusal(input)).toContain('not a GitHub');
  });

  test('refuses names GitHub would refuse', () => {
    expect(refusal('-bad/repo')).toBe('"-bad" is not a GitHub account name');
    expect(refusal('a--b/repo')).toBe('"a--b" is not a GitHub account name');
    expect(refusal(`${'a'.repeat(40)}/repo`)).toContain('account name');
    expect(refusal('owner/..')).toBe('".." is not a GitHub repository name');
    expect(refusal('owner/has space')).toContain('not a GitHub');
    expect(refusal(`owner/${'r'.repeat(101)}`)).toContain('repository name');
    expect(refusal('owner/.git')).toBe('not a GitHub repository: use owner/name or its GitHub URL');
  });

  test('builds the repository page', () => {
    expect(repositoryUrl('jellycat-io/punaise')).toBe('https://github.com/jellycat-io/punaise');
  });
});

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');
const refused = (parsed: ReturnType<typeof parseGithubLink> | ReturnType<typeof parseGithubRepository>) => {
  if (parsed.ok) throw new Error('accepted');
  return parsed;
};

describe('refusalWords', () => {
  test('says in English what the server says, as a sentence', () => {
    for (const input of [
      '',
      'x'.repeat(2001),
      'o/r#12',
      'https://gitlab.com/o/r/pull/1',
      'https://github.com/o/r/issues/1',
      'https://github.com/-bad/r/pull/1',
      'https://github.com/o/has%20space/pull/1',
      'https://github.com/o/r/pull/0',
    ]) {
      const parsed = refused(parseGithubLink(input));
      expect(refusalWords(t, parsed.refusal)).toBe(sentence(parsed.error));
    }
    for (const input of ['', 'owner/.git', '-bad/repo', 'owner/..']) {
      const parsed = refused(parseGithubRepository(input));
      expect(refusalWords(t, parsed.refusal)).toBe(sentence(parsed.error));
    }
  });

  test('says it in French', () => {
    expect(refusalWords(fr, refused(parseGithubLink('')).refusal)).toBe('Collez un lien de pull request.');
    expect(refusalWords(fr, refused(parseGithubLink('https://github.com/-bad/r/pull/1')).refusal)).toBe(
      '«\u00a0-bad\u00a0» n’est pas un nom de compte GitHub.',
    );
  });
});
