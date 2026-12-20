import { expect, test } from 'bun:test';
import { cardLink, parseCardRef } from '../src/domain/card-ref.ts';

const ws = '11111111-2222-3333-4444-555555555555';
const card = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

test('a card is named by its id or its board link', () => {
  expect(parseCardRef(card)).toBe(card);
  expect(parseCardRef(` ${card.toUpperCase()} `)).toBe(card);
  expect(parseCardRef(`https://punaise.app/w/${ws}/c/${card}`)).toBe(card);
  expect(parseCardRef(`http://127.0.0.1:5173/w/${ws}/c/${card}?tab=1`)).toBe(card);
});

test('anything else is no card', () => {
  expect(parseCardRef('fix the bug')).toBeNull();
  expect(parseCardRef(`https://punaise.app/w/${ws}`)).toBeNull();
  expect(parseCardRef(`${card}x`)).toBeNull();
});

test('the link the board shows round-trips', () => {
  const link = cardLink('http://127.0.0.1:5173/', ws, card);
  expect(link).toBe(`http://127.0.0.1:5173/w/${ws}/c/${card}`);
  expect(parseCardRef(link)).toBe(card);
});
