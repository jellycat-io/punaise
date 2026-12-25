// The card panel's pull request links: each opens github.com in a new tab, shows its state and
// checks where the GitHub App reads them, one button removes it, and a field adds one from a pasted
// URL. The icons are lucide's generic git glyphs, never GitHub's mark.
import {
  CircleCheck,
  CircleDashed,
  CircleX,
  ExternalLink,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
  Link,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { TFunction } from 'i18next';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addLink, removeLink, type BoardCard, type CardLink } from '@/db/board.ts';
import { linkLabel, parseGithubLink, refusalWords } from '@/domain/github-link.ts';
import { checksWords, mostUrgent, stateWord, tileStatusWords, type PrState } from '@/domain/pr-status.ts';
import { askGithubRefresh, GITHUB_APP_SLUG } from '@/lib/github-app.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { supabase } from '@/lib/supabase.ts';
import { SheetSection } from './sheet-section.tsx';
import { useErrorMessage } from '@/lib/errors.ts';
import { useCardWrite } from '@/query/card.ts';

const described = (link: CardLink) => `${linkLabel(link)} · PR`;

const STATE_GLYPHS: Record<PrState, LucideIcon> = {
  open: GitPullRequest,
  draft: GitPullRequestDraft,
  merged: GitMerge,
  closed: GitPullRequestClosed,
};
/** A status older than this is read again when the card opens. */
const STALE_MS = 10 * 60_000;

/** A link's state and checks as badges, each a word with its glyph; "No live status" where none will come. */
function LinkStatusBadges({ link }: { link: CardLink }) {
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const { status } = link;
  if (!status) {
    return GITHUB_APP_SLUG && !link.covered ? (
      <span className="text-xs text-muted-foreground">{t('links.noStatus')}</span>
    ) : null;
  }
  const Glyph = STATE_GLYPHS[status.state];
  const checks = status.state === 'open' || status.state === 'draft' ? checksWords(tw, status) : null;
  const ChecksGlyph = status.checks === 'failing' ? CircleX : status.checks === 'running' ? CircleDashed : CircleCheck;
  return (
    <span className="flex flex-wrap gap-1">
      <Badge variant="outline">
        <Glyph aria-hidden="true" />
        {stateWord(tw, status.state)}
      </Badge>
      {checks && (
        <Badge variant={status.checks === 'failing' ? 'destructive' : 'outline'}>
          <ChecksGlyph aria-hidden="true" />
          {checks}
        </Badge>
      )}
    </span>
  );
}

/** What a status change says, once, to a screen reader: "salty-max/marrow#12 merged.", or its first status. */
function changeWords(
  t: TFunction<'card'>,
  tw: TFunction<'words'>,
  link: CardLink,
  before: CardLink['status'],
): string | null {
  const now = link.status;
  if (!now) return null;
  if (!before || now.state !== before.state)
    return t('links.stateChanged', { link: linkLabel(link), state: stateWord(tw, now.state).toLowerCase() });
  if (now.checks !== before.checks) {
    const words = checksWords(tw, now);
    return words
      ? t('links.checksChanged', { link: linkLabel(link), checks: `${words.charAt(0).toLowerCase()}${words.slice(1)}` })
      : null;
  }
  return null;
}

