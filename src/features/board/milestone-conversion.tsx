// The Milestones sheet's one-off offer to turn labels named like milestones (M1, Milestone 2) into
// milestones, and its dialog: which labels, their card counts, the cards that carry several, and
// whether the labels go afterwards. "Not now" hides it on this device.
import type { TFunction } from 'i18next';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MultiSelect } from '@/components/multi-select';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cardsCarryingLabels, convertLabelsToMilestones, type Label } from '@/db/board.ts';
import { LABEL_CLASSES } from '@/domain/label-palette.ts';
import { conversionEffect, offerLabels } from '@/domain/milestone-labels.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { sentence } from '@/lib/utils.ts';

const dismissedKey = (workspaceId: string) => `punaise.milestone-offer.${workspaceId}`;

function dismissed(workspaceId: string): boolean {
  try {
    return localStorage.getItem(dismissedKey(workspaceId)) === 'dismissed';
  } catch {
    return false;
  }
}

const list = (t: TFunction<'board'>, names: string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : t('offer.and', { rest: names.slice(0, -1).join(', '), last: names.at(-1) ?? '' });

export function MilestoneOffer(props: {
  workspaceId: string;
  labels: Label[];
  milestoneCount: number;
  onConverted: () => Promise<void>;
  /** Focus goes here once the offer is gone. */
  onGone: () => void;
}) {
  const { t } = useTranslation('board');
  const ids = { title: useId() };
  const [hidden, setHidden] = useState(() => dismissed(props.workspaceId));
  const [open, setOpen] = useState(false);
  const [cards, setCards] = useState<Awaited<ReturnType<typeof cardsCarryingLabels>> | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [deleteLabels, setDeleteLabels] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const done = useRef(false);
  const offered = offerLabels(props.labels, props.milestoneCount);
  // Another member's change can end the offer while the dialog is open: it closes with the offer,
  // and focus goes on.
  const ended = offered.length === 0;
  const onGone = useRef(props.onGone);
  useEffect(() => {
    onGone.current = props.onGone;
  });
  useEffect(() => {
    if (ended && open) onGone.current();
  }, [ended, open]);
  if (hidden || ended) return null;

  async function start() {
    done.current = false;
    setChosen(offered.map((l) => l.id));
    setDeleteLabels(false);
    setError(null);
    setCards(null);
    setOpen(true);
    try {
      setCards(
        await cardsCarryingLabels(
          supabase,
          offered.map((l) => l.id),
        ),
      );
    } catch (e) {
      setError(sentence((e as Error).message.replace(/^[a-z ]+: /, '')));
    }
  }

  function notNow() {
    try {
      localStorage.setItem(dismissedKey(props.workspaceId), 'dismissed');
    } catch {
      // Without storage the offer comes back on the next visit.
    }
    setHidden(true);
    props.onGone();
  }

  // In the conversion's order, as the database makes them.
  const picked = offered.filter((l) => chosen.includes(l.id)).map((l) => l.id);
  const effect = conversionEffect(picked, cards ?? []);
  const nameOf = (id: string) => offered.find((l) => l.id === id)?.name ?? '';

  async function convert() {
    if (busy) return;
    if (picked.length === 0) return setError(t('offer.pickOne'));
    setBusy(true);
    try {
      const made = await convertLabelsToMilestones(supabase, props.workspaceId, { labelIds: picked, deleteLabels });
      done.current = true;
      setOpen(false);
      announceSuccess(t('offer.made', { count: made.length }));
      await props.onConverted();
      props.onGone();
    } catch (e) {
      setError(sentence((e as Error).message.replace(/^[a-z ]+: /, '')));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={ids.title} className="space-y-2 rounded-lg border bg-muted/40 p-3 text-sm">
      <h3 id={ids.title} className="font-medium">
        {t('offer.title', {
          names: list(
            t,
            offered.map((l) => l.name),
          ),
        })}
      </h3>
      <p className="text-muted-foreground">{t('offer.question')}</p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => void start()}>
          {t('offer.open')}
        </Button>
        <Button size="sm" variant="outline" onClick={notNow}>
          {t('offer.notNow')}
        </Button>
      </div>

      <Dialog open={open && !ended} onOpenChange={setOpen}>
        <DialogContent finalFocus={() => !done.current}>
          <DialogHeader>
            <DialogTitle>{t('offer.dialogTitle')}</DialogTitle>
            <DialogDescription>{t('offer.dialogText')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor={`${ids.title}-labels`} className="block text-sm font-medium">
              {t('offer.labels')}
            </label>
            <MultiSelect
              id={`${ids.title}-labels`}
              options={offered.map((l) => {
                const count = cards === null ? undefined : effect.counts.get(l.id);
                return {
                  value: l.id,
                  label: l.name,
                  mark: (
                    <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${LABEL_CLASSES[l.color].dot}`} />
                  ),
                  hint: count === undefined ? undefined : t('offer.cards', { count }),
                };
              })}
              value={chosen}
              onChange={setChosen}
              count={(n) => (n === 0 ? t('offer.nonePicked') : t('offer.picked', { count: n }))}
              placeholder={t('filter.searchLabels')}
              empty={t('filter.noLabelMatch')}
            />
          </div>
          {effect.shared.length > 0 && (
            <div className="space-y-1 text-sm">
              <h4 className="font-medium">{t('offer.sharedTitle')}</h4>
              <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                {effect.shared.map(({ card, label }) => (
                  <li key={card.id} className="break-words">
                    {t('offer.into', { title: card.title, label: nameOf(label) })}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex items-center gap-2 text-sm">
            <Checkbox
              id={`${ids.title}-delete`}
              aria-labelledby={`${ids.title}-delete-label`}
              checked={deleteLabels}
              onCheckedChange={(on) => setDeleteLabels(on)}
            />
            <label id={`${ids.title}-delete-label`} htmlFor={`${ids.title}-delete`}>
              {t('offer.deleteLabels')}
            </label>
          </div>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => setOpen(false)}>
              {t('cancel')}
            </Button>
            <Button onClick={() => void convert()} disabled={busy}>
              {t('offer.convert')}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
