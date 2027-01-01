// A card is named by its id or by its board link (`…/w/<workspace>/c/<card>`): the link is
// what the owner pastes into a fresh session, so every tool that takes a card takes both.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/** The card id inside an id or a card link, or null when there is none. */
export function parseCardRef(ref: string): string | null {
  const text = ref.trim();
  const inLink = /\/c\/([0-9a-f-]{36})(?:[/?#]|$)/i.exec(text);
  if (inLink?.[1] && UUID.test(inLink[1])) return inLink[1].toLowerCase();
  const whole = new RegExp(`^${UUID.source}$`, 'i');
  return whole.test(text) ? text.toLowerCase() : null;
}

/** A workspace's board. */
export const workspaceLink = (appUrl: string, workspaceId: string): string =>
  `${appUrl.replace(/\/+$/, '')}/w/${workspaceId}`;

/** The link the board shows for a card, the one a handoff gives to the next session. */
export function cardLink(appUrl: string, workspaceId: string, cardId: string): string {
  return `${workspaceLink(appUrl, workspaceId)}/c/${cardId}`;
}
