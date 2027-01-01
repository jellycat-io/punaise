// What the end-to-end tests share: a fresh signed-in person per test, the axe scan for WCAG 2.2
// AA, both themes, and the local stack's addresses. Every account made here ends in @e2e.test,
// which the teardown removes with all it owns.
import { execFileSync } from 'node:child_process';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
export const PUBLISHABLE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH';
export const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://127.0.0.1:54324';
export const E2E_DOMAIN = 'e2e.test';

/** supabase-js keeps the session under `sb-<first label of the API host>-auth-token`. */
const SESSION_KEY = `sb-${new URL(SUPABASE_URL).hostname.split('.')[0]}-auth-token`;

export const THEMES = ['light', 'dark'] as const;

/**
 * Playwright's test, whose page drops its routes before its context closes. The board refetches by
 * itself, so a test may end while a route still reads its answer, which closing the context
 * disposes: that read then fails a test whose every assertion passed.
 */
const test = base.extend({
  page: async ({ page }, provide) => {
    await provide(page);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  },
});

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

/** The insert's row, or its refusal thrown. */
async function added(person: Person, table: string, row: object): Promise<string> {
  const { data, error } = await person.db.from(table).insert(row).select('id').single();
  if (error) throw error;
  return (data as { id: string }).id;
}

export type DetailedCards = { everything: string; quiet: string; web: string; plain: string; links: string[] };

/** Pins four cards in the workspace's first column, which between them show every detail a tile can. */
export async function pinEveryDetail(person: Person, workspaceId: string): Promise<DetailedCards> {
  const { db } = person;
  const columns = await db.from('columns').select('id').eq('workspace_id', workspaceId).order('position').limit(1);
  if (columns.error) throw columns.error;
  const at = { workspace_id: workspaceId, column_id: (columns.data as { id: string }[])[0]!.id };
  const milestone = await added(person, 'milestones', { workspace_id: workspaceId, name: 'Version 1', position: 1 });
  const everything = await added(person, 'cards', {
    ...at,
    title: 'Fix login before the token expires',
    position: 1,
    blocked_at: '2026-01-02T10:00:00Z',
    priority: 'urgent',
    milestone_id: milestone,
    due_on: '2025-01-02',
    assignee_id: person.id,
  });
  const quiet = await added(person, 'cards', {
    ...at,
    title: 'Write docs',
    position: 2,
    priority: 'low',
    due_on: '2099-01-02',
  });
  const web = await added(person, 'cards', { ...at, title: 'Log out', position: 3 });
  const plain = await added(person, 'cards', { ...at, title: 'Tidy up', position: 4 });
  for (const [name, color] of [
    ['Bug', 'red'],
    ['Security', 'purple'],
  ]) {
    const label = await added(person, 'labels', { workspace_id: workspaceId, name, color });
    const { error } = await db
      .from('card_labels')
      .insert({ card_id: everything, label_id: label, workspace_id: workspaceId });
    if (error) throw error;
  }
  for (const [position, kind] of (['task', 'task', 'criterion', 'criterion'] as const).entries())
    await added(person, 'checklist_items', {
      card_id: everything,
      workspace_id: workspaceId,
      body: `Step ${position + 1}`,
      position,
      kind,
    });
  const links: string[] = [];
  for (const [card, ref] of [
    [everything, '12'],
    [everything, '13'],
    [quiet, '14'],
    [web, '15'],
  ] as const)
    links.push(
      await added(person, 'card_links', {
        card_id: card,
        workspace_id: workspaceId,
        owner: 'sgc',
        repo: 'stargate',
        kind: 'pr',
        ref,
      }),
    );
  const waits = await db
    .from('card_dependencies')
    .insert({ card_id: everything, blocker_id: plain, workspace_id: workspaceId });
  if (waits.error) throw waits.error;
  for (const card of [everything, quiet, web]) {
    const { error } = await db.rpc('claim_card', { card });
    if (error) throw error;
  }
  return { everything, quiet, web, plain, links };
}

/**
 * Answers the claims of `cards` as an agent at work's, a quiet agent's and a person's, and their
 * pull requests' statuses as GitHub's: a client needs its consent flow, a status the GitHub App.
 */
