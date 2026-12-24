// The landing page's pin field, as numbers: how the light moves, how far it lifts a pin, and
// where pins are left out. The canvas in src/features/landing/pin-field.tsx draws from these.

/** Pin holes every GAP px; within RADIUS of the light they lift into pin heads. */
export const GAP = 28;
export const RADIUS = 210;

/**
 * The holes show only around the light: at HOLE_ALPHA next to the lifted pins and out to RADIUS,
 * fading to nothing at FIELD, so the hero reads as a patch of corkboard under a lamp, not a dotted
 * wallpaper. No wash is painted, so the copy sits on the plain page colour.
 */
export const FIELD = RADIUS * 2.6;
export const HOLE_ALPHA = 0.2;

/** A hole's opacity at `distance` from the light: HOLE_ALPHA up to RADIUS, 0 from FIELD, smooth between. */
export function holeAlpha(distance: number): number {
  const t = Math.min(1, Math.max(0, (FIELD - distance) / (FIELD - RADIUS)));
  return HOLE_ALPHA * t * t * (3 - 2 * t);
}

/** The holes are drawn in this many opacity steps, one path each. */
export const HOLE_STEPS = 8;

/** The step a hole at `distance` is drawn in, 0 to HOLE_STEPS - 1, or -1 for too faint to draw. */
export const holeStep = (distance: number): number => Math.round((holeAlpha(distance) / HOLE_ALPHA) * HOLE_STEPS) - 1;

/** The opacity a step is drawn at. */
export const stepAlpha = (step: number): number => (HOLE_ALPHA * (step + 1)) / HOLE_STEPS;

/** Below this lift a point is drawn as a hole, at or above it as a lifted pin. */
export const LIFTED = 0.02;

/**
 * A pin's sizes in px at full lift: the hole's radius, what the head and the shadow add to it, and
 * how far the pin rises (its shadow falls `rise` away from the light, then `rise / 2` down, so at
 * most `1.5 × rise` from the pin when the light is straight above it).
 */
export const PIN = { hole: 1.4, head: 3, shadow: 2.2, rise: 4 } as const;

/** How far from its centre a fully lifted pin paints anything: its shadow, at the far side. */
export const pinReach = (): number => PIN.rise * 1.5 + PIN.hole + PIN.shadow;

/** Pins keep this far from the copy's box, past their reach, so nothing ever sits under a letter. */
export const COPY_MARGIN = 12;

export type Motion = 'still' | 'pointer' | 'scroll';
export type Point = { x: number; y: number };
export type Box = { left: number; top: number; right: number; bottom: number };

/**
 * Reduced motion keeps the light still; a mouse moves it; without hover it follows the scroll,
 * so it only ever moves when the person does (WCAG 2.2.2).
 */
export const motionFor = ({ reduced, hover }: { reduced: boolean; hover: boolean }): Motion =>
  reduced ? 'still' : hover ? 'pointer' : 'scroll';

/** Where the light rests: upper right of the hero. */
export const park = (width: number, height: number): Point => ({ x: width * 0.72, y: height * 0.38 });

/**
 * The light for a scroll offset: at the park spot when the hero is at the top, sweeping down and
 * to the left as the hero scrolls away.
 */
export function scrollLight(width: number, height: number, scrolled: number): Point {
  const p = Math.min(Math.max(scrolled / Math.max(height, 1), 0), 1);
  return { x: width * (0.5 + 0.22 * Math.cos(p * Math.PI)), y: height * (0.38 + 0.5 * p) };
}

/** How much a pin at `distance` from the light lifts, 0 to 1, smooth at both ends. */
export function lift(distance: number): number {
  const t = Math.max(0, 1 - distance / RADIUS);
  return t * t * (3 - 2 * t);
}

/** Whether a pin at `point` would sit under the copy, its margin included. */
export const underCopy = ({ x, y }: Point, box: Box | null): boolean =>
  !!box &&
  x >= box.left - COPY_MARGIN &&
  x <= box.right + COPY_MARGIN &&
  y >= box.top - COPY_MARGIN &&
  y <= box.bottom + COPY_MARGIN;

/** One step of the light toward its target; null once it has settled, so the loop can stop. */
export function ease(light: Point, target: Point, rate = 0.12): Point | null {
  const dx = target.x - light.x;
  const dy = target.y - light.y;
  if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) return null;
  return { x: light.x + dx * rate, y: light.y + dy * rate };
}
