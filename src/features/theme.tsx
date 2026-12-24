import { Monitor, Moon, Sun } from 'lucide-react';
import { useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { setTheme, useTheme } from './theme-store.ts';

export function ThemeControl() {
  const { t } = useTranslation();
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
    <div role="group" aria-label={t('theme.group')} className="flex items-center rounded-lg border p-0.5">
      {options.map(([value, Icon]) => (
        <Button
          key={value}
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground aria-pressed:border-input aria-pressed:bg-accent aria-pressed:text-foreground"
          aria-label={t(`theme.${value}`)}
          aria-pressed={current === value}
          title={t(`theme.${value}`)}
          onClick={() => setTheme(value)}
        >
          <Icon />
        </Button>
      ))}
    </div>
  );
}
