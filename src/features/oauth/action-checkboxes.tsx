// The grant actions as a group of named checkboxes, each with its hint: the consent page's and
// Connections' one part, so both say the same thing the same way.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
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
  const { t } = useTranslation('settings');
  return (
    <fieldset className={className ?? 'space-y-2'}>
      <legend className="mb-2 text-xs font-semibold text-muted-foreground uppercase">{legend}</legend>
      {ACTIONS.map((action) => (
        // The hint goes under its label, so neither column squeezes the other.
        <div key={action} className="flex items-start gap-2 text-sm">
          <Checkbox
            className="mt-0.5"
            id={`${idPrefix}-action-${action}`}
            aria-labelledby={`${idPrefix}-action-${action}-label`}
            aria-describedby={`${idPrefix}-hint-${action}`}
            checked={selected.has(action)}
            onCheckedChange={() => onToggle(action)}
          />
          <div className="min-w-0">
            <label
              id={`${idPrefix}-action-${action}-label`}
              htmlFor={`${idPrefix}-action-${action}`}
              className="font-medium"
            >
              {t(`grant.actions.${action}.label`)}
            </label>
            <p id={`${idPrefix}-hint-${action}`} className="text-muted-foreground first-letter:uppercase">
              {t(`grant.actions.${action}.hint`)}
            </p>
          </div>
        </div>
      ))}
    </fieldset>
  );
}
