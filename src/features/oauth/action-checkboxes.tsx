// What a client may do, as groups of named checkboxes, each with its hint: the consent page's and
// Connections' one part, so both say the same thing the same way.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Checkbox } from '@/components/ui/checkbox';
import type { GrantAction } from '@/db/grants.ts';
import { ACTIONS } from './actions.ts';

/** One checkbox, named by its label and described by its hint; `name` tells it apart in its group. */
function HintedCheckbox(props: {
  idPrefix: string;
  name: string;
  label: string;
  hint: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const id = `${props.idPrefix}-action-${props.name}`;
  const hint = `${props.idPrefix}-hint-${props.name}`;
  return (
    // The hint goes under its label, so neither column squeezes the other.
    <div className="flex items-start gap-2 text-sm">
      <Checkbox
        className="mt-0.5"
        id={id}
        aria-labelledby={`${id}-label`}
        aria-describedby={hint}
        checked={props.checked}
        onCheckedChange={props.onToggle}
      />
      <div className="min-w-0">
        <label id={`${id}-label`} htmlFor={id} className="font-medium">
          {props.label}
        </label>
        <p id={hint} className="text-muted-foreground first-letter:uppercase">
          {props.hint}
        </p>
      </div>
    </div>
  );
}

function Group(props: { legend: ReactNode; className: string | undefined; children: ReactNode }) {
  return (
    <fieldset className={props.className ?? 'space-y-2'}>
      <legend className="mb-2 text-xs font-semibold text-muted-foreground uppercase">{props.legend}</legend>
      {props.children}
    </fieldset>
  );
}

/** What a client may do on the person's account, outside any workspace. */
export function AccountCheckbox({
  idPrefix,
  checked,
  onToggle,
  className,
}: {
  idPrefix: string;
  checked: boolean;
  onToggle: () => void;
  className?: string;
}) {
  const { t } = useTranslation('settings');
  return (
    <Group legend={t('grant.account.legend')} className={className}>
      <HintedCheckbox
        idPrefix={idPrefix}
        name="create_workspaces"
        label={t('grant.account.create_workspaces.label')}
        hint={t('grant.account.create_workspaces.hint')}
        checked={checked}
        onToggle={onToggle}
      />
    </Group>
  );
}

/**
 * A fieldset of every action. `idPrefix` must be unique on the page: the labels and hints are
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
    <Group legend={legend} className={className}>
      {ACTIONS.map((action) => (
        <HintedCheckbox
          key={action}
          idPrefix={idPrefix}
          name={action}
          label={t(`grant.actions.${action}.label`)}
          hint={t(`grant.actions.${action}.hint`)}
          checked={selected.has(action)}
          onToggle={() => onToggle(action)}
        />
      ))}
    </Group>
  );
}
