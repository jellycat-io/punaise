// Loads one catalogue, a language's namespace, as its own chunk through Vite's import.meta.glob; a
// chunk gone since the page loaded reloads the page once (src/app/chunks.ts).
import { chunk } from '@/app/chunks.ts';
import type { Locale } from './locale.ts';
import type { Namespace } from './namespaces.ts';

const catalogues = import.meta.glob<{ default: object }>('./{en,fr}/*.ts');

export const loadCatalogue = (language: Locale, namespace: Namespace): Promise<object> => {
  const load = catalogues[`./${language}/${namespace}.ts`];
  if (!load) return Promise.reject(new Error(`no catalogue ${language}/${namespace}`));
  return fetchCatalogue(load);
};

const fetchCatalogue = chunk((load: () => Promise<{ default: object }>) => load().then((m) => m.default));
