// What the end-to-end tests share: a fresh signed-in person per test, the axe scan for WCAG 2.2
// AA, both themes, and the local stack's addresses. Every account made here ends in @e2e.test,
// which the teardown removes with all it owns.
import { execFileSync } from 'node:child_process';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
export const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
export const E2E_DOMAIN = 'e2e.test';

/** supabase-js keeps the session under `sb-<first label of the API host>-auth-token`. */
const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

export const THEMES = ['light', 'dark'] as const;

let secret: string | undefined;
function secretKey(): string {
  secret ??=
    process.env.SUPABASE_SECRET_KEY ??
    (JSON.parse(execFileSync('supabase', ['status', '-o', 'json'], { encoding: 'utf8' })) as { SECRET_KEY: string })
      .SECRET_KEY;
  return secret;
}

export const anonClient = (): SupabaseClient =>
  createClient(SUPABASE_URL, PUBLISHABLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

export const emailFor = (name: string): string => `${name}-${crypto.randomUUID().slice(0, 8)}@${E2E_DOMAIN}`;

export type Person = { id: string; email: string; session: Session; db: SupabaseClient };

/** A confirmed account and its web session, signed in by a magic link the admin API makes. */
export async function makePerson(name: string): Promise<Person> {
  const admin = createClient(SUPABASE_URL, secretKey(), { auth: { persistSession: false } });
  const email = emailFor(name);
  const created = await admin.auth.admin.createUser({ email, email_confirm: true, user_metadata: { user_name: name } });
  if (created.error) throw created.error;
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error) throw link.error;
  const db = anonClient();
  const signed = await db.auth.verifyOtp({ token_hash: link.data.properties.hashed_token, type: 'magiclink' });
  if (signed.error || !signed.data.session) throw signed.error ?? new Error('no session from the magic link');
  return { id: created.data.user.id, email, session: signed.data.session, db };
}

/** A workspace of `person`'s, made through the API as the app's own query does: its id. */
export async function makeWorkspace(person: Person, name: string): Promise<string> {
  const { data, error } = await person.db.from('workspaces').insert({ name }).select('id').single();
  if (error) throw error;
  return (data as { id: string }).id;
}

/** Opens every page of this test signed in as `person`, the session stored where supabase-js reads it. */
export async function signIn(page: Page, person: Person): Promise<void> {
  await page.addInitScript(
    ([key, value]) => {
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    },
    [SESSION_KEY, JSON.stringify(person.session)] as const,
  );
}

/** Scans the page as it stands for WCAG 2.2 AA (and the A and AA criteria before it); any violation fails. */
export async function expectAccessible(page: Page, label: string): Promise<void> {
  // A sheet or tooltip fading in is half transparent: the scan reads the page once it has settled.
  // Base UI starts a transition a frame after the element shows, so the wait begins two frames
  // later, and goes on until no finite animation runs (one may start as another ends). A paused
  // animation changes nothing and never finishes, so only running ones are awaited. A page that
  // keeps starting them (the landing demo, unpaused with motion on) fails here, naming them.
  // A fade that starts after the wait (a toast's timer running out) may still be read mid-way: a
  // scan during which anything moved is taken again, at rest, up to three times.
  let results: Awaited<ReturnType<AxeBuilder['analyze']>>;
  for (let scans = 1; ; scans += 1) {
    await page.evaluate(async () => {
      const deadline = performance.now() + 5000;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      for (;;) {
        const running = document
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);
        if (running.length === 0) return;
        if (performance.now() > deadline)
          throw new Error(
            `animations still running after 5 s: ${running
              .map(
                (a) =>
                  `${(a as CSSAnimation).animationName ?? (a as CSSTransition).transitionProperty ?? a.id} on ${(a.effect as KeyframeEffect | null)?.target?.tagName ?? '?'}`,
              )
              .join(', ')}`,
          );
        await Promise.all(running.map((a) => a.finished.catch(() => undefined)));
        await new Promise(requestAnimationFrame);
      }
    });
    await page.evaluate(() => {
      const moved = { count: 0, note: () => (moved.count += 1) };
      document.addEventListener('transitionrun', moved.note, true);
      document.addEventListener('animationstart', moved.note, true);
      (globalThis as { axeMotion?: typeof moved }).axeMotion = moved;
    });
    // Base UI's focus guards take role="button" with no name in WebKit on Apple platforms, for
    // VoiceOver's cursor, and axe reports aria-command-name. Upstream, not ours:
    // https://github.com/mui/base-ui/blob/v1.10.0/packages/react/src/utils/popups/focus/FocusGuard.tsx
    results = await new AxeBuilder({ page })
      .exclude('[data-base-ui-focus-guard]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const moved = await page.evaluate(() => {
      const watch = (globalThis as { axeMotion?: { count: number; note: () => number } }).axeMotion;
      if (watch) {
        document.removeEventListener('transitionrun', watch.note, true);
        document.removeEventListener('animationstart', watch.note, true);
      }
      return (
        (watch?.count ?? 0) > 0 ||
        document
          .getAnimations()
          .some((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity)
      );
    });
    if (!moved || scans === 3) break;
  }
  const found = results.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    nodes: v.nodes.map((n) => `${n.target.join(' ')}: ${n.failureSummary?.split('\n')[1]?.trim() ?? ''}`),
  }));
  expect(found, `axe violations on ${label}`).toEqual([]);
}

/**
 * Asserts the page reflows at the width it is shown at (WCAG 1.4.10, 320 px): the document never
 * scrolls sideways. A region that scrolls inside itself, the board's lane, is two-dimensional
 * content the criterion allows.
 */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

export { expect, test };
