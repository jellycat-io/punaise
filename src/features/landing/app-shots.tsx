// The real app on a made-up workspace, from `bun run landing:shots`: the board in a window frame
// with the card's sheet over it, then crops of the sheet and of the Connections page, each beside
// the line about it. One image per theme, the other hidden by the theme class, so only the shown
// one is fetched.
import { Trans, useTranslation } from 'react-i18next';
import { useLocale } from '@/app/navigation.ts';
import { cn } from '@/lib/utils.ts';
import { Code } from './code.tsx';
import { DETAIL_KINDS, type DetailKind, type ShotKind } from './shot-files.ts';
import { shotSize, shotSrc, shotSrcSet } from './shots.ts';

const THEMES = [
  ['light', 'block dark:hidden'],
  ['dark', 'hidden dark:block'],
] as const;

/** Below md the rows stack and a crop gets the phone-width capture, whose text wraps like a phone's. */
const NARROW_MEDIA = '(max-width: 47.9375rem)';

/** A shot in both themes, never wider than its box; a detail also has its phone-width form. */
function ShotImage({
  kind,
  sizes,
  className,
  style,
}: {
  kind: ShotKind;
  sizes: string;
  className?: string;
  style?: React.CSSProperties;
}) {
  const { t } = useTranslation('landing');
  const locale = useLocale();
  const size = shotSize({ kind, locale });
  const narrow = kind !== 'board' && kind !== 'sheet';
  const narrowSize = narrow ? shotSize({ kind, locale, narrow }) : undefined;
  return (
    <>
      {THEMES.map(([theme, shown]) => (
        <picture key={theme} className={shown}>
          {narrowSize && (
            <source
              media={NARROW_MEDIA}
              srcSet={shotSrcSet({ kind, locale, theme, narrow })}
              sizes={`min(${narrowSize.width}px, 100vw - 3rem)`}
              width={narrowSize.width}
              height={narrowSize.height}
            />
          )}
          <img
            srcSet={shotSrcSet({ kind, locale, theme })}
            sizes={sizes}
            src={shotSrc({ kind, locale, theme })}
            width={size.width}
            height={size.height}
            alt={t(`shots.${kind}.alt`)}
            loading="lazy"
            decoding="async"
            className={cn('h-auto w-full', className)}
            style={style}
          />
        </picture>
      ))}
    </>
  );
}

/** A browser window's frame in the stock card manner: a bar with its address, decoration only. */
function AppWindow({ children }: { children: React.ReactNode }) {
  return (
    <div className="overflow-hidden rounded-xl border bg-background shadow-xl">
      <div aria-hidden="true" className="flex h-9 items-center gap-1.5 border-b bg-muted px-3">
        <span className="size-2.5 rounded-full bg-muted-foreground/30" />
        <span className="size-2.5 rounded-full bg-muted-foreground/30" />
        <span className="size-2.5 rounded-full bg-muted-foreground/30" />
        <span className="mx-auto pr-10 text-xs text-muted-foreground">punaise.jellycat.fr</span>
      </div>
      {children}
    </div>
  );
}

/**
 * The board, and from lg up the card's sheet inside its lower right corner, below the claimed
 * card, as the app opens it. Below lg the sheet is hidden and the board is cut to its top, where
 * the cards are.
 */
function Composed() {
  const locale = useLocale();
  const board = shotSize({ kind: 'board', locale });
  return (
    <div className="relative lg:pr-12 lg:pb-6">
      <AppWindow>
        {/* From lg up the board's whole captured ratio, set rather than `auto`, so its room is
            kept before it loads and the sheet laid over it never moves. */}
        <ShotImage
          kind="board"
          sizes="(min-width: 64rem) 57rem, calc(100vw - 3rem)"
          className="aspect-[1280/760] object-cover object-top lg:aspect-(--board)"
          style={{ '--board': `${board.width} / ${board.height}` } as React.CSSProperties}
        />
      </AppWindow>
      <div className="absolute right-0 bottom-0 hidden w-[45%] overflow-hidden rounded-lg border bg-background shadow-2xl lg:block">
        <ShotImage kind="sheet" sizes="33rem" />
      </div>
    </div>
  );
}

/**
 * A crop in a thin card at its natural width, so its text is the app's size: beside its line from
 * lg up, under it below; below md it is the phone-width capture.
 */
function Detail({ kind, flip }: { kind: DetailKind; flip: boolean }) {
  const { t } = useTranslation('landing');
  const locale = useLocale();
  const size = shotSize({ kind, locale });
  const narrow = shotSize({ kind, locale, narrow: true });
  return (
    <li
      className={cn(
        'grid items-center gap-6 lg:gap-12',
        flip ? 'lg:grid-cols-[auto_minmax(0,1fr)]' : 'lg:grid-cols-[minmax(0,1fr)_auto]',
      )}
    >
      <div className={cn('max-w-prose', flip && 'lg:order-2')}>
        <h3 className="text-lg font-semibold tracking-tight">{t(`shots.${kind}.heading`)}</h3>
        <p className="mt-2 text-pretty text-muted-foreground">
          <Trans t={t} i18nKey={`shots.${kind}.text`} components={{ code: <Code /> }} />
        </p>
      </div>
      <div
        className="mx-auto w-full max-w-(--narrow) overflow-hidden rounded-lg border bg-background shadow-md md:max-w-(--wide) lg:w-(--wide)"
        style={{ '--narrow': `${narrow.width}px`, '--wide': `${size.width}px` } as React.CSSProperties}
      >
        <ShotImage kind={kind} sizes={`min(${size.width}px, 100vw - 3rem)`} />
      </div>
    </li>
  );
}

export function AppShots() {
  return (
    <div className="mt-10 space-y-20 md:space-y-24">
      <Composed />
      <ol className="space-y-14 md:space-y-20">
        {DETAIL_KINDS.map((kind, i) => (
          <Detail key={kind} kind={kind} flip={i % 2 === 1} />
        ))}
      </ol>
    </div>
  );
}
