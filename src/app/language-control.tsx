// The header's language control where there is no account menu: both languages, each one's code shown
// and its name in its own language, the current one marked. On a public page each is a real link to
// the page's twin; an app page has one address, so there they are buttons that switch in place.
import { useTranslation } from 'react-i18next';
import { Button, buttonVariants } from '@/components/ui/button';
import { isPublic, LOCALES, withLocale, type Locale } from '@/i18n/locale.ts';
import { cn } from '@/lib/utils.ts';
import { LANGUAGE_NAMES, switchLocale } from './language.ts';
import { currentPath, useLocale } from './navigation.ts';

const boxClass = 'flex items-center rounded-lg border p-0.5';
const optionClass =
  'size-7 text-xs font-semibold text-muted-foreground aria-[current]:border-input aria-[current]:bg-accent aria-[current]:text-foreground aria-pressed:border-input aria-pressed:bg-accent aria-pressed:text-foreground';

/** The name starts with the visible code as a word, so speech input finds it (WCAG 2.5.3). */
function LanguageName({ locale }: { locale: Locale }) {
  return (
    <>
      {locale.toUpperCase()}
      <span className="sr-only"> {LANGUAGE_NAMES[locale]}</span>
    </>
  );
}

export function LanguageControl() {
  const { t } = useTranslation();
  const current = useLocale();
  if (!isPublic(currentPath()))
    return (
      <div role="group" aria-label={t('language.label')} className={boxClass}>
        {LOCALES.map((locale) => (
          <Button
            key={locale}
            variant="ghost"
            size="icon"
            lang={locale}
            aria-pressed={locale === current}
            className={optionClass}
            onClick={() => {
              if (locale !== current) void switchLocale(locale);
            }}
          >
            <LanguageName locale={locale} />
          </Button>
        ))}
      </div>
    );
  return (
    <nav aria-label={t('language.label')} className={boxClass}>
      {LOCALES.map((locale) => (
        <a
          key={locale}
          href={withLocale(currentPath(), locale) + location.search}
          hrefLang={locale}
          lang={locale}
          aria-current={locale === current ? 'true' : undefined}
          className={cn(buttonVariants({ variant: 'ghost', size: 'icon' }), optionClass)}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
            event.preventDefault();
            if (locale !== current) void switchLocale(locale);
          }}
        >
          <LanguageName locale={locale} />
        </a>
      ))}
    </nav>
  );
}
