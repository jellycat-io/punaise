// Dependencies as the board reads them: open blockers, the loop check, the words.
import { describe, expect, test } from 'bun:test';
import { openBlockers, waitingWords, wouldLoop } from '../src/domain/dependencies.ts';
import { tFor } from './i18n-fixture.ts';

const t = tFor('en', 'words');
const fr = tFor('fr', 'words');

const link = (card_id: string, blocker_id: string) => ({ card_id, blocker_id });

describe('openBlockers', () => {
  test('counts the open ones only', () => {
    expect(openBlockers({ blocked_by: [{ open: true }, { open: false }, { open: true }] })).toBe(2);
    expect(openBlockers({ blocked_by: [] })).toBe(0);
  });
});

describe('wouldLoop', () => {
  test('a card on itself, a direct and a longer loop', () => {
    const links = [link('a', 'b'), link('b', 'c')];
    expect(wouldLoop(links, 'a', 'a')).toBe(true);
    expect(wouldLoop(links, 'b', 'a')).toBe(true);
    expect(wouldLoop(links, 'c', 'a')).toBe(true);
  });

  test('a diamond, a separate chain and a cycle elsewhere are no loop here', () => {
    const links = [link('a', 'b'), link('a', 'c'), link('b', 'd'), link('c', 'd'), link('x', 'y'), link('y', 'x')];
    expect(wouldLoop(links, 'a', 'd')).toBe(false);
    expect(wouldLoop(links, 'd', 'x')).toBe(false);
    expect(wouldLoop(links, 'd', 'a')).toBe(true);
  });
});

describe('waitingWords', () => {
  test('short for the tile, long for its description', () => {
    expect(waitingWords(t, 2)).toBe('Waiting on 2');
    expect(waitingWords(t, 1, true)).toBe('Waiting on 1 card');
    expect(waitingWords(t, 3, true)).toBe('Waiting on 3 cards');
    expect(waitingWords(fr, 2)).toBe('Attend 2');
    expect(waitingWords(fr, 1, true)).toBe('Attend 1 carte');
    expect(waitingWords(fr, 3, true)).toBe('Attend 3 cartes');
  });
});
