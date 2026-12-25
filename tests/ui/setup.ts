// Component-test set-up, preloaded after dom.ts by `bun run test:ui`: the DOM, jest-dom's matchers,
// the app's i18next, the docs pages' markdown, and a clean document, storage and address after
// each test.
import { afterEach, expect, mock } from 'bun:test';
import { readFileSync } from 'node:fs';
import * as matchers from '@testing-library/jest-dom/matchers';
import type { TestingLibraryMatchers } from '@testing-library/jest-dom/matchers';
import { cleanup } from '@testing-library/react';
import { currentLocale } from '@/app/navigation.ts';
import type { Locale } from '@/i18n/locale.ts';
import { NAMESPACES, type Namespace } from '@/i18n/namespaces.ts';
import { CATALOGUES } from '../i18n-fixture.ts';
import { docModule } from '../../build/docs.ts';

declare module 'bun:test' {
  // Bun's own toBeEmpty keeps its meaning; every other jest-dom matcher joins expect.
  interface Matchers<T> extends Omit<TestingLibraryMatchers<typeof expect.stringContaining, T>, 'toBeEmpty'> {}
}

expect.extend(matchers);

// A docs page's markdown, rendered as vite.config.ts renders it for the build.
Bun.plugin({
  name: 'docs markdown',
  setup(build) {
    build.onLoad({ filter: /\.md$/ }, ({ path }) => ({
      contents: docModule(readFileSync(path, 'utf8')),
      loader: 'js',
    }));
  },
});

// The app's own i18next set-up, with the catalogues read from the source instead of Vite's chunks.
mock.module('@/i18n/catalogues.ts', () => ({
  loadCatalogue: async (language: Locale, namespace: Namespace) => {
    const catalogue = (CATALOGUES as Partial<Record<string, Partial<Record<string, object>>>>)[language]?.[namespace];
    if (!catalogue) throw new Error(`no catalogue ${language}/${namespace}`);
    return catalogue;
  },
}));
const { startI18n } = await import('@/i18n/i18n.ts');
await startI18n(currentLocale(), NAMESPACES);

const { toast } = await import('sonner');

afterEach(() => {
  cleanup();
  // Sonner keeps its toasts in module state, which a later test's Toaster would show.
  toast.dismiss();
  localStorage.clear();
  history.replaceState(null, '', '/');
});
