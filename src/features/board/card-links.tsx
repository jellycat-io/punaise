// The card panel's GitHub links: each opens github.com in a new tab, one button removes it, and a
// field adds one from a pasted URL. Kind icons are lucide's generic git glyphs, never GitHub's mark.
import {
  CircleDot,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  GitPullRequest,
  Hash,
  Link,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { addLink, removeLink, type BoardCard, type CardLink } from '@/db/board.ts';
import { KIND_LABEL, linkLabel, parseGithubLink, shortRef, type LinkKind } from '@/domain/github-link.ts';
import { supabase } from '@/lib/supabase.ts';

const KIND_ICON: Record<LinkKind, LucideIcon> = {
  issue: CircleDot,
  pr: GitPullRequest,
  branch: GitBranch,
  commit: GitCommitHorizontal,
  number: Hash,
};

const described = (link: CardLink) => `${linkLabel(link)} · ${KIND_LABEL[link.kind]}`;

export function CardLinks(props: { cardId: string; links: CardLink[]; onChanged: () => Promise<void> }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState<{ message: string; field: boolean } | null>(null);
  const [status, setStatus] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const ids = { heading: useId(), field: useId(), error: useId() };

  async function add(event: FormEvent) {
    event.preventDefault();
    const parsed = parseGithubLink(url);
    if (!parsed.ok) return setError({ message: `Not added: ${parsed.error}.`, field: true });
    try {
      await addLink(supabase, props.cardId, parsed.link);
      setUrl('');
      setError(null);
      setStatus(`Added ${linkLabel(parsed.link)} · ${KIND_LABEL[parsed.link.kind]}.`);
      await props.onChanged();
    } catch (e) {
      setError({ message: (e as Error).message, field: true });
    }
  }

  async function remove(link: CardLink) {
    try {
      await removeLink(supabase, link.id);
      setError(null);
      setStatus(`Removed ${described(link)}.`);
      // The button goes with its link, so focus moves to the field rather than to the page.
      field.current?.focus();
      await props.onChanged();
    } catch (e) {
      setError({ message: (e as Error).message, field: false });
    }
  }

  return (
    <section className="space-y-2" aria-labelledby={ids.heading}>
      <h3 id={ids.heading} className="text-xs font-semibold text-muted-foreground uppercase">
        Links
      </h3>
      <p role="status" className="sr-only">
        {status}
      </p>
      {props.links.length > 0 && (
        <ul className="space-y-1.5">
          {props.links.map((link) => {
            const Icon = KIND_ICON[link.kind];
            return (
              <li key={link.id} className="flex items-center gap-2 rounded-lg border py-1 pr-1 pl-3 text-sm">
                <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-w-0 flex-1 rounded-sm py-1 wrap-anywhere underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="font-medium">{linkLabel(link)}</span>
                  <span className="text-muted-foreground"> · {KIND_LABEL[link.kind]}</span>
                  <ExternalLink
                    aria-hidden="true"
                    className="ml-1 inline size-3.5 align-[-2px] text-muted-foreground"
                  />
                  <span className="sr-only"> (opens GitHub in a new tab)</span>
                </a>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove link ${described(link)}`}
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
          aria-label="GitHub link to add"
          aria-invalid={error?.field ? true : undefined}
          aria-describedby={error?.field ? ids.error : undefined}
          placeholder="Paste a GitHub URL"
          maxLength={2000}
          autoComplete="off"
          spellCheck={false}
        />
        <Button type="submit" size="sm" className="h-9" disabled={!url.trim()}>
          Add link
        </Button>
      </form>
      {error && (
        <p id={ids.error} role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
    </section>
  );
}

/** The board tile's hint: the one link's ref with its kind's icon, or a count of several. */
export function TileLinks({ links }: { links: BoardCard['links'] }) {
  const [only] = links;
  if (!only) return null;
  const Icon = links.length === 1 ? KIND_ICON[only.kind] : Link;
  return (
    <span className="mt-1.5 flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
      <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      {links.length === 1 ? (
        <>
          <span className="sr-only">, {KIND_LABEL[only.kind]} </span>
          <span className="truncate">{shortRef(only)}</span>
        </>
      ) : (
        <>
          <span className="sr-only">, </span>
          {links.length} links
        </>
      )}
    </span>
  );
}
