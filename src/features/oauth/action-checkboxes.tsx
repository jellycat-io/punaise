// The grant actions as a group of named checkboxes, each with its hint: the consent page's and
// Connections' one part, so both say the same thing the same way.
import type { ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import type { GrantAction } from '@/db/grants.ts';
import { ACTIONS } from './actions.ts';

/**
 * A fieldset of the five actions. `idPrefix` must be unique on the page: the labels and hints are
 * tied to their checkbox by id.
 */
export function ActionCheckboxes({
  idPrefix,
  legend,
  selected,
  onToggle,
  className,
}: {
  idPrefix: string;
  legend: ReactNode;
  selected: ReadonlySet<GrantAction>;
  onToggle: (action: GrantAction) => void;
  className?: string;
}) {
  return (
    <fieldset className={className ?? 'space-y-2'}>
      <legend className="mb-2 text-xs font-semibold text-muted-foreground uppercase">{legend}</legend>
      {ACTIONS.map((a) => (
        // The hint goes under its label, so neither column squeezes the other.
        <div key={a.value} className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            id={`${idPrefix}-action-${a.value}`}
            aria-labelledby={`${idPrefix}-action-${a.value}-label`}
            aria-describedby={`${idPrefix}-hint-${a.value}`}
            checked={selected.has(a.value)}
            onCheckedChange={() => onToggle(a.value)}
          />
          <div className="min-w-0">
            <label
              id={`${idPrefix}-action-${a.value}-label`}
              htmlFor={`${idPrefix}-action-${a.value}`}
              className="font-medium"
            >
              {a.label}
            </label>
            <p id={`${idPrefix}-hint-${a.value}`} className="text-muted-foreground first-letter:uppercase">
              {a.hint}
            </p>
          </div>
        </div>
      ))}
    </fieldset>
  );
}
