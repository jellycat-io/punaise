import { expect, test } from 'bun:test';
import { dropSlot, positionBetween } from '../src/db/board.ts';

const NOW = 1_800_000_000;

test('a card dropped in an empty column sorts as a new card would', () => {
  expect(positionBetween(undefined, undefined, NOW)).toBe(NOW);
});

test('a card dropped last sorts after the last card, and no earlier than now', () => {
  expect(positionBetween(100, undefined, NOW)).toBe(NOW);
  expect(positionBetween(NOW + 5, undefined, NOW)).toBe(NOW + 6);
});

test('a card dropped first sorts before the first card', () => {
  expect(positionBetween(undefined, 100, NOW)).toBe(99);
});

test('a card dropped between two cards takes the midpoint', () => {
  const p = positionBetween(100, 101, NOW);
  expect(p).toBeGreaterThan(100);
  expect(p).toBeLessThan(101);
});

const column = [
  { id: 'a', position: 10 },
  { id: 'b', position: 20 },
  { id: 'c', position: 30 },
];
const ids = (slot: ReturnType<typeof dropSlot<{ id: string }>>) => slot && [slot.above?.id, slot.below?.id];

test('a card dropped where it already is does not move', () => {
  expect(dropSlot(column, 'b', 1)).toBeNull();
});

test('a card moved down by one lands between its old next and the card after', () => {
  expect(ids(dropSlot(column, 'a', 1))).toEqual(['b', 'c']);
});

test('a card moved up by one lands between the two cards above it', () => {
  expect(ids(dropSlot(column, 'c', 1))).toEqual(['a', 'b']);
});

test('a card moved to the top of its own column has no card above it', () => {
  expect(ids(dropSlot(column, 'c', 0))).toEqual([undefined, 'a']);
});

test('a card from another column takes the slot at its index', () => {
  expect(ids(dropSlot(column, 'x', 0))).toEqual([undefined, 'a']);
  expect(ids(dropSlot(column, 'x', 2))).toEqual(['b', 'c']);
  expect(ids(dropSlot(column, 'x', 3))).toEqual(['c', undefined]);
});
