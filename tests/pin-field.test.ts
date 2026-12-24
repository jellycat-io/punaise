import { expect, test } from 'bun:test';
import {
  COPY_MARGIN,
  ease,
  FIELD,
  HOLE_ALPHA,
  holeAlpha,
  HOLE_STEPS,
  holeStep,
  lift,
  LIFTED,
  motionFor,
  park,
  PIN,
  pinReach,
  RADIUS,
  scrollLight,
  stepAlpha,
  underCopy,
} from '../src/domain/pin-field.ts';

test('reduced motion holds still; a mouse leads the light; without hover the scroll does', () => {
  expect(motionFor({ reduced: true, hover: true })).toBe('still');
  expect(motionFor({ reduced: true, hover: false })).toBe('still');
  expect(motionFor({ reduced: false, hover: true })).toBe('pointer');
  expect(motionFor({ reduced: false, hover: false })).toBe('scroll');
});

test('the scroll light starts at the park spot and sweeps down and left, then stops', () => {
  expect(scrollLight(1000, 600, 0)).toEqual(park(1000, 600));
  const half = scrollLight(1000, 600, 300);
  const end = scrollLight(1000, 600, 600);
  expect(half.y).toBeGreaterThan(park(1000, 600).y);
  expect(end.x).toBeLessThan(half.x);
  expect(scrollLight(1000, 600, 5000)).toEqual(end);
  expect(scrollLight(1000, 600, -50)).toEqual(park(1000, 600));
});

test('a pin lifts most under the light and not at all past the radius', () => {
  expect(lift(0)).toBe(1);
  expect(lift(RADIUS)).toBe(0);
  expect(lift(RADIUS * 2)).toBe(0);
  expect(lift(RADIUS / 2)).toBeGreaterThan(0);
  expect(lift(RADIUS / 2)).toBeLessThan(1);
});

test('a lifted pin paints nothing past the margin it keeps from the copy', () => {
  expect(pinReach()).toBeLessThan(COPY_MARGIN);
  expect(PIN.hole + PIN.head + PIN.rise * 0.4).toBeLessThan(COPY_MARGIN);
});

test('no pin sits under the copy or its margin', () => {
  const box = { left: 100, top: 100, right: 300, bottom: 200 };
  expect(underCopy({ x: 200, y: 150 }, box)).toBe(true);
  expect(underCopy({ x: 100 - COPY_MARGIN, y: 150 }, box)).toBe(true);
  expect(underCopy({ x: 100 - COPY_MARGIN - 1, y: 150 }, box)).toBe(false);
  expect(underCopy({ x: 200, y: 150 }, null)).toBe(false);
});

test('the light eases toward its target and reports when it has settled', () => {
  const step = ease({ x: 0, y: 0 }, { x: 100, y: 0 });
  expect(step?.x).toBeCloseTo(12);
  expect(ease({ x: 99.9, y: 0 }, { x: 100, y: 0 })).toBeNull();
});

test('the holes fade out with distance from the light, so no dotted wallpaper is left', () => {
  expect(holeAlpha(RADIUS)).toBe(HOLE_ALPHA);
  expect(holeAlpha((RADIUS + FIELD) / 2)).toBeGreaterThan(0);
  expect(holeAlpha((RADIUS + FIELD) / 2)).toBeLessThan(HOLE_ALPHA);
  expect(holeAlpha(FIELD)).toBe(0);
  expect(holeAlpha(FIELD * 3)).toBe(0);
});

test('the nearest hole, just past the lifted pins, is drawn in the top step at HOLE_ALPHA', () => {
  let nearest = 0;
  while (lift(nearest) >= LIFTED) nearest += 0.5;
  expect(holeStep(nearest)).toBe(HOLE_STEPS - 1);
  expect(stepAlpha(HOLE_STEPS - 1)).toBeCloseTo(HOLE_ALPHA);
  expect(stepAlpha(0)).toBeCloseTo(HOLE_ALPHA / HOLE_STEPS);
});

test('a hole’s step never rises with distance, and is -1 at FIELD and past it', () => {
  let previous = holeStep(RADIUS);
  for (let d = RADIUS; d <= FIELD * 1.2; d += 1) {
    const step = holeStep(d);
    expect(step).toBeLessThanOrEqual(previous);
    expect(step).toBeGreaterThanOrEqual(-1);
    previous = step;
  }
  expect(holeStep(FIELD)).toBe(-1);
});
