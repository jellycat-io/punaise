import { expect, test } from 'bun:test';
import type { BoardCard } from '../src/db/board.ts';
import { tileLinksWords } from '../src/features/board/tile.ts';
import { tFor } from './i18n-fixture.ts';

type Links = BoardCard['links'];
type State = 'open' | 'draft' | 'merged' | 'closed';
const link = (ref: string, state?: State, checks: 'failing' | null = null) =>
  ({ ref, status: state ? { state, checks } : null }) as Links[number];

const say = (lang: 'en' | 'fr', links: Links) => tileLinksWords(tFor(lang, 'card'), tFor(lang, 'words'), links);

test('one pull request is named by its number, with its state when it is known', () => {
  expect(say('en', [])).toBe('');
  expect(say('en', [link('14')])).toBe('PR #14');
  expect(say('en', [link('14', 'merged')])).toBe('PR #14, merged');
  expect(say('fr', [link('14', 'open')])).toBe('PR #14, ouverte');
});

test('several are counted, and a state is said of the one pull request it belongs to', () => {
  const two = [link('1', 'merged'), link('2', 'open', 'failing')];
  const oneUnknown = [link('1'), link('2', 'merged')];
  expect(say('en', [link('1'), link('2')])).toBe('2 pull requests');
  expect(say('en', two)).toBe('2 pull requests, PR #2 open, checks failing');
  expect(say('fr', two)).toBe('2 pull requests, PR #2 ouverte, vérifications en échec');
  expect(say('en', oneUnknown)).toBe('2 pull requests, PR #2 merged');
});

test('the French priority reads as one phrase, with no capital inside it', () => {
  const t = tFor('fr', 'board');
  expect<string>(t('tile.priority.urgent')).toBe('Priorité urgente');
  expect<string>(t('tile.priority.low')).toBe('Priorité basse');
});
