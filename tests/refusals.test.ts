// Every refusal the database can raise has a code the web says in the reader's language, and the
// English the code stands for is the database's own words.
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { BoardError, NotFoundError, notFound, refused, refusedBy, refusalOf, refusalText } from '@/db/refusal.ts';
import en from '@/i18n/en/refusals.ts';
import { errorMessage, ShownError } from '@/lib/errors.ts';
import { tFor } from './i18n-fixture.ts';

/** Each distinct `raise exception` message format in the migrations, `%` for a value. */
function raised(): string[] {
  const dir = 'supabase/migrations';
  const found = new Set<string>();
  for (const file of readdirSync(dir)) {
    for (const m of readFileSync(`${dir}/${file}`, 'utf8').matchAll(/raise exception\s+'((?:[^']|'')*)'/gi))
      found.add(m[1]!.replace(/''/g, "'"));
  }
  return [...found].toSorted();
}

// Messages no web page can cause: refusals of an MCP client, and guards against requests the web
// never builds. Agents read them in English; the web says the generic failure.
const NOT_FOR_THE_WEB = new Set([
  '% from the web app',
  '% of % acceptance criteria are unmet; tick them with evidence, or move the card with force to override',
  '1 of % acceptance criteria is unmet; tick it with evidence, or move the card with force to override',
  'a card has no field %',
  'a card stays in its workspace and keeps its author',
  'a checklist item changes its text, done mark and place only',
  'a checklist item changes its text, done mark, evidence and place only',
  'a checklist item is not its own neighbour',
  'a claim stays on its card',
  'a column stays in its workspace',
  'a column stays in its workspace and keeps its author',
  'a grant keeps its person, client and workspace',
  'a label changes its name and colour only',
  'a milestone changes its name, due date, place and open state only',
  'a pull request needs its number, state and time',
  'a workspace is listed twice',
  'a workspace keeps its id and its creator',
  'an MCP client may archive a card, not restore it',
  'an MCP client may move a card or comment on it, not edit it',
  'an action list holds no null',
  'an ingest secret has at least 32 characters',
  'an installation id is a positive number',
  "change a client's grants from the web app",
  'check counts are between 0 and 10,000, with the time they were read',
  'converting labels to milestones is done on the web',
  'delete your account from the web app',
  'delete your counts from the web app',
  'dependencies are added in read committed',
  'each acceptance criterion appears once',
  'export your data from the web app',
  'installations are a list of at most 100',
  'link the GitHub App from the web app',
  'list your connections from the web app',
  'no ready column: mark one from its column menu, name a column Ready, or pass column',
  'not allowed',
  'not an installation action',
  'only an MCP client records its use',
  'picking up a card needs the read and claim grants on this workspace',
  'read costs from the web app',
  'repositories are a list of at most 1,000',
  'revoke a client from the web app',
  'taking over a claim is done on the web',
  'the person already has a workspace with that name; they can give this client access to it in Connections, Change access',
  'this client already opened % workspaces for the person, the most it may; ask them to delete one, or to create this one on the website',
  'this client may not create workspaces; the person can allow it in Connections, Change access',
  'unlink the GitHub App from the web app',
]);

// Formats whose `%` is itself a sentence: the messages the database writes into them.
const WRITTEN = {
  '%': [
    'that claim is no longer yours: the card is claimed by max through Codex, until 2026-12-24 18:00 UTC',
    'that claim is no longer yours: the card is claimed by someone on the web, until 2026-12-24 18:00 UTC',
    'that card has no live claim',
  ],
  'already claimed by %': [
    'already claimed by max through Claude Code, until 2026-12-24 18:00 UTC',
    'already claimed by max on the web, until 2026-12-24 18:00 UTC',
    'already claimed by someone',
  ],
} as Record<string, string[]>;

// Named constraints no person or agent meets as a refusal: positions and keys the query layer sets,
// author and actor keys the stamping triggers fill, the GitHub caches' keys and checks, and the
// shape of the activity and grant audit rows, which only triggers write.
const CONSTRAINTS_NOT_REFUSED = new Set([
  'activity_actor_id_fkey',
  'activity_source_alone',
  'card_claims_pkey',
  'cards_created_by_fkey',
  'cards_position_bounded',
  'cards_workspace_id_id_key',
  'checklist_items_position_bounded',
  'columns_position_bounded',
  'columns_workspace_id_position_key',
  'comments_author_id_fkey',
  'github_name_misses_pkey',
  'github_pr_missing_pkey',
  'github_pr_status_checks_known',
  'github_pr_status_pkey',
  'grant_audit_kind_check',
  'grant_audit_one_subject',
  'milestones_position_bounded',
  'milestones_workspace_id_id_key',
  'workspaces_created_by_fkey',
]);

/** Each constraint the migrations name (`constraint cards_title_not_blank check …`). */
function namedConstraints(): string[] {
  const dir = 'supabase/migrations';
  const found = new Set<string>();
  for (const file of readdirSync(dir)) {
    const sql = readFileSync(`${dir}/${file}`, 'utf8');
    for (const m of sql.matchAll(/\bconstraint\s+([a-z][a-z0-9_]*)\s+(?:check|unique|primary|foreign|exclude)\b/gi))
      found.add(m[1]!);
  }
  return [...found].toSorted();
}

