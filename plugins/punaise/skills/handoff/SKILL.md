---
name: handoff
description: Hand a Punaise card off so a fresh session can pick it up with no chat. Use when the person asks to hand off, record progress or update the card at the end of a stretch of work. Ticks the acceptance criteria the work meets, with evidence, posts a handoff comment (changed, decided, pull requests, next step) and updates the checklist and fields the client's grants allow.
argument-hint: [card link or id]
allowed-tools: mcp__plugin_punaise_punaise__read_card mcp__plugin_punaise_punaise__search_cards mcp__punaise__read_card mcp__punaise__search_cards
---

# Hand off a Punaise card

The next session reads only the card. Write the handoff for someone who never saw this chat.

The card: $ARGUMENTS (with none given, use the card this session picked up; if there is none, ask
for its link).

## Steps

1. **Read the card** with `read_card`, to see its acceptance criteria, checklist, fields and latest
   handoff as they are now, not as they were when the session started.
2. **Gather what happened in this session**, from the work itself (the diff, the commits, the
   branch, the pull requests, the checks that ran), not from memory alone. Say "not verified" for
   anything you did not check.
3. **Check each unmet acceptance criterion** (`criteria` with `met: false`) against that work. A
   criterion is met only when the session can show it: a commit, a pull request URL, a test name or
   command with its result, a page checked. Note the evidence for each met one; a criterion with
   nothing to show stays unmet, however close it is.
4. **Draft the handoff** and show it to the person before posting:
   - **Summary** (the comment's `body`): one or two sentences on where the card stands.
   - **Changed**: what is different now, one item per change, with file or area names.
   - **Decided**: the decisions taken and their reasons, including what was ruled out.
   - **Branch / PR**: the branch name and full GitHub pull request URLs. Pull request URLs are also
     pinned to the card as links.
   - **Next step**: the one concrete action the next session starts with. When criteria stay
     unmet, name them here by text: they are what is left to do.
     Keep it short and factual, and the whole handoff under 20,000 characters. No item is padding:
     leave a section empty rather than fill it.
5. **Post it** once the person agrees, with `comment_on_card` and its `handoff` field
   (`changed`, `decided`, `links`, `next`). The board shows it in that format. Post once: an error
   that starts "handoff saved" means the comment is on the card and only a link failed, so pin that
   link with `link_card` instead. After a timeout or any other doubt, `read_card` before posting
   again.
6. **Update the card where the grants allow**, and only what the session's work settles:
   - tick each met criterion with `update_checklist_item` (`done: true` and `evidence`: a short
     `note`, an https `url`, or both), never without evidence. Evidence replaces both fields, so
     give both when the criterion already has some worth keeping;
   - tick or add checklist items (`update_checklist_item`, `add_checklist_item`);
   - fields with `update_card`: a block and its reason, the priority, the assignee, labels;
   - the column with `move_card`, when the work moves it on (for example to review). Propose the
     done column only when every criterion is met. Moving a card with unmet criteria there is
     refused; `force: true` overrides it and is recorded on the card, so pass it only on the
     person's explicit yes in the chat, after naming the unmet criteria.
     Propose these with the draft and make them only once the person agrees to them too; never mark
     work done that is not.
7. **The claim.** If this session holds the card's claim (`read_card` shows `claim.mine`, or the
   pickup kept its id):
   - the work goes on in this session: renew it with `renew_claim` (the card and the claim id) at
     each handoff, so it does not run out mid-work; the session's own writes on the card renew it
     too;
   - the work stops here: offer to release it with `release_card`, so another session may pick the
     card up. Release last, after the comment, the ticks and the other changes. Moving the card to the done column or archiving it releases the claim by itself.
   A refusal that the claim "is no longer yours" means it ran out or someone took it over on the
   web: say who holds it now, and do not claim it back without asking.
8. Report what was posted and changed (the criteria ticked, with their evidence), the criteria left
   unmet, and what was refused.

## Grants

Punaise gives this client only what the person ticked, per workspace:

| What                                                       | Grant            |
| ---------------------------------------------------------- | ---------------- |
| post the handoff, add pull request links                   | Comment          |
| criteria with evidence, checklist, fields, moving the card | Manage cards     |
| renew or release this session's claim                      | Claim cards      |
| columns and labels themselves                              | Manage the board |

Manage the board is off by default, and a handoff never needs it.

- A refusal reads "not granted", "not found, or not granted", or "you may not …". Say which grant
  was missing for which step, keep going with the rest, and name the fix: the person adds the
  action for this client in Punaise, under Connections, Change access. It takes effect at the next
  call, with no reconnecting.
- Without Comment there is no handoff at all: give the person the drafted text to paste on the
  card instead.
- Never try to work around a refusal.

## Connecting

If the Punaise tools are missing, the server is not signed in yet: ask the person to run `/mcp`,
pick `plugin:punaise:punaise` (or `punaise`, if they added the server themselves) and sign in.

If the other Punaise tools work but one this skill names is missing (`next_card`, say), or a call
refuses a field it names (`criteria` on `update_card`, `evidence` on `update_checklist_item`), this
session's tool list is probably older than the server: a client fetches the tools once per
session. Say so plainly and suggest `/reload-plugins`, or doing the work in a fresh session. Do not
look for other tool names or work around it.
