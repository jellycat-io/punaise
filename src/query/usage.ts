// The board's token counts, read with it so that an open card shows its cost at once. A report
// writes no activity row, so no event announces one: while a sheet shows costs, a read a minute.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { countCards, countMilestoneUses } from '@/db/board.ts';
import { listUsage, type CardUsage } from '@/db/usage.ts';
import { supabase } from '@/lib/supabase.ts';
import { useHeldFailure } from './held-failure.ts';
import { keys } from './keys.ts';

export type Costs = {
  /** Every measured card's counts, archived cards included; never empty. */
  usage: CardUsage[];
  /** How many cards the workspace holds, and each milestone with a measured card. */
  cards: number;
  milestoneCards: Record<string, number>;
  /** When this was read, which "6 minutes ago" is told from. */
  readAt: Date;
};

/** What is known of the costs, for the sheets that show them. */
export type CostsRead = {
  /** Null while nothing in the workspace is known to be measured: no cost shows then. */
  costs: Costs | null;
  /** No read has worked yet, so nobody knows whether anything is measured. A later failure keeps the last costs. */
  unread: boolean;
  /** Reads again; it settles either way. */
  retry: () => Promise<unknown>;
};

async function fetchCosts(workspaceId: string) {
  const usage = await listUsage(supabase, workspaceId);
  const milestones = [...new Set(usage.flatMap((u) => u.milestone_id ?? []))];
  const [cards, ...counts] = usage.length
    ? await Promise.all([
        countCards(supabase, workspaceId),
        ...milestones.map((id) => countMilestoneUses(supabase, id)),
      ])
    : [0];
  return { usage, cards, milestoneCards: Object.fromEntries(milestones.map((id, i) => [id, counts[i] ?? 0])) };
}

export function useCosts(workspaceId: string, showing: boolean): CostsRead {
  const client = useQueryClient();
  const { data, dataUpdatedAt, error, isFetching } = useQuery({
    queryKey: keys.costs(workspaceId),
    queryFn: () => fetchCosts(workspaceId),
    refetchInterval: showing && 60_000,
  });
  // A sheet that opens reads again, unless the first read is still on its way.
  useEffect(() => {
    const key = keys.costs(workspaceId);
    if (showing && client.isFetching({ queryKey: key }) === 0) void client.invalidateQueries({ queryKey: key });
  }, [showing, client, workspaceId]);
  const unread = useHeldFailure(data ? null : error, isFetching, workspaceId) !== null;
  const retry = useCallback(() => client.refetchQueries({ queryKey: keys.costs(workspaceId) }), [client, workspaceId]);
  return { costs: data?.usage.length ? { ...data, readAt: new Date(dataUpdatedAt) } : null, unread, retry };
}
