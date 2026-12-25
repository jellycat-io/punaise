import { expect, test } from 'bun:test';
import { docModule, docSource, renderDoc } from '../build/docs.ts';
import { DOC_SLUGS } from '../src/features/docs/slugs.ts';

const LOCALES = ['en', 'fr'] as const;

/** The levels of a page's headings, in order. */
const sections = (html: string) => html.match(/<h[1-6]/g);

test('a page renders with its heading as title and its comment as description, kept out of the HTML', () => {
  const doc = renderDoc(
    '<!-- description: What it is & why. -->\n\n# Set `up`\n\nText with a [link](/docs/permissions).',
  );
  expect(doc.title).toBe('Set up');
  expect(doc.description).toBe('What it is & why.');
  expect(doc.html).toStartWith('<h1 id="set-up">Set <code>up</code></h1>');
  expect(doc.html).toContain('<a href="/docs/permissions">link</a>');
  expect(doc.html).not.toContain('description');
});

test('a code block takes focus, so the keyboard can scroll it', () => {
  expect(renderDoc('<!-- description: d -->\n# T\n\n```bash\nclaude mcp add\n```').html).toContain(
    '<pre tabindex="0"><code class="language-bash">',
  );
});

test('a title reads as its text: tags gone, character references decoded once', () => {
  const doc = renderDoc("<!-- description: d -->\n# Use `it's` &amp; &#x27;go&#39; &lt;here&gt;\u00a0:");
  expect(doc.title).toBe("Use it's & 'go' <here>\u00a0:");
});

test('a page without its description or its heading is refused', () => {
  expect(() => renderDoc('# Title\n\nText')).toThrow('description');
  expect(() => renderDoc('<!-- description: x -->\n\nText')).toThrow('heading');
});

test('a .md import becomes a module whose default export is the rendered page', () => {
  const source = '<!-- description: d -->\n# T\n\nA "quoted" </script> line.';
  expect(docModule(source)).toBe(`export default ${JSON.stringify(renderDoc(source))};`);
});

test('every page exists in both languages, with the same sections and links to the pages in its own language', () => {
  for (const slug of DOC_SLUGS) {
    const [en, fr] = LOCALES.map((locale) => renderDoc(docSource(slug, locale)));
    expect(sections(fr!.html)).toEqual(sections(en!.html));
    for (const [locale, doc] of [
      ['en', en!],
      ['fr', fr!],
    ] as const) {
      for (const [, href] of doc.html.matchAll(/href="(\/[^"]*)"/g)) {
        expect(href).toMatch(locale === 'fr' ? /^\/fr\/docs\// : /^\/docs\//);
        expect(DOC_SLUGS.some((s) => href!.endsWith(`/docs/${s}`))).toBe(true);
      }
    }
  }
});

test('the French pages keep French typography: a non-breaking space inside « » and before : ; ? !', () => {
  for (const slug of DOC_SLUGS) {
    // Code is left as it is written: a URL's colon or a command's flags are not prose.
    const prose = docSource(slug, 'fr')
      .replace(/```[\s\S]*?```/g, '')
      .replace(/`[^`]*`/g, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\]\([^)]*\)/g, ']');
    expect(prose).not.toMatch(/ [:;?!»]|« /);
    expect(prose).not.toMatch(/[^\u00a0\u202f][:;?!»]\s/);
  }
});
