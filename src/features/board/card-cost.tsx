// The card sheet's Cost: what the card cost at least, and its tokens by model behind a button.
// Shown once the workspace has a measured card; a card without counts then says so. A new count
// changes the text without being announced.
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import type { CardDetail } from '@/db/board.ts';
import { atLeast, dollars, sumCost, tokens, type ModelCost } from '@/domain/cost.ts';
import { ago } from '@/domain/when.ts';
import type { Costs } from '@/query/usage.ts';
import { SheetSection } from './sheet-section.tsx';

export function CardCost({ card, costs }: { card: CardDetail; costs: Costs }) {
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const [open, setOpen] = useState(false);
  const usage = costs.usage.filter((u) => u.card_id === card.id);
  const lastCount = usage[0]?.last_reported_at;
  if (!lastCount)
    return (
      <SheetSection heading={t('cost.heading')}>
        <div className="space-y-1 text-sm">
          <p className="font-medium">{tw('cost.notMeasured')}</p>
          <p className="text-muted-foreground">{t('cost.notMeasuredWhy')}</p>
        </div>
      </SheetSection>
    );
  const cost = sumCost(usage);
  // Running only if the claim held now is one that reports: its count is newer than its start. The last
  // count of an ended claim is no later than its end, which a takeover makes the next one's start.
  const running = card.claim !== null && Date.parse(lastCount) > Date.parse(card.claim.claimed_at);
  const amount = atLeast(tw, cost.total);
  return (
    <SheetSection heading={t('cost.heading')}>
      <div className="space-y-1 text-sm">
        <p className="text-lg font-semibold">{running && cost.total !== null ? t('cost.soFar', { amount }) : amount}</p>
        {running && (
          <p className="text-muted-foreground">{t('cost.running', { ago: ago(tw, lastCount, costs.readAt) })}</p>
        )}
        <p className="text-muted-foreground">{tw('cost.notBill')}</p>
        {cost.unpriced > 0 && <p>{tw('cost.unpriced', { count: cost.unpriced })}</p>}
      </div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger render={<Button variant="outline" size="sm" />}>
          {open ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          {t('cost.byModel')}
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-4 pt-3 text-sm">
          {cost.models.map((m) => (
            <ModelTokens key={m.name} model={m} />
          ))}
          <p className="text-muted-foreground">{t('cost.source')}</p>
        </CollapsibleContent>
      </Collapsible>
    </SheetSection>
  );
}

function ModelTokens({ model: m }: { model: ModelCost }) {
  const { t } = useTranslation('card');
  const { t: tw } = useTranslation('words');
  const id = useId();
  const rows = [
    [t('cost.input'), m.input],
    [t('cost.output'), m.output],
    [t('cost.cacheWrites'), m.cache_write_5m + m.cache_write_1h],
    [t('cost.cacheReads'), m.cache_read],
  ] as const;
  return (
    <div role="group" aria-labelledby={id} className="space-y-1">
      <div className="flex justify-between gap-2 font-medium">
        <h4 id={id} className="min-w-0 wrap-anywhere">
          {m.name}
        </h4>
        <p className="shrink-0 tabular-nums">{m.cost === null ? tw('cost.noPrice') : dollars(tw, m.cost)}</p>
      </div>
      <dl className="space-y-1 text-muted-foreground">
        {rows.map(([label, count]) => (
          <div key={label} className="flex justify-between gap-2">
            <dt>{label}</dt>
            <dd className="tabular-nums">{tokens(tw, count)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
