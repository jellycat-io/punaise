// The card sheet's "Hand to agent" menu: copies what each agent needs to pick the card up, or opens
// a session with it typed in. A page can't tell whether an agent's app is installed, so copying
// comes first.
import { AppWindow, Bot, Copy, Plug, SquareTerminal } from 'lucide-react';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { AppLink } from '@/app/link.tsx';
import { CopyButton } from '@/components/copy-button.tsx';
import { useCopy } from '@/components/use-copy.ts';
import { Tip } from '@/components/tip.tsx';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { CardDetail } from '@/db/board.ts';
import { claudeTerminalLink, codexAppLink } from '@/domain/agent-handoff.ts';
import { claimText } from '@/domain/claim-words.ts';
import { cardLink, copyForAgent, copyRefused, type Agent } from './agent-copy.ts';

export function HandToAgent(props: {
  card: CardDetail;
  /** The workspace's GitHub repository, `owner/name`: where an opened session starts. */
  repository: string | null;
  me: string;
}) {
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const { card, repository } = props;
  const link = cardLink(card);
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const claimId = useId();
  const refusal = copyRefused.use();
  const refused = refusal?.cardId === card.id ? refusal : null;
  // Closing the sheet drops its refusal; one that came after it closed is dropped as it reopens.
  useEffect(() => {
    copyRefused.set(null);
    return () => copyRefused.set(null);
  }, []);
  // The dialog keeps its content while it fades out.
  const [shown, setShown] = useState(refused);
  if (refused && refused !== shown) setShown(refused);

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger
            render={
              <DropdownMenuTrigger
                render={<Button ref={trigger} variant="outline" className="max-lg:size-8 max-lg:px-0" />}
              />
            }
          >
            <Bot aria-hidden="true" />
            <span className="max-lg:sr-only">{t('agent.hand')}</span>
          </TooltipTrigger>
          {/* The button says its name itself from lg. */}
          <TooltipContent side="bottom" className="lg:hidden">
            {t('agent.hand')}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="end" className="w-60" aria-describedby={card.claim ? claimId : undefined}>
          {card.claim && (
            <>
              <p
                id={claimId}
                className={`px-1.5 py-1 text-xs ${card.claim.client_name ? 'text-agent' : 'text-muted-foreground'}`}
              >
                {claimText(tw, card.claim, props.me)}
              </p>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('agent.claude')}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => void copyForAgent('claude', card, t('agent.commandCopied'))}>
              <Copy aria-hidden="true" />
              {t('agent.copyCommand')}
            </DropdownMenuItem>
            <DropdownMenuLinkItem closeOnClick href={claudeTerminalLink(link, repository)}>
              <SquareTerminal aria-hidden="true" />
              {t('agent.openTerminal')}
            </DropdownMenuLinkItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('agent.codex')}</DropdownMenuLabel>
            <DropdownMenuItem onClick={() => void copyForAgent('codex', card, t('agent.promptCopied'))}>
              <Copy aria-hidden="true" />
              {t('agent.copyPrompt')}
            </DropdownMenuItem>
            <DropdownMenuLinkItem closeOnClick href={codexAppLink(link, repository)}>
              <AppWindow aria-hidden="true" />
              {t('agent.openApp')}
            </DropdownMenuLinkItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuLinkItem closeOnClick render={<AppLink to="/docs/setup" />}>
            <Plug aria-hidden="true" />
            {t('agent.connect')}
          </DropdownMenuLinkItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={refused !== null} onOpenChange={(open) => !open && copyRefused.set(null)}>
        <DialogContent className="sm:max-w-md" initialFocus={field} finalFocus={trigger}>
          {shown && <RefusedText agent={shown.agent} text={shown.text} field={field} />}
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The dialog's text, selected, with a button that tries the copy again. */
function RefusedText(props: { agent: Agent; text: string; field: RefObject<HTMLTextAreaElement | null> }) {
  const { t } = useTranslation('card');
  const { state, copy } = useCopy(props.text, props.field);
  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-8">{t('agent.refusedTitle')}</DialogTitle>
        <DialogDescription>{t('agent.refusedText')}</DialogDescription>
      </DialogHeader>
      <div>
        <div className="relative">
          <Textarea
            ref={props.field}
            readOnly
            aria-label={t('agent.refusedField')}
            className="resize-none pr-11 font-mono text-sm wrap-anywhere"
            value={props.text}
            onFocus={(event) => event.currentTarget.select()}
          />
          <Tip
            label={t('agent.copy')}
            render={
              <CopyButton
                state={state}
                aria-label={t('agent.copy')}
                className="absolute top-1.5 right-1.5"
                onClick={() => void copy()}
              />
            }
          />
        </div>
        <p role="status" className={state === 'failed' ? 'mt-2 text-sm text-destructive' : 'sr-only'}>
          {state === 'copied'
            ? t(props.agent === 'claude' ? 'agent.commandCopied' : 'agent.promptCopied')
            : state === 'failed'
              ? t('agent.refusedAgain')
              : ''}
        </p>
      </div>
    </>
  );
}
