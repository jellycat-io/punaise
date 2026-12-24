// Refusals by code. The query layer throws a BoardError carrying the code and its values: agents
// read its English message, the web says the code in the reader's language (src/lib/errors.ts).
import en from '../i18n/en/refusals.ts';

export type RefusalCode = keyof typeof en;
export type Refusal = { code: RefusalCode; values: Record<string, string> };

/** Thrown for anything the database refused or could not find; the message is safe to show. */
export class BoardError extends Error {
  constructor(
    message: string,
    /** The refusal's code where it is a known one, for the web to say in the reader's language. */
    readonly refusal: Refusal | null = null,
  ) {
    super(message);
  }
}

/** No row came back: it does not exist, or RLS hides it from this caller. */
export class NotFoundError extends BoardError {}

const PLACEHOLDER = /\{\{(\w+)\}\}/g;

/** A refusal's English words, as agents read them. */
export const refusalText = ({ code, values }: Refusal): string =>
  en[code].replace(PLACEHOLDER, (_, name: string) => values[name] ?? '');

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Each code with its constraint's name, and its message as a whole-message pattern, a `{{name}}`
// matching any text: a trigger's message is its catalogue entry with values in place of the `%`s.
const PATTERNS = (Object.keys(en) as RefusalCode[]).map((code) => {
  const parts = en[code].split(PLACEHOLDER);
  const source = parts.map((part, i) => (i % 2 ? `(?<${part}>.+?)` : literal(part))).join('');
  const constraint = code.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  return { code, constraint, pattern: new RegExp(`^${source}$`) };
});

/** The refusal a database error message stands for, or null for one Punaise does not know. */
export function refusalOf(message: string): Refusal | null {
  if (message.includes('violates row-level security policy')) return { code: 'notGranted', values: {} };
  // A check or key failure names its constraint: `violates check constraint "cards_title_not_blank"`.
  const constraint = PATTERNS.find((p) => message.includes(`constraint "${p.constraint}"`));
  if (constraint) return { code: constraint.code, values: {} };
  for (const { code, pattern } of PATTERNS) {
    const match = pattern.exec(message);
    if (match) return { code, values: { ...match.groups } };
  }
  return null;
}

/** `what` refused for a known reason, said in English for agents. */
export function refused(what: string, code: RefusalCode, values: Record<string, string> = {}): BoardError {
  const refusal = { code, values };
  return new BoardError(`${what}: ${refusalText(refusal)}`, refusal);
}

/** `what` refused by the database: its known reason, or its own message when Punaise has none. */
export function refusedBy(what: string, message: string): BoardError {
  const refusal = refusalOf(message);
  return refusal ? refused(what, refusal.code, refusal.values) : new BoardError(`${what}: ${message}`);
}

/** `what` found nothing, or nothing this caller may see. */
export function notFound(what: string, code: RefusalCode = 'notFound'): NotFoundError {
  const refusal = { code, values: {} };
  return new NotFoundError(`${what}: ${refusalText(refusal)}`, refusal);
}
