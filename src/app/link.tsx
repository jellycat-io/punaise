import type { ComponentProps } from 'react';
import { navigate } from './navigation.ts';

/** An in-app link: a real `<a href>` (so it opens in a new tab too), routed without a reload. */
export function AppLink({ to, onClick, ...props }: { to: string } & Omit<ComponentProps<'a'>, 'href'>) {
  return (
    <a
      href={to}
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
