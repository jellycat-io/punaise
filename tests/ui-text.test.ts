// No English written into the UI's markup: text, labels and announcements come from the catalogues.
// The per-language pages (`*.en.tsx`, `*.fr.tsx`) are written in their language on purpose.
import { expect, test } from 'bun:test';
import { Glob } from 'bun';
import { parseSync } from 'oxc-parser';

// What a person reads or hears of an element.
const READ_ATTRIBUTES = new Set([
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
  'title',
  'placeholder',
  'alt',
  'label',
  'description',
]);
const SAYING_CALLS = new Set(['notifySuccess', 'notifyError', 'announceSuccess', 'useTitle']);

// The same in every language: names and code.
const SAME_IN_EVERY_LANGUAGE = new Set([
  'Punaise',
  'Claude Code',
  'Marrow',
  'https://',
  'client_id',
  '· PR',
  'punaise.jellycat.fr',
]);

const prose = (text: string) => /[A-Za-z]{2,}/.test(text) && !SAME_IN_EVERY_LANGUAGE.has(text.trim());

type Node = { type: string; start: number; end: number; [key: string]: unknown };

function writtenText(file: string, source: string): string[] {
  const { program } = parseSync(file, source);
  const found: string[] = [];
  // A text node starts at the end of the tag before it: its line is its first character's.
  const at = (n: Node, from = n.start) => `${file}:${source.slice(0, from).split('\n').length}`;
  const literal = (n: Node | undefined): string | null =>
    n?.type === 'Literal' && typeof n.value === 'string'
      ? n.value
      : n?.type === 'TemplateLiteral'
        ? source.slice(n.start + 1, n.end - 1).replace(/\$\{[^}]*\}/g, '')
        : null;
  const visit = (value: unknown, parent?: Node): void => {
    if (Array.isArray(value)) return value.forEach((v) => visit(v, parent));
    if (!value || typeof value !== 'object') return;
    const n = value as Node;
    if (n.type === 'JSXText' && prose(String(n.value)))
      found.push(`${at(n, n.start + String(n.value).search(/\S/))} ${String(n.value).trim()}`);
    if (n.type === 'JSXAttribute') {
      const name = (n.name as { name?: string }).name ?? '';
      const v = n.value as Node | null;
      const text = v?.type === 'JSXExpressionContainer' ? literal(v.expression as Node) : literal(v ?? undefined);
      if (READ_ATTRIBUTES.has(name) && text !== null && prose(text)) found.push(`${at(n)} ${name}="${text}"`);
    }
    if (n.type === 'JSXExpressionContainer' && (parent?.type === 'JSXElement' || parent?.type === 'JSXFragment')) {
      const text = literal(n.expression as Node);
      if (text !== null && prose(text)) found.push(`${at(n)} {${text}}`);
    }
    if (n.type === 'CallExpression') {
      const callee = (n.callee as { name?: string }).name ?? '';
      const text = literal((n.arguments as Node[])[0]);
      if (SAYING_CALLS.has(callee) && text !== null && prose(text)) found.push(`${at(n)} ${callee}("${text}")`);
    }
    for (const [key, child] of Object.entries(n)) if (key !== 'type') visit(child, n);
  };
  visit(program);
  return found;
}

test('the UI writes no text of its own outside the catalogues', async () => {
  const found: string[] = [];
  for (const file of new Glob('src/**/*.{ts,tsx}').scanSync('.')) {
    if (/\.(en|fr)\.tsx$/.test(file) || file.startsWith('src/i18n/') || file.endsWith('.d.ts')) continue;
    found.push(...writtenText(file, await Bun.file(file).text()));
  }
  expect(found).toEqual([]);
});

test('the check finds English where it creeps back', () => {
  const source = [
    'export const A = () => (',
    '  <div aria-label="Close the sheet" title={`Open ${name}`}>',
    '    Nothing here',
    "    {'Loading'}",
    '    <span>Punaise</span>',
    '  </div>',
    ');',
    "notifyError('Saving failed');",
  ].join('\n');
  expect(writtenText('a.tsx', source)).toEqual([
    'a.tsx:2 aria-label="Close the sheet"',
    'a.tsx:2 title="Open "',
    'a.tsx:3 Nothing here',
    'a.tsx:4 {Loading}',
    'a.tsx:8 notifyError("Saving failed")',
  ]);
});
