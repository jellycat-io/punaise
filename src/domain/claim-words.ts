// A claim in words: "Claimed by Max via Claude Code since 14:02, until 18:02". A time on another
// day than now gets its date.
import type { TFunction } from 'i18next';
import { clientShortName } from './clients.ts';
import { clock, dayKey, dayMonth } from './when.ts';

type Words = TFunction<'words'>;

type ClaimLike = {
  user_id: string;
  client_name: string | null;
  claimed_at: string;
  expires_at: string;
  holder: { display_name: string } | null;
};

/** "14:02" today, "24 Dec 14:02" on another day ("24 déc. à 14:02" in French). */
export function clockTime(t: Words, iso: string, now: Date = new Date(), timeZone?: string): string {
  const time = clock(iso, timeZone);
  return dayKey(iso, timeZone) === dayKey(now, timeZone)
    ? time
    : t('date.dayClock', { date: dayMonth(t, iso, timeZone), time });
}

/** Who holds the claim: "you" for the viewer, else their name, "a deleted user" once gone. */
export const claimHolder = (t: Words, claim: ClaimLike, me: string): string =>
  claim.user_id === me ? t('claim.you') : (claim.holder?.display_name ?? t('deletedUser'));

/** The claim in full: holder, client when there is one, since and until. */
export function claimText(t: Words, claim: ClaimLike, me: string, now: Date = new Date(), timeZone?: string): string {
  const words = {
    holder: claimHolder(t, claim, me),
    since: clockTime(t, claim.claimed_at, now, timeZone),
    until: clockTime(t, claim.expires_at, now, timeZone),
  };
  return claim.client_name
    ? t('claim.textVia', { ...words, client: clientShortName(claim.client_name) })
    : t('claim.text', words);
}

/** Whether the viewer's own web session holds the claim: the one they release without asking. */
export const ownWebClaim = (claim: ClaimLike, me: string): boolean =>
  claim.user_id === me && claim.client_name === null;
