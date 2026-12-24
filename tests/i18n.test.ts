// The two catalogues hold the same keys, and the French follows French typography.
import { expect, test } from 'bun:test';
import { NAMESPACES } from '@/i18n/namespaces.ts';
import { CATALOGUES } from './i18n-fixture.ts';

/** Every leaf of a catalogue, as `path` → message. */
function leaves(node: object, prefix = ''): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(node)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof value === 'string') out.set(path, value);
    else for (const [p, v] of leaves(value as object, path)) out.set(p, v);
  }
  return out;
}

test('every namespace is in both catalogues', () => {
  expect(Object.keys(CATALOGUES.en).toSorted()).toEqual([...NAMESPACES].toSorted());
  expect(Object.keys(CATALOGUES.fr).toSorted()).toEqual([...NAMESPACES].toSorted());
});

for (const ns of NAMESPACES) {
  test(`${ns}: a key in one language is in the other`, () => {
    const en = [...leaves(CATALOGUES.en[ns]).keys()];
    const fr = [...leaves(CATALOGUES.fr[ns]).keys()];
    expect({
      missingInFrench: en.filter((k) => !fr.includes(k)),
      missingInEnglish: fr.filter((k) => !en.includes(k)),
    }).toEqual({
      missingInFrench: [],
      missingInEnglish: [],
    });
  });

  test(`${ns}: French messages keep French typography`, () => {
    const faults: string[] = [];
    for (const [key, message] of leaves(CATALOGUES.fr[ns])) {
      // Markup and interpolation are not prose: `<link>`, `{{count}}`, a URL's `https:`.
      const prose = message.replace(/<[^>]*>|\{\{[^}]*\}\}|https?:\/\/\S+/g, '');
      if (/[^\s\u00a0\u202f][:;?!](\s|$)/u.test(prose)) faults.push(`${key}: no space before a mark: ${message}`);
      if (/ [:;?!]/.test(prose)) faults.push(`${key}: a plain space before a mark: ${message}`);
      if (/[\u00a0 ][;?!]/.test(prose)) faults.push(`${key}: ; ? ! take a narrow space (\\u202f): ${message}`);
      if (/'/.test(prose)) faults.push(`${key}: a straight apostrophe: ${message}`);
      if (/«(?!\u00a0)|(?<!\u00a0)»/.test(prose)) faults.push(`${key}: « » take non-breaking spaces: ${message}`);
    }
    expect(faults).toEqual([]);
  });
}

// Each language may use a tag or value more than once, so names are compared as sets.
const set = (xs: (string | undefined)[]) => [...new Set(xs)].toSorted();

test('placeholders match across languages', () => {
  const faults: string[] = [];
  for (const ns of NAMESPACES) {
    const fr = leaves(CATALOGUES.fr[ns]);
    for (const [key, en] of leaves(CATALOGUES.en[ns])) {
      // A one-form may spell out its count ("une carte"): `count` is left out of `_one` keys.
      const names = (m: string) =>
        set([...m.matchAll(/\{\{\s*(\w+)/g)].map((x) => x[1])).filter((n) => !(key.endsWith('_one') && n === 'count'));
      const tags = (m: string) => set([...m.matchAll(/<(\w+)>/g)].map((x) => x[1]));
      const other = fr.get(key);
      if (other === undefined) continue;
      if (names(en).join() !== names(other).join()) faults.push(`${ns}:${key} values ${names(en)} vs ${names(other)}`);
      if (tags(en).join() !== tags(other).join()) faults.push(`${ns}:${key} tags ${tags(en)} vs ${tags(other)}`);
    }
  }
  expect(faults).toEqual([]);
});
