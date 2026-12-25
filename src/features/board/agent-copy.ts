// Copies what an agent needs to pick a card up, for the sheet's menu and the command palette alike.
import { cardPath } from '@/app/routes.ts';
import { claudeCommand, codexPrompt } from '@/domain/agent-handoff.ts';
import { copyText } from '@/lib/copy-text.ts';
import { notifySuccess } from '@/lib/notify.ts';
import { store } from '@/lib/store.ts';

export type Agent = 'claude' | 'codex';

/**
 * The text the browser refused to copy: its card's sheet shows it, selected, to copy by hand. It
 * names its card, since a refusal can come once that sheet has closed and another has opened.
 */
export const copyRefused = store<{ cardId: string; agent: Agent; text: string } | null>(null);

type CardRef = { id: string; workspace_id: string };

/** The card's own address, without the board's filter. */
export const cardLink = (card: CardRef): string => location.origin + cardPath(card.workspace_id, card.id);

/**
 * Copies the text for `agent` and says `said`; false when the browser refused and the card's sheet
 * shows the text instead. Called straight from the click, which the clipboard asks for.
 */
export async function copyForAgent(agent: Agent, card: CardRef, said: string): Promise<boolean> {
  const text = (agent === 'claude' ? claudeCommand : codexPrompt)(cardLink(card));
  if (!(await copyText(text))) {
    copyRefused.set({ cardId: card.id, agent, text });
    return false;
  }
  notifySuccess(said);
  return true;
}
