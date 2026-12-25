// Token counts: what a client reports for the claim it holds, and what the web reads back by card.
// Postgres functions are the only way in and out, so no read names a person or a claim.
import type { Db } from './board.ts';
import { refusedBy } from './refusal.ts';

/** The five counts Anthropic prices apart. */
export type TokenCounts = {
  input: number;
  output: number;
  cache_write_5m: number;
  cache_write_1h: number;
  cache_read: number;
};
export type ModelUsage = TokenCounts & { model: string };

/** One card's tokens on one model, over every claim that reported some. */
export type CardUsage = ModelUsage & {
  card_id: string;
  milestone_id: string | null;
  /** The UTC days those claims span, `YYYY-MM-DD`: the first one's start and the last count. */
  first_day: string;
  last_day: string;
  /** When the card's last count came, on any model. */
  last_reported_at: string;
};

/** Whether a claim the calling client holds takes token counts: it was made with the grant. */
export async function claimTakesUsage(db: Db, claimId: string): Promise<boolean> {
  const { data, error } = await db.rpc('claim_takes_usage', { claim: claimId });
  if (error) throw refusedBy('claim card', error.message);
  return data;
}

/** `ended_ms_ago` comes only with a refusal for totals sent, not `closing`, after the claim ended. */
export type Reported = { stored: boolean; ended_ms_ago?: number };

/** Stores a claim's running totals; `closing` says they are those of a claim that ended, as it ended. */
export async function reportUsage(db: Db, claimId: string, models: ModelUsage[], closing = false): Promise<Reported> {
  const { data, error } = await db.rpc('report_usage', { claim: claimId, usage: models, closing });
  if (error) throw refusedBy('report usage', error.message);
  return data as Reported;
}

/** Every measured card of a workspace, archived ones included, one row per card and model. */
export async function listUsage(db: Db, workspaceId: string): Promise<CardUsage[]> {
  const { data, error } = await db.rpc('card_costs', { ws: workspaceId });
  if (error) throw refusedBy('read costs', error.message);
  return data as CardUsage[];
}

/** How many cards carry counts of the signed-in person's, in every workspace. */
export async function countMyMeasuredCards(db: Db): Promise<number> {
  const { data, error } = await db.rpc('my_measured_cards');
  if (error) throw refusedBy('read counts', error.message);
  return data;
}

/** Deletes every count of the signed-in person's; a claim they still hold reports nothing more. */
export async function deleteMyUsage(db: Db): Promise<void> {
  const { error } = await db.rpc('delete_my_usage');
  if (error) throw refusedBy('delete counts', error.message);
}
