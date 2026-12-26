// Captures the seeded boards in each language and theme at 2×: the board, the claimed card's sheet,
// crops of it and of the Connections page in a desktop window and a phone's, encoded as WebP by
// Chromium at shot-files.ts's widths; each language's sizes go to a JSON file run.ts gathers into shots.json.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import card from '../../src/i18n/en/card.ts';
import cardFr from '../../src/i18n/fr/card.ts';
import landing from '../../src/i18n/en/landing.ts';
import landingFr from '../../src/i18n/fr/landing.ts';
import { OG_IMAGE } from '../../build/social.ts';
import {
  NARROW_VIEWPORT,
  shotFile,
  shotName,
  shotWidths,
  type DetailKind,
  type Shot,
  type ShotSize,
} from '../../src/features/landing/shot-files.ts';
import { SUPABASE_URL } from '../../tests/e2e/fixtures.ts';
import { SEEDED, STAGED } from './paths.ts';
import type { Seeded } from './seed.ts';

const boards = JSON.parse(readFileSync(SEEDED, 'utf8')) as Seeded[];
/** supabase-js keeps the session under `sb-<first label of the API host>-auth-token`. */
const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;
const WORDS = { en: card, fr: cardFr };
const HEADINGS = { en: landing.heading, fr: landingFr.heading };
/**
 * The board in a 1280 × 960 window, above its footer, whose legal line and build stamp are this
 * machine's. Tall enough for the sheet to lie inside its lower right corner on the page.
 */
const BOARD_VIEWPORT = { width: 1280, height: 960 };
const BOARD = { x: 0, y: 0, width: 1280, height: 920 };
/** The sheet is captured in a taller window, so the handoff comment shows without a scroll. */
const SHEET_VIEWPORT = { width: 1280, height: 1400 };
/** The page's own background kept around a crop's edge, in CSS px: wider at the sides than above and below, where the next row starts. */
const PAD = { x: 16, y: 10 };

/**
 * A fixed-offset zone where the capture's clock reads about 10:00, so the claim's times look like
 * a working day whenever the command runs. `Etc/GMT-2` is UTC+2.
 */
function morningZone(now = new Date()): string {
  const offset = ((10 - now.getUTCHours() + 36) % 24) - 12;
  return offset === 0 ? 'UTC' : `Etc/GMT${offset > 0 ? '-' : '+'}${Math.abs(offset)}`;
}

type Box = { x: number; y: number; width: number; height: number };

/** The PNG scaled to each width and encoded as WebP by the page's canvas, as base64. */
async function encode(page: Page, png: Buffer, widths: number[]): Promise<string[]> {
  return page.evaluate(
    async ([data, sizes]) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      return sizes.map((width) => {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = Math.round((image.naturalHeight * width) / image.naturalWidth);
        const ctx = canvas.getContext('2d')!;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/webp', 0.86).split(',')[1]!;
      });
    },
    [png.toString('base64'), widths] as const,
  );
}

/** Captures `clip`, writes every width, and returns its size in CSS px. */
async function save(page: Page, shot: Shot, clip: Box): Promise<ShotSize> {
  const size = { width: Math.round(clip.width), height: Math.round(clip.height) };
  const viewport = page.viewportSize()!;
  // A screenshot's clip is cut at the window, so a crop past it would lose its end without a word.
  if (clip.x + size.width > viewport.width || clip.y + size.height > viewport.height)
    throw new Error(`${shotName(shot)} runs past the ${viewport.width} × ${viewport.height} window`);
  const widths = shotWidths(shot.kind, size);
  const encoded = await encode(page, await page.screenshot({ clip: { ...clip, ...size } }), widths);
  mkdirSync(STAGED, { recursive: true });
  widths.forEach((width, i) => writeFileSync(`${STAGED}/${shotFile(shot, width)}`, Buffer.from(encoded[i]!, 'base64')));
  return size;
}

async function box(locator: Locator): Promise<Box> {
  const found = await locator.boundingBox();
  if (!found) throw new Error(`no box for ${locator}`);
  return found;
}

/** The smallest box around `boxes`, `PAD` wider. */
function around(...boxes: Box[]): Box {
  const left = Math.min(...boxes.map((b) => b.x)) - PAD.x;
  const top = Math.min(...boxes.map((b) => b.y)) - PAD.y;
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + PAD.x;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + PAD.y;
  return {
    x: Math.max(0, left),
    y: Math.max(0, top),
    width: right - Math.max(0, left),
    height: bottom - Math.max(0, top),
  };
}

