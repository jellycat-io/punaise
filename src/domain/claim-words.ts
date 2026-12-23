// A claim in words: "Claimed by Max via Claude Code since 14:02, until 18:02". A time on another
// day than now gets its date. English, as the rest of the app's text.

type ClaimLike = {
  user_id: string;
  client_name: string | null;
  claimed_at: string;
  expires_at: string;
  holder: { display_name: string } | null;
};

const dayKey = (d: Date, timeZone?: string) =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }).format(d);

/** "14:02" today, "24 Dec 14:02" on another day. */
export function clockTime(iso: string, now: Date = new Date(), timeZone?: string): string {
  const at = new Date(iso);
  const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone }).format(at);
  if (dayKey(at, timeZone) === dayKey(now, timeZone)) return time;
  const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone }).format(at);
  return `${date} ${time}`;
}

/** Who holds the claim: "you" for the viewer, else their name, "a deleted user" once gone. */
export const claimHolder = (claim: ClaimLike, me: string): string =>
  claim.user_id === me ? 'you' : (claim.holder?.display_name ?? 'a deleted user');

/** The claim in full: holder, client when there is one, since and until. */
export function claimText(claim: ClaimLike, me: string, now: Date = new Date(), timeZone?: string): string {
  const via = claim.client_name ? ` via ${claim.client_name}` : '';
  return (
    `Claimed by ${claimHolder(claim, me)}${via} since ${clockTime(claim.claimed_at, now, timeZone)}, ` +
    `until ${clockTime(claim.expires_at, now, timeZone)}`
  );
}

/** Whether the viewer's own web session holds the claim: the one they release without asking. */
export const ownWebClaim = (claim: ClaimLike, me: string): boolean =>
  claim.user_id === me && claim.client_name === null;
