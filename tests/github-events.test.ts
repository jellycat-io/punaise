// What a webhook delivery asks of Punaise, from trimmed copies of GitHub's payloads.
import { expect, test } from 'bun:test';
import { prState, readDelivery, summarizeChecks } from '../server/github-events.ts';

const fixture = async (name: string) =>
  JSON.parse(await Bun.file(`${import.meta.dir}/fixtures/github/${name}.json`).text()) as Record<string, unknown>;
const marrow = { id: 9100000001, owner: 'salty-max', name: 'marrow' };
const HEAD = '1'.repeat(40);

test('a pull request’s opening and merge carry its state, head and time', async () => {
  expect(readDelivery('pull_request', await fixture('pull_request.opened'))).toEqual({
    kind: 'pull_request',
    installation: 9200000001,
    action: 'opened',
    repo: marrow,
    number: 12,
    state: 'open',
    headSha: HEAD,
    updatedAt: '2026-12-24T10:00:00Z',
  });
  expect(readDelivery('pull_request', await fixture('pull_request.closed-merged'))).toMatchObject({
    action: 'closed',
    state: 'merged',
  });
});

test('draft, closed and merged are told apart', () => {
  expect(prState({ state: 'open', draft: true })).toBe('draft');
  expect(prState({ state: 'open', draft: false })).toBe('open');
  expect(prState({ state: 'closed', merged: false, merged_at: null })).toBe('closed');
  expect(prState({ state: 'closed', merged_at: '2026-12-24T11:00:00Z' })).toBe('merged');
  expect(prState({ state: 'weird' })).toBeNull();
});

test('a check suite with no pull requests (a fork) still names its commit', async () => {
  expect(readDelivery('check_suite', await fixture('check_suite.completed'))).toEqual({
    kind: 'checks',
    installation: 9200000001,
    repo: marrow,
    headSha: HEAD,
  });
});

test('installation events carry the account and repositories', async () => {
  expect(readDelivery('installation', await fixture('installation.created'))).toEqual({
    kind: 'installation',
    installation: 9200000001,
    action: 'created',
    account: 'salty-max',
    accountType: 'User',
    repos: [marrow],
  });
  expect(readDelivery('installation_repositories', await fixture('installation_repositories.removed'))).toEqual({
    kind: 'installation',
    installation: 9200000001,
    action: 'removed',
    account: 'jellycat-io',
    accountType: 'Organization',
    repos: [{ id: 9100000002, owner: 'jellycat-io', name: 'punaise' }],
  });
});

test('other events, actions and broken payloads ask nothing', async () => {
  const opened = await fixture('pull_request.opened');
  expect(readDelivery('push', opened)).toEqual({ ignore: 'event' });
  expect(readDelivery('pull_request', { ...opened, action: 'edited' })).toEqual({ ignore: 'action' });
  expect(readDelivery('pull_request', { ...opened, installation: undefined })).toMatchObject({
    ignore: expect.any(String),
  });
  const pr = opened.pull_request as Record<string, unknown>;
  expect(readDelivery('pull_request', { ...opened, pull_request: { ...pr, head: { sha: 'nope' } } })).toEqual({
    ignore: 'pull request',
  });
  const created = await fixture('installation.created');
  const installation = created.installation as Record<string, unknown>;
  expect(
    readDelivery('installation', {
      ...created,
      installation: { ...installation, account: { login: 'x', type: 'Enterprise' } },
    }),
  ).toEqual({ ignore: 'account' });
  expect(readDelivery('pull_request', null)).toEqual({ ignore: 'event' });
});

test('check runs count as passed, failed or running', () => {
  expect(
    summarizeChecks([
      { status: 'completed', conclusion: 'success' },
      { status: 'completed', conclusion: 'skipped' },
      { status: 'completed', conclusion: 'failure' },
      { status: 'completed', conclusion: 'timed_out' },
      { status: 'in_progress', conclusion: null },
      { status: 'queued' },
      { status: 'completed', conclusion: 'stale' },
      'junk',
    ]),
  ).toEqual({ passed: 2, failed: 2, running: 3 });
  expect(summarizeChecks(undefined)).toEqual({ passed: 0, failed: 0, running: 0 });
});
