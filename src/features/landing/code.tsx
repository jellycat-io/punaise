// A tool name or a path inside the landing page's prose.
import type { ReactNode } from 'react';

export const Code = ({ children }: { children: ReactNode }) => (
  <code className="rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.9em]">{children}</code>
);
