// Loads one catalogue, a language's namespace, as its own chunk through Vite's import.meta.glob.
import type { Locale } from './locale.ts';
import type { Namespace } from './namespaces.ts';

const catalogues = import.meta.glob<{ default: object }>('./{en,fr}/*.ts');

export function loadCatalogue(language: Locale, namespace: Namespace): Promise<object> {
  const load = catalogues[`./${language}/${namespace}.ts`];
  if (!load) return Promise.reject(new Error(`no catalogue ${language}/${namespace}`));
  return load().then((m) => m.default);
}
