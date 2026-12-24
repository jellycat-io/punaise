// WCAG 2.2 contrast of the theme tokens in src/styles.css, both themes: text pairs need
// 4.5:1 (1.4.3), boundaries and focus indicators 3:1 (1.4.11). A token change that drops a
// pair below its floor fails here. Known exception (docs/decisions.md, "Stock shadcn parts"): field
// edges, the ui parts' `ring-ring/50` focus rings, the hovered primary button and the destructive
// red on its own tint are shadcn's stock values, so the pins that held them at their floors are
// gone or relaxed.
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { LABEL_COLORS } from '../src/domain/label-palette.ts';
import { GLOW_ALPHA } from '../src/domain/pin-field.ts';

type Rgb = [number, number, number];

function tokens(css: string, selector: string): Record<string, string> {
  const block = new RegExp(`${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6}(?:[0-9a-f]{2})?)\b/gi)].map((m) => [m[1], m[2]]),
  );
}

const rgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as Rgb;
/** A `#rrggbbaa` token's alpha, 1 for `#rrggbb`. */
const alphaOf = (hex: string): number => (hex.length === 9 ? parseInt(hex.slice(7), 16) / 255 : 1);

const linear = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);

function luminance([r, g, b]: Rgb): number {
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** `top` at `alpha` over `bottom`, as Tailwind's `bg-x/30` paints it. */
const over = (top: Rgb, alpha: number, bottom: Rgb): Rgb =>
  top.map((v, i) => Math.round(v * alpha + bottom[i]! * (1 - alpha))) as Rgb;

/** Hue angle in degrees, 0 to 360. */
function hue([r, g, b]: Rgb): number {
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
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
  const hex = (name: string): string => {
    const value = t[name] ?? tokens(css, ':root')[name];
    if (!value) throw new Error(`no --${name} in ${selector}`);
    return value;
  };
  /** An opaque token. A translucent one is measured on its surface, through `fill`. */
  const c = (name: string): Rgb => {
    if (alphaOf(hex(name)) !== 1) throw new Error(`--${name} is translucent: measure it with fill()`);
    return rgb(hex(name));
  };
  /** `name` at `alpha` (`bg-input/30`) over `bottom`, its own alpha included. */
  const fill = (name: string, alpha: number, bottom: Rgb): Rgb =>
    over(rgb(hex(name)), alphaOf(hex(name)) * alpha, bottom);
  const surfaces = ['background', 'card', 'column', 'muted'] as const;

  // [what, foreground, background, floor]
  const pairs: [string, Rgb, Rgb, number][] = [
    ...surfaces.map((s): [string, Rgb, Rgb, number] => [`foreground on ${s}`, c('foreground'), c(s), 4.5]),
    ...surfaces.map((s): [string, Rgb, Rgb, number] => [`muted text on ${s}`, c('muted-foreground'), c(s), 4.5]),
    ['muted text on a hovered ghost button', c('muted-foreground'), c('accent'), 4.5],
    ['muted text on a popover', c('muted-foreground'), c('popover'), 4.5],
    ['card text', c('card-foreground'), c('card'), 4.5],
    ['popover text', c('popover-foreground'), c('popover'), 4.5],
    ['secondary button text', c('secondary-foreground'), c('secondary'), 4.5],
    ['highlighted menu item text', c('accent-foreground'), c('accent'), 4.5],
    ['primary button text', c('primary-foreground'), c('primary'), 4.5],
    ['agent badge on card', c('agent'), c('card'), 4.5],
    ['agent badge on a column', c('agent'), c('column'), 4.5],
    ['agent icon on background', c('agent'), c('background'), 3],
    // Known clients' badges and tiles: the name or glyph on the client's own fill.
    ['Claude Code badge text', c('client-claude-foreground'), c('client-claude'), 4.5],
    ['Codex badge text', c('client-codex-foreground'), c('client-codex'), 4.5],
    ['error text on background', c('destructive'), c('background'), 4.5],
    ['error text on card', c('destructive'), c('card'), 4.5],
    // The red as text never sits on a column or on a tint in Punaise's own markup (4.38:1 and
    // 4.01:1 in light): a column's errors (rename, add a column, pin a card) sit on a card-coloured
    // strip, and a tile's Blocked chip is the red word in a red outline on the card. These pin the
    // token pair that markup relies on; the test reads tokens, not the markup.
    ['column error text on its strip', c('destructive'), c('card'), 4.5],
    ['blocked chip text on a tile', c('destructive'), c('card'), 4.5],
    // Primary as text (the unused `link` variants) in light only: a violet bright enough for
    // 4.5:1 on a dark card could not carry white text, so dark never uses primary as text.
    ...(theme === 'light'
      ? ([
          ['primary as text on background', c('primary'), c('background'), 4.5],
          ['primary as text on card', c('primary'), c('card'), 4.5],
        ] as [string, Rgb, Rgb, number][])
      : []),
    ['checked checkbox on card', c('primary'), c('card'), 3],
    ['progress fill on card', c('primary'), c('card'), 3],
    // Full-colour focus outlines and rings outside the ui parts' `ring-ring/50`: the page's
    // `:focus-visible` outline on links and plain buttons, the toasts', the card tile's, the
    // notification item's on --accent, the trace's lines and disclosure on the card sheet, and the
    // sidebar part's own `ring-sidebar-ring`.
    ...(['background', 'card', 'column', 'popover', 'accent'] as const).map((s): [string, Rgb, Rgb, number] => [
      `full focus ring on ${s}`,
      c('ring'),
      c(s),
      3,
    ]),
    ['sidebar focus ring', c('sidebar-ring'), c('sidebar'), 3],
    ['sidebar focus ring on a hovered row', c('sidebar-ring'), c('sidebar-accent'), 3],
    ...[1, 2, 3, 4, 5].map((n): [string, Rgb, Rgb, number] => [`chart ${n} on card`, c(`chart-${n}`), c('card'), 3]),
    // The landing page's copy over the pin field's glow at its brightest: the violet at its peak
    // opacity over the page. No pin is drawn under the copy (src/domain/pin-field.ts).
    ['landing heading on the glow', c('foreground'), over(c('primary'), GLOW_ALPHA[theme], c('background')), 4.5],
    ['landing subline on the glow', c('muted-foreground'), over(c('primary'), GLOW_ALPHA[theme], c('background')), 4.5],
    ['sidebar text', c('sidebar-foreground'), c('sidebar'), 4.5],
    ['sidebar primary text', c('sidebar-primary-foreground'), c('sidebar-primary'), 4.5],
    ['sidebar highlighted text', c('sidebar-accent-foreground'), c('sidebar-accent'), 4.5],
    // The app sidebar: the group label at 70%, the email in muted text (also on a hovered row), the
    // current workspace's filled tile and the rail's mark against the sidebar.
    ['sidebar group label', over(c('sidebar-foreground'), 0.7, c('sidebar')), c('sidebar'), 4.5],
    ['sidebar muted text', c('muted-foreground'), c('sidebar'), 4.5],
    ['sidebar muted text on a hovered row', c('muted-foreground'), c('sidebar-accent'), 4.5],
    ['current workspace tile on the sidebar', c('sidebar-primary'), c('sidebar'), 3],
    ['current workspace tile on a hovered row', c('sidebar-primary'), c('sidebar-accent'), 3],
    ['sidebar mark', c('sidebar-primary'), c('sidebar'), 3],
    // Tooltips are the page's colours swapped: background text on a foreground fill.
    ['tooltip text', c('background'), c('foreground'), 4.5],
    // The site footer sits on the page: links and fine print in muted text, a hovered or current
    // link in full text, the publisher's blank as text on --muted.
    ['footer link on background', c('muted-foreground'), c('background'), 4.5],
    ['footer hovered or current link on background', c('foreground'), c('background'), 4.5],
    ['footer blank to fill', c('foreground'), c('muted'), 4.5],
    // Toasts sit on --popover over any page: the text, the success and error icons, the error
    // toast's border against the page and a column, the close button and its hover.
    ['toast text', c('popover-foreground'), c('popover'), 4.5],
    ['success toast icon', c('primary'), c('popover'), 3],
    ['error toast icon', c('destructive'), c('popover'), 3],
    ['error toast border on background', c('destructive'), c('background'), 3],
    ['error toast border on a column', c('destructive'), c('column'), 3],
    ['toast close button icon', c('muted-foreground'), c('popover'), 3],
    // Undo is the toast's text colour as a fill, with the toast's fill as its text.
    ['toast Undo text on its fill', c('popover'), c('popover-foreground'), 4.5],
    ['hovered toast close button text', c('accent-foreground'), c('accent'), 4.5],
    // A card's drop slot: a --primary dashed border between the target column, tinted with
    // --primary at 5%, and the slot's own fill, a further 10%.
    ['drop slot border on the target column', c('primary'), over(c('primary'), 0.05, c('column')), 3],
    ['drop slot border on its fill', c('primary'), over(c('primary'), 0.1, over(c('primary'), 0.05, c('column'))), 3],
    // The dragged card's border on the page under it: a card, a column or the page.
    ...(['card', 'column', 'background'] as const).map((s): [string, Rgb, Rgb, number] => [
      `dragged card border on ${s}`,
      c('primary'),
      c(s),
      3,
    ]),
    // A hovered primary button is --primary at 80% over the page, a card or a column, as shadcn
    // ships it. In light it is part of the known exception: held at 3:1, not 4.5:1.
    ...(['background', 'card', 'column'] as const).map((s): [string, Rgb, Rgb, number] => [
      `hovered primary button text on ${s}`,
      c('primary-foreground'),
      over(c('primary'), 0.8, c(s)),
      theme === 'light' ? 3 : 4.5,
    ]),
    // The destructive button is its own colour on a tint of itself: 10% (20% hovered) in light,
    // 20% (30% hovered) in dark, over a card, the page or a column. Stock shadcn red, part of the
    // known exception: held at 3:1 in light and hovered in dark, 4.5:1 at rest in dark.
    ...(['card', 'background', 'column'] as const).flatMap((s) =>
      (theme === 'light' ? [0.1, 0.2] : [0.2, 0.3]).map((alpha): [string, Rgb, Rgb, number] => [
        `destructive button text at ${alpha * 100}% on ${s}`,
        c('destructive'),
        over(c('destructive'), alpha, c(s)),
        theme === 'light' || alpha === 0.3 ? 3 : 4.5,
      ]),
    ),
    // A link's pull request badges on the card sheet (--popover): state and checks in full text on
    // an outline (decorative: the word carries the state), failing checks in the destructive colour on its own tint (10% light, 20% dark).
    ['pull request badge text on the sheet', c('foreground'), c('popover'), 4.5],
    [
      'failing checks badge text on the sheet',
      c('destructive'),
      over(c('destructive'), theme === 'light' ? 0.1 : 0.2, c('popover')),
      theme === 'light' ? 3 : 4.5,
    ],
    // A focused destructive menu item (the checklist item's Remove): the red on its own tint over
    // --popover, part of the same exception in light.
    [
      'focused destructive menu item text',
      c('destructive'),
      over(c('destructive'), theme === 'light' ? 0.1 : 0.2, c('popover')),
      theme === 'light' ? 3 : 4.5,
    ],
    // The tile's status glyph is muted text on the card.
    ['pull request status glyph on a tile', c('muted-foreground'), c('card'), 3],
    // A label chip: its colour's strong shade on its tint, as text, and the tint against the tile.
    ...LABEL_COLORS.map((l): [string, Rgb, Rgb, number] => [
      `${l} label text on its tint`,
      c(`label-${l}`),
      c(`label-${l}-tint`),
      4.5,
    ]),
    // The chip's dot marks it apart from the tile it sits on (1.4.11).
    ...LABEL_COLORS.map((l): [string, Rgb, Rgb, number] => [`${l} label dot on a card`, c(`label-${l}`), c('card'), 3]),
    // The command palette sits on --popover: its group headings and a card's workspace in muted
    // text, the chosen command on --muted with its workspace, and the search field, filled with --input
    // at 30% in both themes.
    ['palette group heading', c('muted-foreground'), c('popover'), 4.5],
    ['palette chosen command', c('foreground'), c('muted'), 4.5],
    ['palette workspace on the chosen command', c('muted-foreground'), c('muted'), 4.5],
    ['placeholder in the palette search field', c('muted-foreground'), fill('input', 0.3, c('popover')), 4.5],
    ['text in the palette search field', c('foreground'), fill('input', 0.3, c('popover')), 4.5],
    // The Kbd part: its text on --muted.
    ['shortcut key text', c('muted-foreground'), c('muted'), 4.5],
    // The card's activity trace, on the card sheet: lines and times in muted text, a run's step
    // count and a hovered line in full text.
    ['trace line on card', c('muted-foreground'), c('card'), 4.5],
    ['trace step count and hovered line on card', c('foreground'), c('card'), 4.5],
    // The bell in the top bar, its unread count, and the panel's items on --popover, hovered on
    // --accent: read items in muted text, the unread dot.
    ['bell icon on the page', c('muted-foreground'), c('background'), 3],
    ['unread count on its badge', c('primary-foreground'), c('primary'), 4.5],
    ['unread count badge on the page', c('primary'), c('background'), 3],
    ['read notification text', c('muted-foreground'), c('popover'), 4.5],
    ['read notification text, hovered', c('muted-foreground'), c('accent'), 4.5],
    ['unread notification text, hovered', c('foreground'), c('accent'), 4.5],
    ['unread dot on the panel', c('primary'), c('popover'), 3],
    ['unread dot on a hovered item', c('primary'), c('accent'), 3],
    // Dark fields are filled with --input at 30%, 50% on hover (the ui parts' dark:bg-input/30).
    ...(theme === 'dark'
      ? ([
          ['placeholder in a field on card', c('muted-foreground'), fill('input', 0.3, c('card')), 4.5],
          ['placeholder in a field on background', c('muted-foreground'), fill('input', 0.3, c('background')), 4.5],
          ['placeholder in a field on a column', c('muted-foreground'), fill('input', 0.3, c('column')), 4.5],
          ['placeholder in a hovered select on card', c('muted-foreground'), fill('input', 0.5, c('card')), 4.5],
          ['text in a hovered field on card', c('foreground'), fill('input', 0.5, c('card')), 4.5],
        ] as [string, Rgb, Rgb, number][])
      : []),
    // A picked option's chip in a multi-select field: its secondary fill matches the field, so its
    // muted-foreground edge is the boundary, on the field over each surface (filled in dark).
    ...[...surfaces, 'popover'].map((s): [string, Rgb, Rgb, number] => [
      `multi-select chip edge on a field on ${s}`,
      c('muted-foreground'),
      theme === 'dark' ? fill('input', 0.3, c(s)) : c(s),
      3,
    ]),
    // The landing board's step segments: the violet fill against the empty track (--border over
    // the page) and against the page itself; the caption beside them is muted text on background.
    ['landing step fill on its track', c('primary'), fill('border', 1, c('background')), 3],
    ['landing step fill on background', c('primary'), c('background'), 3],
  ];

  describe(`${theme} theme`, () => {
    // An MCP client's work must not read as the person's own: --agent stays a hue away from the brand.
    test('agent colour is at least 60° of hue from primary', () => {
      const apart = Math.abs(hue(c('agent')) - hue(c('primary')));
      expect(Math.min(apart, 360 - apart)).toBeGreaterThanOrEqual(60);
    });
    for (const [what, fg, bg, floor] of pairs) {
      test(`${what} reaches ${floor}:1`, () => {
        expect(ratio(fg, bg)).toBeGreaterThanOrEqual(floor);
      });
    }
  });
}

// The trace has no border to turn violet on focus, so its ring is the whole indicator and stays
// at full colour; the ring pins above hold only while it does.
test('the trace keeps a full-colour focus ring', () => {
  // The trace's lines and its collapsible parts live in two files.
  const trace = ['trace.tsx', 'trace-collapsible.tsx']
    .map((file) => readFileSync(new URL(`../src/components/ui/${file}`, import.meta.url), 'utf8'))
    .join('\n');
  expect(trace).not.toMatch(/ring-ring\/\d/);
  expect(trace.match(/focus-visible:ring-ring\b/g)?.length).toBe(2);
  expect(trace.match(/focus-visible:ring-2\b/g)?.length).toBe(2);
});

test('the ratio matches WCAG’s reference values', () => {
  expect(ratio([0, 0, 0], WHITE)).toBe(21);
  expect(ratio([118, 118, 118], WHITE)).toBe(4.54);
});
