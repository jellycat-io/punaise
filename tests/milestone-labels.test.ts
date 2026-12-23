import { describe, expect, test } from 'bun:test';
import { conversionEffect, milestoneLabels, milestoneNumber, offerLabels } from '../src/domain/milestone-labels.ts';

describe('milestone labels', () => {
  test('reads M<n> and Milestone <n>, case and spaces ignored', () => {
    expect(milestoneNumber('M1')).toBe(1);
    expect(milestoneNumber('m12')).toBe(12);
    expect(milestoneNumber(' Milestone 3 ')).toBe(3);
    expect(milestoneNumber('milestone4')).toBe(4);
    expect(milestoneNumber('M 5')).toBe(5);
    // ASCII only, as the database reads them: no other space, no other digit.
    for (const name of ['M', 'Mile 2', 'M1a', 'v1', 'Milestones 2', 'M-1', '1', 'M\u00a01', 'M\u0661'])
      expect(milestoneNumber(name)).toBeNull();
  });

  test('orders by number, then name', () => {
    const labels = [
      { id: 'c', name: 'M10' },
      { id: 'a', name: 'Milestone 2' },
      { id: 'b', name: 'm2' },
      { id: 'd', name: 'bug' },
      { id: 'e', name: 'M1' },
    ];
    expect(milestoneLabels(labels).map((l) => l.name)).toEqual(['M1', 'm2', 'Milestone 2', 'M10']);
  });

  test('offers two or more, only in a workspace with no milestone', () => {
    const two = [
      { id: 'a', name: 'M1' },
      { id: 'b', name: 'M2' },
    ];
    expect(offerLabels(two, 0)).toHaveLength(2);
    expect(offerLabels(two, 1)).toEqual([]);
    expect(
      offerLabels(
        [
          { id: 'a', name: 'M1' },
          { id: 'x', name: 'bug' },
        ],
        0,
      ),
    ).toEqual([]);
  });

  test('counts the cards each label carries and names the cards that carry several', () => {
    const effect = conversionEffect(
      ['m1', 'm2'],
      [
        { id: '1', title: 'Both', labelIds: ['m2', 'm1'] },
        { id: '2', title: 'Second', labelIds: ['m2', 'bug'] },
        { id: '3', title: 'Neither', labelIds: ['bug'] },
      ],
    );
    expect([...effect.counts]).toEqual([
      ['m1', 1],
      ['m2', 2],
    ]);
    expect(effect.shared.map((s) => [s.card.title, s.label])).toEqual([['Both', 'm1']]);
  });
});
