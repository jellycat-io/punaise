import { expect, test } from 'bun:test';
import { boardPath, cardPath, matchRoute } from '../src/app/routes.ts';

const ws = '11111111-2222-3333-4444-555555555555';
const card = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

test('a card link opens the board with the card', () => {
  expect(matchRoute(`/w/${ws}/c/${card}`)).toEqual({ name: 'board', workspaceId: ws, cardId: card });
  expect(matchRoute(`/w/${ws}/`)).toEqual({ name: 'board', workspaceId: ws, cardId: null });
});

test('a workspace has a settings page under its board', () => {
  expect(matchRoute(`/w/${ws}/settings`)).toEqual({ name: 'workspace-settings', workspaceId: ws });
  expect(matchRoute(`/w/${ws}/settings/`)).toEqual({ name: 'workspace-settings', workspaceId: ws });
});

test('the consent page reads its authorization id from the query', () => {
  expect(matchRoute('/oauth/consent', '?authorization_id=abc')).toEqual({ name: 'consent', authorizationId: 'abc' });
  expect(matchRoute('/oauth/consent')).toEqual({ name: 'consent', authorizationId: null });
});

test('the account page and the two notices have their own paths', () => {
  expect(matchRoute('/privacy')).toEqual({ name: 'privacy' });
  expect(matchRoute('/legal/')).toEqual({ name: 'legal' });
  expect(matchRoute('/account')).toEqual({ name: 'account' });
});

test('each docs page has its own path under /docs, and nothing else there does', () => {
  expect(matchRoute('/docs/setup')).toEqual({ name: 'doc', slug: 'setup' });
  expect(matchRoute('/docs/permissions/')).toEqual({ name: 'doc', slug: 'permissions' });
  expect(matchRoute('/docs')).toEqual({ name: 'not-found' });
  expect(matchRoute('/docs/auth')).toEqual({ name: 'not-found' });
});

test('signing in has its own path', () => {
  expect(matchRoute('/sign-in')).toEqual({ name: 'sign-in' });
  expect(matchRoute('/sign-in/', '?code=abc')).toEqual({ name: 'sign-in' });
});

test('anything else is home, connections or not found', () => {
  expect(matchRoute('/')).toEqual({ name: 'home' });
  expect(matchRoute('/connections')).toEqual({ name: 'connections' });
  expect(matchRoute('/w/not-a-uuid')).toEqual({ name: 'not-found' });
});

test("a card opened from a filtered board keeps the board's query string, both ways", () => {
  const search = 'label=x&sort=priority';
  expect(cardPath(ws, card, search)).toBe(`/w/${ws}/c/${card}?${search}`);
  expect(cardPath(ws, card, `?${search}`)).toBe(`/w/${ws}/c/${card}?${search}`);
  expect(boardPath(ws, `?${search}`)).toBe(`/w/${ws}?${search}`);
  expect(boardPath(ws)).toBe(`/w/${ws}`);
  expect(boardPath(ws, '?')).toBe(`/w/${ws}`);
  expect(matchRoute(`/w/${ws}/c/${card}`, `?${search}`)).toEqual({ name: 'board', workspaceId: ws, cardId: card });
});
