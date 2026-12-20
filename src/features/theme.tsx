import { Monitor, Moon, Sun } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { Button } from '@/components/ui/button';

type Theme = 'system' | 'dark' | 'light';
/** Also read by public/assets/theme-init.js, which applies the theme before first paint. */
const KEY = 'punaise.theme';

function initial(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'dark' || saved === 'light' ? saved : 'system';
  } catch {
    return 'system';
  }
}

export function ThemeControl() {
  const [theme, setTheme] = useState(initial);
  useLayoutEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && query.matches));
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, [theme]);
  const options = [
    ['system', 'Follow the system', Monitor],
    ['light', 'Light', Sun],
    ['dark', 'Dark', Moon],
  ] as const;
  return (
    <div role="group" aria-label="Theme" className="flex items-center rounded-lg border p-0.5">
      {options.map(([value, label, Icon]) => (
        <Button
          key={value}
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
          aria-label={label}
          aria-pressed={theme === value}
          title={label}
          onClick={() => {
            setTheme(value);
            try {
              localStorage.setItem(KEY, value);
            } catch {
              // The choice still holds for this tab.
            }
          }}
        >
          <Icon />
        </Button>
      ))}
    </div>
  );
}
