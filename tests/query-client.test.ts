// Which failures the query cache retries: only the ones a second try may change.
import { describe, expect, test } from 'bun:test';
import { BoardError, NotFoundError, refused } from '@/db/refusal.ts';
import { ShownError } from '@/lib/errors.ts';
import { isFinal } from '@/query/client.ts';

describe('isFinal', () => {
  test('a refusal the database meant is final', () => {
    expect(isFinal(refused('move card', 'notGranted'))).toBe(true);
  });
  test('a missing row is final', () => {
    expect(isFinal(new NotFoundError('read card'))).toBe(true);
  });
  test('words meant for the person are final', () => {
    expect(isFinal(new ShownError('Signed out'))).toBe(true);
  });
  test('an unknown database error and a network failure are retried', () => {
    expect(isFinal(new BoardError('read board: connection reset'))).toBe(false);
    expect(isFinal(new TypeError('Failed to fetch'))).toBe(false);
  });
});
