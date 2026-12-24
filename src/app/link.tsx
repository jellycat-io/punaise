import type { ComponentProps } from 'react';
import { withLocale } from '@/i18n/locale.ts';
import { navigate, useLocale } from './navigation.ts';

/**
 * An in-app link: a real `<a href>` (so it opens in a new tab too), routed without a reload. `to`
 * is unprefixed; the link stays in the page's language.
 */
export function AppLink({ to, onClick, ...props }: { to: string } & Omit<ComponentProps<'a'>, 'href'>) {
  const locale = useLocale();
  return (
    <a
      href={withLocale(to, locale)}
      onClick={(event) => {
        onClick?.(event);
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        navigate(to);
      }}
      {...props}
    />
  );
}
