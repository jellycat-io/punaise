// The header's language control on the public pages: both languages, each a real link to the page's
// twin, its code shown and its name in its own language, the current one marked.
import { useTranslation } from 'react-i18next';
import { buttonVariants } from '@/components/ui/button';
import { LOCALES, withLocale } from '@/i18n/locale.ts';
import { cn } from '@/lib/utils.ts';
import { LANGUAGE_NAMES, switchLocale } from './language.ts';
import { currentPath, useLocale } from './navigation.ts';

export function LanguageControl() {
  const { t } = useTranslation();
  const current = useLocale();
  return (
    <nav aria-label={t('language.label')} className="flex items-center rounded-lg border p-0.5">
      {LOCALES.map((locale) => (
        <a
          key={locale}
          href={withLocale(currentPath(), locale) + location.search}
          hrefLang={locale}
          lang={locale}
          aria-current={locale === current ? 'true' : undefined}
          className={cn(
            buttonVariants({ variant: 'ghost', size: 'icon' }),
            'size-7 text-xs font-semibold text-muted-foreground aria-[current]:border-input aria-[current]:bg-accent aria-[current]:text-foreground',
          )}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            if (locale !== current) void switchLocale(locale);
          }}
        >
          {/* The name starts with the visible code as a word, so speech input finds it (WCAG 2.5.3). */}
          {locale.toUpperCase()}
          <span className="sr-only"> {LANGUAGE_NAMES[locale]}</span>
        </a>
      ))}
    </nav>
  );
}
