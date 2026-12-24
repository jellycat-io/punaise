// Picking several of a set: one search field holding the picked options as chips, each removed by
// a named button, with the options in a list below it (grouped when they carry a group) and the
// count of picked ones announced politely. The app's one way to pick several of a set.
import { useId, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxCollection,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxGroup,
  ComboboxItem,
  ComboboxLabel,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from '@/components/ui/combobox';

export type MultiSelectOption = {
  value: string;
  /** The option's name: in the list, on its chip and in its remove button's name. */
  label: string;
  /** The heading it is listed under, if any. */
  group?: string | undefined;
  /** Drawn before the name in the list and on the chip, hidden from screen readers. */
  mark?: ReactNode | undefined;
  /** Shown after the name in the list only. */
  hint?: string | undefined;
  disabled?: boolean | undefined;
};

type Group = { value: string; items: MultiSelectOption[] };

export function MultiSelect(props: {
  /** The field's id, for its `<label htmlFor>`. */
  id: string;
  options: MultiSelectOption[];
  value: string[];
  onChange: (value: string[]) => void;
  /** The count line, e.g. `n => n === 1 ? '1 label picked' : ...`; empty for none. */
  count: (picked: number) => string;
  placeholder?: string | undefined;
  /** Shown when the search matches nothing. */
  empty?: string | undefined;
  /** Ids of further text that describes the field. */
  describedBy?: string | undefined;
  /** Ids of text each disabled option is described by. */
  disabledBy?: string | undefined;
}) {
  const { t } = useTranslation('settings');
  const { options, value, onChange } = props;
  const countId = useId();
  const anchor = useComboboxAnchor();
  const grouped = options.some((o) => o.group !== undefined);
  const groups: Group[] = [];
  for (const o of options) {
    const name = o.group ?? '';
    const g = groups.find((x) => x.value === name);
    if (g) g.items.push(o);
    else groups.push({ value: name, items: [o] });
  }
  const selected = value.flatMap((v) => options.filter((o) => o.value === v));
  const item = (o: MultiSelectOption) => (
    <ComboboxItem
      key={o.value}
      value={o}
      disabled={o.disabled}
      aria-describedby={o.disabled ? props.disabledBy : undefined}
    >
      {o.mark}
      <span className="min-w-0 wrap-anywhere">
        {o.label}
        {o.hint && <span className="text-muted-foreground"> · {o.hint}</span>}
      </span>
    </ComboboxItem>
  );
  return (
    <div className="space-y-1.5">
      <Combobox
        multiple
        items={grouped ? groups : options}
        value={selected}
        onValueChange={(next: MultiSelectOption[], details) => {
          // Base UI clears every pick on Escape with the list closed; here Escape only closes
          // what holds the field (a popover, a dialog), and picks go one by one.
          if (details.reason === 'escape-key') {
            details.cancel();
            details.allowPropagation();
            return;
          }
          onChange(next.map((o) => o.value));
        }}
        itemToStringLabel={(o: MultiSelectOption) => o.label}
        isItemEqualToValue={(a: MultiSelectOption, b: MultiSelectOption) => a.value === b.value}
      >
        <ComboboxChips ref={anchor}>
          <ComboboxValue>
            {(picked: MultiSelectOption[]) => (
              <>
                {picked.map((o) => (
                  <ComboboxChip key={o.value} removeLabel={t('multiSelect.remove', { name: o.label })}>
                    {o.mark}
                    <span className="truncate">{o.label}</span>
                  </ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id={props.id}
                  placeholder={picked.length === 0 ? props.placeholder : ''}
                  aria-describedby={[countId, props.describedBy].filter(Boolean).join(' ')}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>{props.empty ?? t('multiSelect.empty')}</ComboboxEmpty>
          <ComboboxList>
            {grouped
              ? (group: Group) => (
                  <ComboboxGroup key={group.value} items={group.items}>
                    <ComboboxLabel>{group.value}</ComboboxLabel>
                    <ComboboxCollection>{item}</ComboboxCollection>
                  </ComboboxGroup>
                )
              : item}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
      <p id={countId} aria-live="polite" className="text-sm text-muted-foreground">
        {props.count(selected.length)}
      </p>
    </div>
  );
}
