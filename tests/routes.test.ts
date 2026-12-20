import { expect, test } from 'bun:test';
import { matchRoute } from '../src/app/routes.ts';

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

test('anything else is home, connections or not found', () => {
  expect(matchRoute('/')).toEqual({ name: 'home' });
  expect(matchRoute('/connections')).toEqual({ name: 'connections' });
  expect(matchRoute('/w/not-a-uuid')).toEqual({ name: 'not-found' });
});
