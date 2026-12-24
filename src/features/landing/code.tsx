// A tool name, a path or a command inside the landing page's prose: code, so English on every page.
// Its children are optional, so `Trans` can fill it in from a message's `<code>` tag.
import type { ReactNode } from 'react';

export const Code = ({ children }: { children?: ReactNode }) => (
  <code lang="en" className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">
    {children}
  </code>
);
