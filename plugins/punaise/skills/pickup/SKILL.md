---
name: pickup
description: Pick up a Punaise card as the brief for this session. Use when given a Punaise card link or id, or asked to pick up, resume or continue a card. Reads the card, its handoffs, pull request links, checklist and fields, then says where to start and what is open.
argument-hint: <card link or id>
allowed-tools: mcp__plugin_punaise_punaise__read_card mcp__plugin_punaise_punaise__list_workspaces mcp__plugin_punaise_punaise__search_cards mcp__plugin_punaise_punaise__list_cards mcp__punaise__read_card mcp__punaise__list_workspaces mcp__punaise__search_cards mcp__punaise__list_cards
---

# Pick up a Punaise card

This session has no old chat. The card is the whole brief: what it says is what you know.

The card: $ARGUMENTS

## Steps

1. **Find the card.** A board link (`…/w/<workspace>/c/<card>`) or a card id goes straight to
   `read_card`. A title or a few words go to `search_cards` first; if more than one card matches,
   list them and ask which one. With no card given, ask for its link.
2. **Read it in full** with `read_card`: the description, the column, the fields (priority, due
   date, assignee, blocked and why, labels), the checklist, the pull request links, the comments
   and the activity.
3. **Find the latest handoff**: the newest comment of kind `handoff`. Its sections are Changed,
   Decided, Branch / PR and Next step. Newer plain comments after it may change the picture, so
   read them too (kind `note`). With no handoff, the description is the brief.
4. **Look at the code it points to**, when this session is in that repository, without changing
   the working tree: `git log` and `git diff` against the branch the handoff names, or
   `gh pr view` for its pull request, and compare with what it says changed. Say so when they
   disagree. Switch branches only once the person agrees.
5. **Summarise for the person, briefly:**
   - what the card asks for, in one or two sentences;
   - where things stand: the column, the latest handoff's changes and decisions, the open pull
     requests;
   - what is open: the unticked checklist items, a block and its reason, a due date that is close
     or past;
   - **where to start**: the handoff's next step, or your reading of it, as the first concrete
     action.
6. Then ask whether to start on that step. Change nothing on the board while picking up.

## Grants

Punaise gives this client only what the person ticked on its consent page, per workspace: Read,
Comment, Manage cards, Create, Manage the board. Picking up needs Read only.

- A card that is "not found, or not granted" is either the wrong id or a workspace this client was
  not granted. Say both possibilities plainly and name the fix: the person adds the workspace to
  this client in Punaise, under Connections, Change access.
- Never try to work around a refusal (another tool, another card, guessing ids).

## Connecting

If the Punaise tools are missing, the server is not signed in yet: ask the person to run `/mcp`,
pick `plugin:punaise:punaise` (or `punaise`, if they added the server themselves) and sign in.
That opens Punaise's consent page, where they tick the workspaces and actions this client gets.
