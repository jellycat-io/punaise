// The landing page's pin field, as numbers: how the light moves, how far it lifts a pin, and
// where pins are left out. The canvas in src/features/landing/pin-field.tsx draws from these, and
// tests/contrast.test.ts measures the copy over the glow at its peak.

/** Pin holes every GAP px; within RADIUS of the light they lift into pin heads. */
export const GAP = 28;
export const RADIUS = 210;

/** The glow's opacity at its centre, in the brand violet over the page: the most the copy sits on. */
export const GLOW_ALPHA = { light: 0.14, dark: 0.22 } as const;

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
