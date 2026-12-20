import type { ReactNode } from 'react';
import { useTitle } from '@/app/title.ts';

/** A fact from publisher.ts, or a visible blank while the owner has not filled it. */
export function Fact({ value, missing }: { value: string | null; missing: string }) {
  return value ?? <mark className="rounded-sm bg-muted px-1 text-foreground">[to fill: {missing}]</mark>;
}

export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  useTitle(title);
  return (
    <article className="mx-auto w-full max-w-2xl space-y-6 overflow-y-auto px-4 py-10 text-sm leading-relaxed [&_h2]:mt-8 [&_h2]:text-base [&_h2]:font-semibold [&_li]:ml-5 [&_li]:list-disc [&_p]:mt-2">
      <h1 className="text-lg font-semibold">{title}</h1>
      {children}
    </article>
  );
}
