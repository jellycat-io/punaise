// WCAG 2.2 contrast of the theme tokens in src/styles.css, both themes: text pairs need
// 4.5:1 (1.4.3), boundaries and focus indicators 3:1 (1.4.11). A token change that drops a
// pair below its floor fails here.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

type Rgb = [number, number, number];

function tokens(css: string, selector: string): Record<string, string> {
  const block = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  return Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6})/gi)].map((m) => [m[1], m[2]]));
}

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;

const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].toSorted((x, y) => y - x) as [number, number];
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const WHITE: Rgb = [255, 255, 255];

for (const [theme, selector] of [
  ['light', ':root'],
  ['dark', '.dark'],
] as const) {
  const t = tokens(css, selector);
  const c = (name: string): Rgb => {
    const value = t[name] ?? tokens(css, ':root')[name];
    if (!value) throw new Error(`no --${name} in ${selector}`);
    return rgb(value);
  };
  const surfaces = ['background', 'card', 'column', 'muted'] as const;

  // [what, foreground, background, floor]
  const pairs: [string, Rgb, Rgb, number][] = [
    ...surfaces.map((s): [string, Rgb, Rgb, number] => [`foreground on ${s}`, c('foreground'), c(s), 4.5]),
    ...surfaces.map((s): [string, Rgb, Rgb, number] => [`muted text on ${s}`, c('muted-foreground'), c(s), 4.5]),
    ['muted text on a hovered ghost button', c('muted-foreground'), c('accent'), 4.5],
    ['primary button text', c('primary-foreground'), c('primary'), 4.5],
    ['agent badge on card', c('agent'), c('card'), 4.5],
    ['agent icon on background', c('agent'), c('background'), 3],
    ['error text on background', c('destructive'), c('background'), 4.5],
    ['error text on card', c('destructive'), c('card'), 4.5],
    ['destructive button text', c('destructive-foreground'), c('destructive'), 4.5],
    ['primary as text on background', c('primary'), c('background'), 4.5],
    ['focus ring on background', c('ring'), c('background'), 3],
    ['focus ring on card', c('ring'), c('card'), 3],
    ['field border on card', c('input'), c('card'), 3],
    ['field border on background', c('input'), c('background'), 3],
    ['field border on a column', c('input'), c('column'), 3],
  ];

  describe(`${theme} theme`, () => {
    for (const [what, fg, bg, floor] of pairs) {
      test(`${what} reaches ${floor}:1`, () => {
        expect(ratio(fg, bg)).toBeGreaterThanOrEqual(floor);
      });
    }
  });
}

test('the ratio matches WCAG’s reference values', () => {
  expect(ratio([0, 0, 0], WHITE)).toBe(21);
  expect(ratio([118, 118, 118], WHITE)).toBe(4.54);
});
