// The card sheet's claim row: Claim when no one holds the card; the person's own web claim with
// Release; anyone else's with Release… and Take over…, each behind a confirmation that says what
// happens to the session working the card.
import { Hand } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { claimCardOnWeb, releaseClaim, takeOverClaim, type CardDetail } from '@/db/board.ts';
import { clientShortName } from '@/domain/clients.ts';
import { activeText, claimHolder, claimText, ownWebClaim, workText } from '@/domain/claim-words.ts';
import { moment } from '@/domain/when.ts';
import { announceSuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { useCardWrite } from '@/query/card.ts';
import { claimAsk } from './board-bridge.ts';
import { WorkingDot } from './working-dot.tsx';
import { useErrorMessage } from '@/lib/errors.ts';

/** Whether the agent holding a card is at work, and when it was last active, in milliseconds. */
export type AgentWork = { working: boolean; lastActive: number };

type Ask = 'release' | 'take-over' | null;

export function CardClaim(props: {
  card: CardDetail;
  /** The state of whoever holds the card, shown for an agent; null when no one does. */
  work: AgentWork | null;
  me: string;
  /** A refusal, said in the sheet's alert. */
  onError: (message: string | null) => void;
}) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const { card } = props;
  const claim = card.claim;
  const [asked, setAsking] = useState<Ask>(null);
  // A palette command asks for the same confirmation as the buttons.
  const palette = claimAsk.use();
  const asking = asked ?? (palette?.cardId === card.id && card.claim ? palette.ask : null);
  // An ask left over from a sheet that closed never opens on the next one.
  useEffect(() => () => claimAsk.set(null), []);
  const close = () => {
    setAsking(null);
    claimAsk.set(null);
  };
  const { write, pending: busy } = useCardWrite(card.workspace_id, card.id);
  const firstButton = useRef<HTMLButtonElement>(null);
  const archived = card.archived_at !== null;

  async function act(change: () => Promise<unknown>, said: string) {
    if (busy) return;
    try {
      await write(async () => {
        await change();
        props.onError(null);
        announceSuccess(said);
        close();
      });
    } catch (e) {
      close();
      props.onError(sayError(e));
    } finally {
      requestAnimationFrame(() => firstButton.current?.focus());
    }
  }

  if (!claim) {
    if (archived) return null;
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">{t('claim.none')}</span>
        <Button
          ref={firstButton}
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void act(() => claimCardOnWeb(supabase, card.id, props.me), t('claim.claimed'))}
        >
          <Hand aria-hidden="true" /> {t('claim.claim')}
        </Button>
      </div>
    );
  }

  const text = claimText(tw, claim, props.me);
  const own = ownWebClaim(claim, props.me);
  const holder = claimHolder(tw, claim, props.me);
  const session = claim.client_name ? clientShortName(claim.client_name) : t('claim.webSession', { holder });
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <div className="min-w-0 flex-1 basis-60 space-y-2">
        <p
          className={claim.client_name ? 'text-agent' : undefined}
          title={t('claim.until', { time: moment(tw, claim.expires_at) })}
        >
          {text}
        </p>
        {claim.client_name && props.work && (
          <div className="text-muted-foreground">
            <p className={props.work.working ? 'flex items-center gap-1.5 font-medium text-agent' : undefined}>
              {props.work.working && <WorkingDot pulse />}
              {workText(tw, claim.client_name, props.work.working)}
            </p>
            <p>{activeText(tw, props.work.lastActive, props.work.working)}</p>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {own ? (
          <Button
            ref={firstButton}
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void act(() => releaseClaim(supabase, card.id), t('claim.released'))}
          >
            {t('claim.release')}
          </Button>
        ) : (
          <>
            <Button ref={firstButton} variant="outline" size="sm" onClick={() => setAsking('release')}>
              {t('claim.releaseAsk')}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setAsking('take-over')}>
              {t('claim.takeOverAsk')}
            </Button>
          </>
        )}
      </div>
      <AlertDialog open={asking !== null} onOpenChange={(open) => !open && close()}>
        <AlertDialogContent finalFocus={firstButton}>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              {t(asking === 'take-over' ? 'claim.takeOverTitle' : 'claim.releaseTitle', { title: card.title })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(asking === 'take-over' ? 'claim.takeOverText' : 'claim.releaseText', { text, session })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('cancel')}</AlertDialogCancel>
            <Button
              disabled={busy}
              onClick={() =>
                void (asking === 'take-over'
                  ? act(() => takeOverClaim(supabase, card.id), t('claim.takenOver'))
                  : act(() => releaseClaim(supabase, card.id), t('claim.released')))
              }
            >
              {t(asking === 'take-over' ? 'claim.takeOver' : 'claim.release')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