export function CardLinks(props: { workspaceId: string; cardId: string; links: CardLink[] }) {
  const sayError = useErrorMessage();
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const { cardId, links } = props;
  const [url, setUrl] = useState('');
  const [announced, setAnnounced] = useState('');
  // The statuses last shown, to say a change once and never on load.
  const shown = useRef<{ card: string; byLink: Map<string, CardLink['status']> } | null>(null);
  const [error, setError] = useState<{ message: string; field: boolean } | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const { write } = useCardWrite(props.workspaceId, cardId);
  const ids = { heading: useId(), field: useId(), error: useId() };

  useEffect(() => {
    const before = shown.current?.card === cardId ? shown.current.byLink : null;
    shown.current = { card: cardId, byLink: new Map(links.map((l) => [l.id, l.status])) };
    if (!before) return;
    // Links already shown only: a link just added has its own toast.
    const said = links.filter((l) => before.has(l.id)).map((l) => changeWords(t, tw, l, before.get(l.id) ?? null));
    const words = said.filter(Boolean).join(' ');
    if (!words) return;
    // Emptied first, so the same words said again are heard again.
    setAnnounced('');
    queueMicrotask(() => setAnnounced(words));
  }, [cardId, links, t, tw]);

  // Opening a card reads its covered pull requests again when one was never read or is stale.
  // Read through a ref: the check runs once per card opened, not on the reload a refresh causes.
  const current = useRef(links);
  useEffect(() => {
    current.current = links;
  }, [links]);
  useEffect(() => {
    const stale = current.current.some(
      (l) => l.covered && (!l.status || Date.now() - Date.parse(l.status.fetched_at) > STALE_MS),
    );
    if (stale) void askGithubRefresh({ card: cardId });
  }, [cardId]);

  async function add(event: FormEvent) {
    event.preventDefault();
    const parsed = parseGithubLink(url);
    if (!parsed.ok) return setError({ message: refusalWords(tw, parsed.refusal), field: true });
    try {
      await write(async () => {
        await addLink(supabase, props.cardId, parsed.link, { existingCounts: true });
        setUrl('');
        setError(null);
        notifySuccess(t('links.added', { link: linkLabel(parsed.link) }));
      });
      void askGithubRefresh({ card: cardId });
    } catch (e) {
      setError({ message: sayError(e), field: true });
    }
  }

  async function remove(link: CardLink) {
    await write(async () => {
      await removeLink(supabase, link.id);
      setError(null);
      notifySuccess(t('links.removed', { link: described(link) }));
      // The button goes with its link, so focus moves to the field rather than to the page.
      field.current?.focus();
    }).catch((e: unknown) => setError({ message: sayError(e), field: false }));
  }

  return (
    <SheetSection heading={t('links.heading')} headingId={ids.heading}>
      {props.links.length > 0 && (
        <ul className="space-y-1.5">
          {props.links.map((link) => {
            return (
              <li key={link.id} className="flex items-start gap-2 rounded-lg border py-1 pr-1 pl-3 text-sm">
                <GitPullRequest aria-hidden="true" className="mt-1.5 size-4 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 py-0.5">
                  <a
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 rounded-sm py-1 wrap-anywhere underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="font-medium">{linkLabel(link)}</span>
                    <span className="text-muted-foreground"> · PR</span>
                    <ExternalLink
                      aria-hidden="true"
                      className="ml-1 inline size-3.5 align-[-2px] text-muted-foreground"
                    />
                    <span className="sr-only">{t('links.newTab')}</span>
                  </a>
                  <LinkStatusBadges link={link} />
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('links.remove', { link: described(link) })}
                  onClick={() => void remove(link)}
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <form className="flex gap-2" onSubmit={(e) => void add(e)}>
        <Input
          ref={field}
          id={ids.field}
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (error?.field) setError(null);
          }}
          aria-label={t('links.field')}
          aria-invalid={error?.field ? true : undefined}
          aria-describedby={error?.field ? ids.error : undefined}
          placeholder={t('links.placeholder')}
          maxLength={2000}
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit" size="sm" className="h-9" disabled={!url.trim()}>
          {t('links.add')}
        </Button>
      </form>
      {error && (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      <p role="status" className="sr-only">
        {announced}
      </p>
    </SheetSection>
  );
}

/** The board tile's hint: the one pull request's number, or a count of several, with the most urgent state. */
export function TileLinks({ links }: { links: BoardCard['links'] }) {
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const [only] = links;
  if (!only) return null;
  const urgent = mostUrgent(links);
  const Icon = urgent ? STATE_GLYPHS[urgent.state] : links.length === 1 ? GitPullRequest : Link;
  return (
    <span className="flex min-w-0 items-center gap-1">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {links.length === 1 ? (
        <>
          <span className="sr-only">{t('links.tilePr')}</span>#{only.ref}
        </>
      ) : (
        <>
          <span className="sr-only">, </span>
          {t('links.tileCount', { count: links.length })}
        </>
      )}
      {urgent && <span className="sr-only">, {tileStatusWords(tw, urgent)}</span>}
      {urgent?.checks === 'failing' && (urgent.state === 'open' || urgent.state === 'draft') && (
        <CircleX aria-hidden="true" className="size-3.5 shrink-0 text-destructive" />
      )}
    </span>
  );
}