export async function serveEveryDetail(page: Page, cards: DetailedCards): Promise<void> {
  await page.route('**/rest/v1/live_claims*', async (route) => {
    const response = await route.fetch();
    const claims = (await response.json()) as { card_id: string; expires_at: string }[];
    const agents = new Map([
      [cards.everything, { client_name: 'Claude Code (plugin:x:y)' }],
      [cards.quiet, { client_name: 'Codex', ago: 90 * 60_000 }],
    ]);
    await route.fulfill({
      response,
      json: claims.map((k) => {
        const { ago = 0, ...agent } = agents.get(k.card_id) ?? {};
        return { ...k, ...agent, expires_at: new Date(Date.parse(k.expires_at) - ago).toISOString() };
      }),
    });
  });
  await page.route('**/rest/v1/card_link_status*', (route) =>
    route.fulfill({
      json: [
        { link_id: cards.links[1], state: 'open', checks: 'failing' },
        { link_id: cards.links[2], state: 'merged', checks: 'passing' },
      ],
    }),
  );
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

const VERIFIER = 'e2e-verifier-e2e-verifier-e2e-verifier-0123';
// Port 9 is on the fetch standard's bad-port list, which WebKit refuses to navigate to even when routed.
export const REDIRECT = 'http://127.0.0.1:5198/callback';

/** Registers a client as Claude Code or Codex does on first connect, then opens /authorize in the page. */
export async function startAuthorization(page: Page, clientName: string): Promise<string> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/oauth/clients/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
    }),
  });
  if (!res.ok) throw new Error(`register ${res.status}: ${await res.text()}`);
  const clientId = ((await res.json()) as { client_id: string }).client_id;
  const challenge = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(VERIFIER))).toString(
    'base64url',
  );
  const authorize = new URL(`${SUPABASE_URL}/auth/v1/oauth/authorize`);
  authorize.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: REDIRECT,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state: 'e2e',
    scope: 'openid email profile',
  }).toString();
  // The client's own redirect target: nothing listens there, so the page answers in its place.
  await page.route(`${REDIRECT}**`, (route) => route.fulfill({ body: 'client callback' }));
  await page.goto(authorize.toString());
  await expect(page).toHaveURL(/\/oauth\/consent\?authorization_id=/);
  return clientId;
}

/** The client's own connection once `page` is back on its redirect: the code exchanged for its token. */
export async function connectedClient(page: Page, clientId: string): Promise<SupabaseClient> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: new URL(page.url()).searchParams.get('code') ?? '',
      client_id: clientId,
      redirect_uri: REDIRECT,
      code_verifier: VERIFIER,
    }),
  });
  if (!res.ok) throw new Error(`token ${res.status}: ${await res.text()}`);
  const { access_token: token } = (await res.json()) as { access_token: string };
  return createClient(SUPABASE_URL, PUBLISHABLE_KEY, { accessToken: async () => token });
}

type AxeViolation = Awaited<ReturnType<AxeBuilder['analyze']>>['violations'][number];
type AxeNode = AxeViolation['nodes'][number];

/**
 * Whether a violation is one of the two Base UI's menus make on purpose in WebKit, for VoiceOver. The
 * rule, the element and its one failed check must all match, so another fault on it still counts.
 */
async function isBaseUiForVoiceOver(page: Page, rule: string, node: AxeNode): Promise<boolean> {
  if (page.context().browser()?.browserType().name() !== 'webkit') return false;
  const [failed, ...others] = [...node.any, ...node.all, ...node.none];
  if (!failed || others.length > 0 || failed.id !== rule) return false;
  const on = (target: AxeNode['target']) =>
    target.length === 1 && typeof target[0] === 'string' ? page.locator(target[0]) : null;
  const element = on(node.target);
  if (!element) return false;
  // aria-selected is invalid on a menu item, but VoiceOver needs it to follow the arrow keys while a
  // submenu's search field keeps the focus. Only the highlighted item has it:
  // https://github.com/mui/base-ui/blob/v1.10.0/packages/react/src/menu/store/MenuStore.ts
  if (rule === 'aria-allowed-attr')
    return (
      (failed.data as { values?: string[] } | null)?.values?.join() === 'aria-selected="true"' &&
      (await page.locator('[data-slot="dropdown-menu-search-input"]:focus').count()) === 1 &&
      (await element.and(page.locator('[role^="menuitem"][data-highlighted]')).count()) === 1
    );
  // The focus guards of an open submenu sit inside its parent menu, where a button is not allowed;
  // their role is the one expectAccessible explains. axe stops at them, so the menu's own items, those
  // a screen reader reaches, are looked for here.
  if (rule === 'aria-required-children') {
    const offending = failed.relatedNodes ?? [];
    if (offending.length === 0 || (await element.and(page.locator('[role="menu"]')).count()) !== 1) return false;
    for (const { target } of offending) {
      const guard = on(target);
      if (!guard || (await guard.and(page.locator('[data-base-ui-focus-guard]')).count()) !== 1) return false;
    }
    const items = element
      .getByRole('menuitem')
      .or(element.getByRole('menuitemcheckbox'))
      .or(element.getByRole('menuitemradio'));
    return (await items.count()) > 0;
  }
  return false;
}

/**
 * Scans the page as it stands for WCAG 2.2 AA (and the A and AA criteria before it); any violation
 * fails, save the two isBaseUiForVoiceOver names. Base UI's focus guards are left out of the scan.
 */
