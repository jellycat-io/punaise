// The public docs pages: markdown files in src/features/docs, one per page and language, rendered
// to HTML at build time by Bun's markdown parser. A page's title is its first heading; its
// description, for search engines, is the `<!-- description: … -->` comment at its top.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DocSlug } from '../src/features/docs/slugs.ts';

export type Doc = { title: string; description: string; html: string };

const DESCRIPTION = /^\s*<!--\s*description:\s*([\s\S]*?)\s*-->\s*/;

const NAMED: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', amp: '&' };

/** A heading's text: its tags dropped and its character references decoded, once each. */
const plain = (html: string) =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (whole, dec?: string, hex?: string, name?: string) =>
      dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : (NAMED[name!] ?? whole),
    )
    .trim();

/** A page's markdown as HTML, with its title and description; throws if either is missing. */
export function renderDoc(markdown: string): Doc {
  const description = DESCRIPTION.exec(markdown)?.[1];
  if (!description) throw new Error('a docs page needs a <!-- description: … --> comment at its top');
  // A code block scrolls sideways when its lines are longer than the page is wide: it takes focus,
  // so the keyboard can scroll it too (WCAG 2.1.1).
  const html = Bun.markdown
    .html(markdown.replace(DESCRIPTION, ''), { headings: { ids: true } })
    .trim()
    .replaceAll('<pre>', '<pre tabindex="0">');
  const heading = /^<h1[^>]*>([\s\S]*?)<\/h1>/.exec(html)?.[1];
  if (!heading) throw new Error('a docs page starts with its # heading');
  return { title: plain(heading), description, html };
}

/** The module a `.md` import becomes: the rendered page as its default export. */
export const docModule = (markdown: string) => `export default ${JSON.stringify(renderDoc(markdown))};`;

/** A page's source file, read from the repository. */
export const docSource = (slug: DocSlug, locale: 'en' | 'fr') =>
  readFileSync(fileURLToPath(new URL(`../src/features/docs/${slug}.${locale}.md`, import.meta.url)), 'utf8');
