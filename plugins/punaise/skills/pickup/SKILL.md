---
name: pickup
description: Pick up a Punaise card as the brief for this session. Use when given a Punaise card link or id, or asked to pick up, resume or continue a card, or to pick up the next card. Finds the next ready card when none is named, offers to claim it, reads the card, its acceptance criteria, handoffs, pull request links, checklist and fields, then says what done means, where to start and what is open.
argument-hint: [card link or id, or "next"]
allowed-tools: mcp__plugin_punaise_punaise__read_card mcp__plugin_punaise_punaise__list_workspaces mcp__plugin_punaise_punaise__search_cards mcp__plugin_punaise_punaise__list_cards mcp__punaise__read_card mcp__punaise__list_workspaces mcp__punaise__search_cards mcp__punaise__list_cards
---

# Pick up a Punaise card

This session has no old chat. The card is the whole brief: what it says is what you know.

The card: $ARGUMENTS

## Steps

1. **Find the card.** A board link (`…/w/<workspace>/c/<card>`) or a card id goes straight to
   `read_card`. A title or a few words go to `search_cards` first; if more than one card matches,
   list them and ask which one.

   With no card given, or "the next card": find the workspace whose `repository` (from
   `list_workspaces`) is this session's repository (`git remote get-url origin`); with none or
   several, ask which workspace. Then ask the person before calling `next_card`, because it claims
   the card it returns: "Claim the next ready card in <workspace>?". On their yes, call it with the
   `workspace_id` (and a `milestone`, `label` or `column` they named). It claims for this session, so
   only call it when this session does the work itself. Its `card` is the card in
   full, as `read_card` returns it; keep `claim.id`, which renewing and releasing need, and say
   which column it took the card from (`column_rule`: named, marked, or by the name Ready). With
   `card: null`, say so with its `skipped` counts (blocked, claimed, waiting on other cards, assigned to others) and stop. A
   refusal that there is no ready column says how to fix it: pass that on.
2. **Read it in full** with `read_card`: the description, the acceptance criteria (`criteria`,
   each with `met` and its `evidence`), the column, the fields (priority, due date, assignee,
   blocked and why, labels), the cards it waits on (`blocked_by`) and the ones waiting on it
   (`blocks`), the checklist, the pull request links, the comments and the activity.
3. **Find the latest handoff**: the newest comment of kind `handoff`. Its sections are Changed,
   Decided, Branch / PR and Next step. Newer plain comments after it may change the picture, so
   read them too (kind `note`). With no handoff, the description is the brief.
4. **Look at the code it points to**, when this session is in that repository, without changing
   the working tree: `git log` and `git diff` against the branch the handoff names, or
   `gh pr view` for its pull request, and compare with what it says changed. Say so when they
   disagree. Switch branches only once the person agrees.
5. **Summarise for the person, briefly:**
   - **what done means**, first, when the card has acceptance criteria: they are the definition of
     done this session works against. "Done means: 3 of 5 met. Open: Tests pass, Docs updated."
     List the unmet ones by text; for the met ones, say what their evidence shows only when it
     matters to the next step. With no criteria, say so in one line and take the description as
     the brief;
   - what the card asks for, in one or two sentences;
   - where things stand: the column, the latest handoff's changes and decisions, the open pull
     requests;
   - what is open: the unticked checklist items, a block and its reason, a due date that is close
     or past;
   - the cards it waits on that are still open (`blocked_by` with `open: true`), by title and link:
     "Waits on 2 open cards: Fix login, Write the docs." A card picked by its link can wait on open
     cards (`next_card` never returns one);
   - **where to start**: the handoff's next step, or your reading of it, as the first concrete
     action, aimed at an unmet criterion where there is one.
6. **The claim.** A card named by its link may already be claimed: `read_card`'s `claim` says by
   whom, through which client and until when; with `mine: true` it is this client's own (picked by
   `next_card`, or by an earlier session), and its `id` is the one to keep. Claimed by someone else, say so and ask before
   going on; never take it over (that is done on the web). Unclaimed, offer to claim it with
   `claim_card`, so another session leaves it alone; keep the claim id it returns. The session that
   does the work claims, not one that hands it out: if this session is going to pass the work to
   another, leave the card unclaimed and tell that session to claim it. The person's
   own writes on the card through this client renew the claim; a claim nobody renews ends after
   its lease (4 hours unless `minutes` says otherwise).
7. Then ask whether to start on that step. With open cards it waits on, say that work may depend
   on them and ask whether to start anyway. Change nothing else on the board while picking up.

## Grants

Punaise gives this client only what the person ticked on its consent page, per workspace: Read,
Comment, Claim cards, Manage cards, Create, Manage the board. Reading a card needs Read; claiming
one, by `claim_card` or `next_card`, needs Claim cards too.

- A claim refused with "you may not claim cards in this workspace", or `next_card` refused for
  "the read and claim grants", means Claim cards is not ticked for this client. A grant given
  before claims existed does not have it. Name the fix: the person ticks Claim cards for this
  client in Punaise, under Connections, Change access. Read the card anyway, unclaimed.

- A card that is "not found, or not granted" is either the wrong id or a workspace this client was
  not granted. Say both possibilities plainly and name the fix: the person adds the workspace to
  this client in Punaise, under Connections, Change access.
- Never try to work around a refusal (another tool, another card, guessing ids).

## Connecting

If the Punaise tools are missing, the server is not signed in yet: ask the person to run `/mcp`,
pick `plugin:punaise:punaise` (or `punaise`, if they added the server themselves) and sign in.
That opens Punaise's consent page, where they tick the workspaces and actions this client gets.

If the other Punaise tools work but one this skill names is missing (`next_card`, say), or a call
refuses a field it names (`criteria` on `update_card`, `evidence` on `update_checklist_item`), this
session's tool list is probably older than the server: a client fetches the tools once per
session. Say so plainly and suggest `/reload-plugins`, or doing the work in a fresh session. Do not
look for other tool names or work around it.
