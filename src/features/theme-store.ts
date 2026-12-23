// The colour theme for the tab, kept in localStorage, shared by the header's control and the
// command palette.
import type { ThemeChoice } from '@/domain/theme.ts';
import { store } from '@/lib/store.ts';

/** Also read by public/assets/theme-init.js, which applies the theme before first paint. */
const KEY = 'punaise.theme';

function saved(): ThemeChoice {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'dark' || value === 'light' ? value : 'system';
  } catch {
    return 'system';
  }
}

const theme = store(saved());

export const useTheme = theme.use;

export function setTheme(next: ThemeChoice) {
  theme.set(next);
  try {
    localStorage.setItem(KEY, next);
  } catch {
    // The choice still holds for this tab.
  }
}
