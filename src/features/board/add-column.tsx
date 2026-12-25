// "Add a column" at the end of the board: a ghost button that opens an inline field, as "Add a
// card" does in a column.
import { Plus } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { COLUMN_NAME_MAX } from '@/db/board.ts';
import { useErrorMessage } from '@/lib/errors.ts';

export function AddColumn({
  id,
  onCreate,
  onEmptied,
}: {
  id: string;
  /** Resolves false when the name stays in the field, the column it names having been made before. */
  onCreate: (name: string) => Promise<boolean | void>;
  /** The field was emptied: what is typed next is a new column. */
  onEmptied: () => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('board');
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const errorId = useId();
  const button = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLInputElement>(null);

  function cancel() {
    setAdding(false);
    setError(null);
    requestAnimationFrame(() => button.current?.focus());
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return setError(t('column.needsName'));
    try {
      const done = await onCreate(name.trim());
      setError(null);
      // Kept, the name is what the message points to: focus goes back to it, from Add as well.
      if (done === false) return field.current?.focus();
      setName('');
      setAdding(false);
    } catch (e) {
      setError(sayError(e));
    }
  }

  return (
    <div className="w-70 shrink-0">
      {adding ? (
        <form className="space-y-2 rounded-xl bg-column p-2" onSubmit={(e) => void submit(e)}>
          <Input
            ref={field}
            autoFocus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (!e.target.value.trim()) onEmptied();
            }}
            aria-label={t('column.newName')}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            placeholder={t('column.namePlaceholder')}
            maxLength={COLUMN_NAME_MAX}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.preventDefault();
              cancel();
            }}
          />
          {error && (
            <p id={errorId} role="alert" className="rounded-md bg-card px-2 py-1 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              {t('column.add')}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={cancel}>
              {t('cancel')}
            </Button>
          </div>
        </form>
      ) : (
        <Button
          id={id}
          ref={button}
          variant="ghost"
          size="sm"
          className="w-full justify-start text-muted-foreground"
          onClick={() => setAdding(true)}
        >
          <Plus aria-hidden="true" /> {t('column.addOpen')}
        </Button>
      )}
    </div>
  );
}
