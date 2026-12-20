import { expect, test } from 'bun:test';
import { dropPosition, positionBetween } from '../src/db/board.ts';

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

test('a card dropped where it already is does not move', () => {
  expect(dropPosition(column, 'b', 1, NOW)).toBeNull();
});

test('a card moved down by one lands between its old next and the card after', () => {
  expect(dropPosition(column, 'a', 1, NOW)).toBe(25);
});

test('a card moved up by one lands between the two cards above it', () => {
  expect(dropPosition(column, 'c', 1, NOW)).toBe(15);
});

test('a card moved to the top of its own column lands before the first card', () => {
  expect(dropPosition(column, 'c', 0, NOW)).toBe(9);
});

test('a card from another column takes the slot at its index', () => {
  expect(dropPosition(column, 'x', 0, NOW)).toBe(9);
  expect(dropPosition(column, 'x', 2, NOW)).toBe(25);
  expect(dropPosition(column, 'x', 3, NOW)).toBe(NOW);
});
