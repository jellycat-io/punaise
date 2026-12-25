// The label palette's controls, shared by the workspace settings and the card sheet: a colour
// menu (each colour named in words with its swatch) and the new-label form.
import { ChevronDown } from 'lucide-react';
import { useId, useState, type FormEvent, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { createLabel, LABEL_NAME_MAX, type Label as LabelRow, type LabelColor } from '@/db/board.ts';
import { useAttempt } from '@/hooks/use-attempt.ts';
import { madeBefore } from '@/lib/attempt.ts';
import { LABEL_CLASSES, LABEL_COLORS, labelColorName } from '@/domain/label-palette.ts';
import { supabase } from '@/lib/supabase.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { cn } from '@/lib/utils.ts';
import { useErrorMessage } from '@/lib/errors.ts';
import { useWorkspaceWrite } from '@/query/board.ts';

const Swatch = ({ color }: { color: LabelColor }) => (
  <span aria-hidden="true" className={cn('size-3 shrink-0 rounded-full', LABEL_CLASSES[color].dot)} />
);

/** A button naming the colour; its menu picks another. `name` is what the colour belongs to. */
export function ColorMenu(props: {
  value: LabelColor;
  onChange: (color: LabelColor) => void;
  /** The button's accessible name, e.g. "Colour of bug". */
  name: string;
  id?: string;
}) {
  const { t } = useTranslation('board');
  const { t: tw } = useTranslation('words');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            id={props.id}
            type="button"
            variant="outline"
            aria-label={t('label.colourOf', { name: props.name, colour: labelColorName(tw, props.value) })}
          />
        }
      >
        <Swatch color={props.value} />
        {labelColorName(tw, props.value)}
        <ChevronDown aria-hidden="true" className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-40">
        <DropdownMenuRadioGroup
          value={props.value}
          onValueChange={(value: LabelColor) => {
            if (value !== props.value) props.onChange(value);
          }}
        >
          {LABEL_COLORS.map((color) => (
            <DropdownMenuRadioItem key={color} value={color} closeOnClick>
              <Swatch color={color} />
              {labelColorName(tw, color)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Name and colour, then Create; the database's refusal shows under the fields. */
export function NewLabelForm(props: {
  workspaceId: string;
  onCreated: (label: LabelRow) => Promise<void> | void;
  nameRef?: Ref<HTMLInputElement>;
  /** Stacked, for the card sheet's popover; side by side in the settings. */
  compact?: boolean;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const { t: tc } = useTranslation('common');
  const [name, setName] = useState('');
  const [color, setColor] = useState<LabelColor>('gray');
  const [error, setError] = useState<string | null>(null);
  const { write, pending: busy } = useWorkspaceWrite(props.workspaceId);
  const ids = { name: useId(), color: useId(), error: useId() };
  const attempts = useAttempt<{ name: string; color: LabelColor }>();

  async function create(event: FormEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (busy) return;
    if (!name.trim()) return setError(t('label.needsName'));
    try {
      const draft = { name: name.trim(), color };
      const attempt = attempts.take(draft, props.workspaceId);
      const label = await write(() => createLabel(supabase, props.workspaceId, { ...draft, id: attempt.id }));
      attempts.settle(props.workspaceId);
      // A retry that found the first try's label leaves it as it is: what was typed or picked since
      // stays in the form, to create as a label of its own.
      if (madeBefore(draft, attempt.sent, { name: label.name, color: label.color })) {
        setError(null);
        notifySuccess(tc('earlierAdded'));
        return document.getElementById(ids.name)?.focus();
      }
      setName('');
      setColor('gray');
      setError(null);
      await props.onCreated(label);
    } catch (e) {
      setError(sayError(e));
    }
  }

  return (
    <form className="space-y-2" onSubmit={(e) => void create(e)}>
      <div className={cn('flex gap-2', props.compact ? 'flex-col' : 'flex-wrap items-end')}>
        <div className={cn('min-w-0 space-y-1.5', !props.compact && 'flex-1 basis-40')}>
          <Label htmlFor={ids.name}>{t('label.name')}</Label>
          <Input
            id={ids.name}
            ref={props.nameRef}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
              // Emptied, the field drops its attempt: what is typed next is a new label.
              if (!e.target.value.trim()) attempts.settle(props.workspaceId);
            }}
            maxLength={LABEL_NAME_MAX}
            autoComplete="off"
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? ids.error : undefined}
          />
        </div>
        <div className="space-y-1.5">
          <span id={ids.color} className="block text-sm font-medium">
            {t('label.colour')}
          </span>
          <ColorMenu value={color} onChange={setColor} name={t('label.colour')} />
        </div>
        {/* Kept enabled while saving, so focus never drops to the page. */}
        <Button type="submit" className={props.compact ? 'self-start' : undefined}>
          {t('label.create')}
        </Button>
      </div>
      {error && (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}