for (const seeded of boards) {
  for (const theme of ['light', 'dark'] as const) {
    test(`${seeded.locale} ${theme}`, async ({ browser }) => {
      const words = WORDS[seeded.locale];
      const context = await browser.newContext({
        viewport: BOARD_VIEWPORT,
        deviceScaleFactor: 2,
        colorScheme: theme,
        reducedMotion: 'reduce',
        timezoneId: morningZone(),
      });
      await context.addInitScript(
        ([key, session, locale]) => {
          localStorage.setItem(key, session);
          localStorage.setItem('punaise.lang', locale);
        },
        [SESSION_KEY, JSON.stringify(seeded.session), seeded.locale] as const,
      );
      const page = await context.newPage();
      const sizes: Record<string, ShotSize> = {};
      const at = async (shot: Omit<Shot, 'locale' | 'theme'>, clip: Box) => {
        sizes[shotName(shot)] = await save(page, { ...shot, locale: seeded.locale, theme }, clip);
      };

      await page.goto(`/w/${seeded.workspaceId}`);
      const tile = page.getByRole('button', { name: seeded.cardTitle, exact: true });
      await expect(tile).toBeVisible();
      // The pull request's status and the claim arrive after the tiles.
      await page.waitForLoadState('networkidle');
      await page.mouse.move(0, BOARD_VIEWPORT.height - 1);
      await at({ kind: 'board' }, BOARD);

      await page.setViewportSize(SHEET_VIEWPORT);
      await tile.click();
      const sheet = page.getByRole('dialog', { name: seeded.cardTitle });
      await expect(sheet).toBeVisible();
      await page.waitForLoadState('networkidle');
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.mouse.move(0, 0);

      const section = (heading: string) =>
        sheet.locator('section').filter({ has: page.getByRole('heading', { name: new RegExp(`^${heading}`) }) });
      const properties = section(words.sheet.properties);
      const criteria = section(words.checklist.criterion.heading);
      const links = section(words.links.heading);
      const tab = (name: string) => sheet.getByRole('tab', { name: new RegExp(`^${name}`) });
      const panel = (name: string) => sheet.getByRole('tabpanel', { name: new RegExp(`^${name}`) });

      const sheetBox = await box(sheet);
      const criteriaBox = await box(criteria);
      // The sheet's main column, from the description down to the criteria: the header's buttons run
      // past the column, so a crop that took the header in would cut one.
      const top = (await box(sheet.getByText(words.sheet.description, { exact: true }))).y - PAD.x;
      await at(
        { kind: 'sheet' },
        {
          x: sheetBox.x,
          y: top,
          width: criteriaBox.x + criteriaBox.width + PAD.x - sheetBox.x,
          height: criteriaBox.y + criteriaBox.height + PAD.y - top,
        },
      );

      /** The rows' crops at the window's current width. */
      const details = async (narrow: boolean) => {
        const crop = (kind: DetailKind, clip: Box) => at({ kind, narrow }, clip);
        await tab(words.comments.tab).click();
        const handoff = panel(words.comments.tab).getByRole('listitem').first();
        await expect(handoff).toBeVisible();
        await page.mouse.move(0, 0);
        // The claim: the properties from their top down to the row above Priority, whose field
        // starts about 8 px above its label.
        const propertiesBox = await box(properties);
        const priority = await box(properties.getByText(words.details.priority, { exact: true }).first());
        await crop('claim', around({ ...propertiesBox, height: priority.y - 8 - PAD.y - propertiesBox.y }));
        // The pull request: the Links heading and the first link, without the form under it.
        const linksBox = await box(links);
        const link = await box(links.getByRole('listitem').first());
        await crop('pr', around({ ...linksBox, height: link.y + link.height - linksBox.y }));
        await crop('handoff', around(await box(handoff)));
        // The agent's steps, folded under one line in the activity until opened.
        await tab(words.comments.activity).click();
        const steps = panel(words.comments.activity).locator('[data-slot=trace-collapsible]').first();
        const trigger = steps.locator('[data-slot=trace-collapsible-trigger]');
        if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click();
        await expect(steps.locator('[data-slot=trace-collapsible-content]')).toBeVisible();
        await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
        await page.mouse.move(0, 0);
        await crop('activity', around(await box(steps)));
      };
      await details(false);
      await page.setViewportSize(NARROW_VIEWPORT);
      await details(true);

      // The grants: both clients' sections on the Connections page, which lists them by name, without their ids.
      const grants = async (narrow: boolean) => {
        const clients = page.locator('section[aria-labelledby^="client-"]');
        await expect(clients).toHaveCount(2);
        await page.waitForLoadState('networkidle');
        // The raw client ids are this run's random ones and say nothing to a visitor.
        await clients.getByText(/^client_id /).evaluateAll((lines) => {
          for (const line of lines) (line as HTMLElement).style.display = 'none';
        });
        await page.mouse.move(0, 0);
        await at({ kind: 'grants', narrow }, around(await box(clients.first()), await box(clients.last())));
      };
      await page.setViewportSize(SHEET_VIEWPORT);
      await page.goto('/connections');
      await grants(false);
      await page.setViewportSize(NARROW_VIEWPORT);
      await grants(true);

      writeFileSync(`${STAGED}/sizes-${seeded.locale}.json`, JSON.stringify(sizes));
      await context.close();
    });
  }
}