describe('the database refusals', () => {
  test('every named constraint has a code, or is one no one meets', () => {
    const unknown = namedConstraints().filter(
      (name) =>
        !CONSTRAINTS_NOT_REFUSED.has(name) &&
        refusalOf(`new row for relation "x" violates check constraint "${name}"`) === null,
    );
    expect(unknown).toEqual([]);
  });

  test('the list of constraints no one meets names only constraints that exist', () => {
    const sql = readdirSync('supabase/migrations')
      .map((file) => readFileSync(`supabase/migrations/${file}`, 'utf8'))
      .join('\n');
    const all = new Set([...sql.matchAll(/\bconstraint\s+([a-z][a-z0-9_]*)/gi)].map((m) => m[1]!));
    expect([...CONSTRAINTS_NOT_REFUSED].filter((name) => !all.has(name))).toEqual([]);
  });

  test('every message a web page can cause has a code', () => {
    const unknown = raised()
      .filter((format) => !NOT_FOR_THE_WEB.has(format))
      .flatMap((format) => WRITTEN[format] ?? [format.replaceAll('%', '7')])
      .filter((message) => refusalOf(message) === null);
    expect(unknown).toEqual([]);
  });

  test('the list of messages kept from the web names only messages that exist', () => {
    const all = new Set(raised());
    expect([...NOT_FOR_THE_WEB].filter((format) => !all.has(format))).toEqual([]);
  });

  test('a constraint is known by its name, whatever the rest of the message', () => {
    const message = 'new row for relation "labels" violates check constraint "labels_name_length"';
    expect(refusalOf(message)).toEqual({ code: 'labelsNameLength', values: {} });
    expect(refusalOf('duplicate key value violates unique constraint "card_labels_pkey"')?.code).toBe('cardLabelsPkey');
  });

  test('row-level security is "not granted"', () => {
    expect(refusalOf('new row violates row-level security policy for table "cards"')?.code).toBe('notGranted');
  });

  test("a trigger's values come back by name", () => {
    expect(refusalOf('already claimed by max through Claude Code, until 2026-12-24 18:00 UTC')).toEqual({
      code: 'claimedThrough',
      values: { holder: 'max', client: 'Claude Code', until: '2026-12-24 18:00' },
    });
    expect(refusalOf('a card holds at most 100 checklist items')).toEqual({
      code: 'checklistFull',
      values: { max: '100' },
    });
  });

  test('a quoted card title is not read as a constraint', () => {
    expect(refusalOf('"claimed" already waits on "x", directly or through other cards')?.code).toBe(
      'dependencyLoopVia',
    );
  });

  test('an unknown message is no refusal', () => {
    expect(refusalOf('connection reset')).toBeNull();
  });
});

describe('BoardError', () => {
  test('agents read the English, with what was refused first', () => {
    const e = refusedBy('create label', 'violates check constraint "labels_name_length"');
    expect(e).toBeInstanceOf(BoardError);
    expect(e.message).toBe('create label: a label name is 1 to 30 characters');
    expect(refused('create card', 'labelsFull', { max: '10' }).message).toBe(
      'create card: a card carries at most 10 labels',
    );
  });

  test('an unknown database message reaches agents as it is, with no code', () => {
    const e = refusedBy('list', 'connection reset');
    expect(e.message).toBe('list: connection reset');
    expect(e.refusal).toBeNull();
  });

  test('nothing found is a NotFoundError', () => {
    const e = notFound('delete card');
    expect(e).toBeInstanceOf(NotFoundError);
    expect(e.message).toBe('delete card: not found, or not granted');
  });

  test('the English of each code fills every value it names', () => {
    for (const code of Object.keys(en) as (keyof typeof en)[]) {
      const names = [...en[code].matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!);
      const text = refusalText({ code, values: Object.fromEntries(names.map((n) => [n, 'v'])) });
      expect(text).not.toContain('{{');
    }
  });
});

describe('errorMessage', () => {
  const tEn = tFor('en', ['refusals', 'common']);
  const tFr = tFor('fr', ['refusals', 'common']);

  test('says a refusal as a sentence in the reader’s language', () => {
    const e = refusedBy('create label', 'violates check constraint "labels_name_length"');
    expect(errorMessage(tEn, e)).toBe('A label name is 1 to 30 characters.');
    expect(errorMessage(tFr, e)).toBe('Le nom d’une étiquette fait de 1 à 30\u00a0caractères.');
  });

  test('fills a refusal’s values in French', () => {
    const e = refusedBy('claim', 'already claimed by max through Codex, until 2026-12-24 18:00 UTC');
    expect(errorMessage(tFr, e)).toBe('Déjà prise en charge par max via Codex, jusqu’au 2026-12-24 18:00 UTC.');
  });

  test('every code has a French sentence with its values filled', () => {
    for (const code of Object.keys(en) as (keyof typeof en)[]) {
      const names = [...en[code].matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]!);
      const e = refused('x', code, Object.fromEntries(names.map((n) => [n, 'v'])));
      const said = errorMessage(tFr, e);
      expect(said).not.toContain('{{');
      expect(said).not.toBe(`${code}.`);
    }
  });

  test('a claim holder the database calls "someone" is someone in French too', () => {
    const e = refusedBy('claim', 'already claimed by someone on the web, until 2026-12-24 18:00 UTC');
    expect(errorMessage(tFr, e)).toBe('Déjà prise en charge par quelqu’un sur le web, jusqu’au 2026-12-24 18:00 UTC.');
  });

  test('a message already in the reader’s language stays as it is', () => {
    expect(errorMessage(tFr, new ShownError('Votre session est fermée.'))).toBe('Votre session est fermée.');
  });

  test('anything else is the generic failure, never its English', () => {
    expect(errorMessage(tFr, new TypeError('Failed to fetch'))).toBe('Une erreur est survenue. Réessayez.');
    expect(errorMessage(tFr, refusedBy('list', 'connection reset'))).toBe('Une erreur est survenue. Réessayez.');
    expect(errorMessage(tEn, 'thrown string')).toBe('Something went wrong. Try again.');
  });
});
