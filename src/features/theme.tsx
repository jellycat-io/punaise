import { Monitor, Moon, Sun } from 'lucide-react';
import { useLayoutEffect } from 'react';
import { Button } from '@/components/ui/button';
import { THEME_LABELS } from '@/domain/theme.ts';
import { setTheme, useTheme } from './theme-store.ts';

export function ThemeControl() {
  const current = useTheme();
  useLayoutEffect(() => {
    const query = matchMedia('(prefers-color-scheme: dark)');
    const apply = () =>
      document.documentElement.classList.toggle('dark', current === 'dark' || (current === 'system' && query.matches));
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, [current]);
  const options = [
    ['system', Monitor],
    ['light', Sun],
    ['dark', Moon],
  ] as const;
  return (
    <div role="group" aria-label="Theme" className="flex items-center rounded-lg border p-0.5">
      {options.map(([value, Icon]) => (
        <Button
          key={value}
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground aria-pressed:bg-accent aria-pressed:text-foreground"
          aria-label={THEME_LABELS[value]}
          aria-pressed={current === value}
          title={THEME_LABELS[value]}
          onClick={() => setTheme(value)}
        >
          <Icon />
        </Button>
      ))}
    </div>
  );
}