/**
 * The link preview for each language, 1200 × 630: the wordmark, the heading and the two clients
 * beside the light board as just captured, cut to its Ready and In progress columns. Drawn on the
 * dev server's origin, so the app's own font and logo load.
 */
/** A client's name in its colour, read from the theme's own `--client-*` tokens. */
const client = (name: string, token: string) =>
  `<span style="display:inline-flex;align-items:center;border-radius:999px;padding:8px 18px;font-weight:600;background:var(--client-${token});color:var(--client-${token}-foreground)">${name}</span>`;

for (const locale of ['en', 'fr'] as const) {
  test(`${locale} social preview`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: OG_IMAGE, deviceScaleFactor: 1, colorScheme: 'light' });
    const page = await context.newPage();
    // Any page of the dev server, for its origin and the theme's colours: the content replaces it.
    await page.goto('/legal');
    const tokens = await page.evaluate(() => {
      const root = getComputedStyle(document.documentElement);
      return ['claude', 'claude-foreground', 'codex', 'codex-foreground']
        .map((name) => `--client-${name}: ${root.getPropertyValue(`--client-${name}`)};`)
        .join(' ');
    });
    const board = readFileSync(`${STAGED}/${shotFile({ kind: 'board', locale, theme: 'light' }, 2048)}`).toString(
      'base64',
    );
    await page.setContent(`<!doctype html>
      <html lang="${locale}"><head><style>
        @font-face { font-family: Geist; src: url(/assets/geist.ttf); font-weight: 400; }
        @font-face { font-family: Geist; src: url(/assets/geist-semi.ttf); font-weight: 600; }
        :root { ${tokens} }
        html, body { margin: 0; width: ${OG_IMAGE.width}px; height: ${OG_IMAGE.height}px; overflow: hidden; }
        body { position: relative; background: #ffffff; color: #0a0a0a; font-family: Geist, sans-serif; }
        .board { position: absolute; left: 640px; top: 96px; width: 640px; height: 600px; overflow: hidden;
          border: 1px solid #e4e4e7; border-radius: 18px; box-shadow: 0 24px 60px -24px rgb(0 0 0 / 0.25); }
        .board img { display: block; width: 1180px; margin: -150px 0 0 -330px; }
      </style></head><body>
        <img src="/assets/punaise-v3-light.svg" alt="" style="position:absolute;left:64px;top:64px;height:44px" />
        <h1 style="position:absolute;left:64px;top:170px;width:540px;margin:0;font-size:62px;line-height:1.06;font-weight:600;letter-spacing:-0.025em">${HEADINGS[locale]}</h1>
        <p style="position:absolute;left:64px;bottom:64px;margin:0;display:flex;gap:12px;font-size:24px">
          ${client('Claude Code', 'claude')}${client('Codex', 'codex')}
        </p>
        <div class="board"><img src="data:image/webp;base64,${board}" alt="" /></div>
      </body></html>`);
    await page.evaluate(() =>
      document.fonts.ready.then(() => Promise.all([...document.images].map((i) => i.decode()))),
    );
    mkdirSync(STAGED, { recursive: true });
    await page.screenshot({ path: `${STAGED}/og-${locale}.png` });
    await context.close();
  });
}