export async function expectAccessible(page: Page, label: string): Promise<void> {
  // A sheet or tooltip fading in is half transparent: the scan reads the page once it has settled.
  // Base UI starts a transition a frame after the element shows, so the wait begins two frames
  // later, and goes on until no finite animation runs (one may start as another ends). A paused
  // animation changes nothing and never finishes, so only running ones are awaited. A page that
  // keeps starting them (the landing demo, unpaused with motion on) fails here, naming them.
  // A fade that starts after the wait (a toast's timer running out) may still be read mid-way: the
  // elements that move during a scan are marked from the moment the wait ends, their violations
  // set aside and the page scanned again at rest; every other violation counts. A page still
  // moving after three scans fails, as the wait does.
  const found = new Map<string, { rule: string; impact: string | null | undefined; nodes: string[] }>();
  const count = (rule: string, impact: string | null | undefined, node: string) => {
    const entry = found.get(rule) ?? { rule, impact, nodes: [] };
    if (!entry.nodes.includes(node)) entry.nodes.push(node);
    found.set(rule, entry);
  };
  for (let scans = 1; ; scans += 1) {
    await page.evaluate(async () => {
      const deadline = performance.now() + 5000;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      for (;;) {
        const running = document
          .getAnimations()
          .filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity);
        if (running.length === 0) {
          // In the same turn as the check, so no motion slips between the wait and the scan.
          const watch = {
            targets: [] as Element[],
            note: (event: Event) => {
              if (!(event.target instanceof Element)) return;
              event.target.setAttribute('data-axe-moved', '');
              watch.targets.push(event.target);
            },
          };
          document.addEventListener('transitionrun', watch.note, true);
          document.addEventListener('animationstart', watch.note, true);
          (globalThis as { axeMotion?: typeof watch }).axeMotion = watch;
          return;
        }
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
    // Base UI's focus guards take role="button" with no name in WebKit on Apple platforms, for
    // VoiceOver's cursor, and axe reports aria-command-name. Upstream, not ours:
    // https://github.com/mui/base-ui/blob/v1.10.0/packages/react/src/utils/popups/focus/FocusGuard.tsx
    const results = await new AxeBuilder({ page })
      .exclude('[data-base-ui-focus-guard]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    const violations: { v: AxeViolation; n: AxeNode }[] = [];
    for (const v of results.violations)
      for (const n of v.nodes) if (!(await isBaseUiForVoiceOver(page, v.id, n))) violations.push({ v, n });
    const nodes = violations.map(({ v, n }) => ({
      rule: v.id,
      impact: v.impact,
      node: `${n.target.join(' ')}: ${n.failureSummary?.split('\n')[1]?.trim() ?? ''}`,
      // Only a node in the page itself can be looked up; one in a frame or shadow root always counts.
      selector: n.target.length === 1 && typeof n.target[0] === 'string' ? n.target[0] : null,
    }));
    const { moved, inMoved } = await page.evaluate(
      (selectors) => {
        const watch = (globalThis as { axeMotion?: { targets: Element[]; note: (event: Event) => void } }).axeMotion;
        if (!watch) throw new Error('the motion watch is missing');
        document.removeEventListener('transitionrun', watch.note, true);
        document.removeEventListener('animationstart', watch.note, true);
        for (const a of document.getAnimations()) {
          const target = (a.effect as KeyframeEffect | null)?.target;
          if (a.playState === 'running' && a.effect?.getComputedTiming().iterations !== Infinity && target) {
            target.setAttribute('data-axe-moved', '');
            watch.targets.push(target);
          }
        }
        // A node no longer in the page went with something that moved, such as a toast leaving.
        const left = watch.targets.some((t) => !t.isConnected);
        const marks = selectors.map((selector) => {
          if (selector === null) return false;
          const node = document.querySelector(selector);
          return node ? node.closest('[data-axe-moved]') !== null : left;
        });
        for (const target of watch.targets) target.removeAttribute('data-axe-moved');
        return { moved: watch.targets.length > 0, inMoved: marks };
      },
      nodes.map((n) => n.selector),
    );
    nodes.forEach((n, at) => {
      if (!moved || !inMoved[at]) count(n.rule, n.impact, n.node);
    });
    if (!moved) break;
    if (scans === 3) throw new Error(`${label}: the page still moved during each of three scans`);
  }
  expect([...found.values()], `axe violations on ${label}`).toEqual([]);
}

/**
 * Asserts the page reflows at the width it is shown at (WCAG 1.4.10, 320 px): the document never
 * scrolls sideways. A region that scrolls inside itself, the board's lane, is two-dimensional
 * content the criterion allows.
 */
export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  // Polled: the page takes a moment to lay out at a new width.
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
    .toBeLessThanOrEqual(0);
}

export { expect, test };
