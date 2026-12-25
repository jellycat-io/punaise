// The landing page at `/`: the hero, the demo board, the session transcript's notes, connecting an agent.
// The transcript's tool calls and replies are MCP text and stay in the component, in English.
export default {
  heading: 'A kanban board your coding agent can read.',
  header: {
    signIn: 'Sign in',
  },
  hero: {
    subline:
      'Handing work to a new session usually means pasting the old chat into it. With Punaise, the new session reads the card instead.',
    signIn: 'Sign in',
    watch: 'Watch it run',
  },
  demo: {
    columns: {
      ready: 'Ready',
      inProgress: 'In progress',
      done: 'Done',
    },
    card: 'Import the gate address database',
    criteria: {
      load: 'Every known address loads',
      glyphs: 'An address with a wrong glyph is refused',
      test: 'A test covers a duplicate address',
    },
    still: {
      ready: 'Dial from the DHD when the computer is down',
      done: 'Sound the alarm on an unscheduled off-world activation',
    },
    captions: {
      ready: 'Ready: <en>Import the gate address database</en>, 3 criteria.',
      claimed: 'Claude Code calls <en>next_card</en> and gets it. Claimed for 4 hours.',
      started: '<en>move_card</en> to In progress. Criterion 1 met, with a link to the commit.',
      linked: 'PR #198 linked. Checks running.',
      passing: 'Checks passing. Criteria 2 and 3 met.',
      done: 'All 3 met, so <en>move_card</en> to Done goes through.',
    },
    checksPassing: 'Checks passing',
    checksRunning: 'Checks running',
    pause: 'Pause the demo',
    position: 'The demo, step {{step}} of {{total}}:',
  },
  shots: {
    heading: 'Where the last session left off',
    board: {
      alt: 'The Stargate Command board in Punaise, in four columns: Backlog, Ready, In progress and Done. In Ready, “Lock chevron 7”, urgent, waits on 1 card, “Fix the power draw when the seventh chevron engages”, which is in progress. In In progress, below that card, “Check GDO codes before the iris opens” is urgent, has 2 of 3 criteria met and pull request #214, and is claimed via Claude Code.',
    },
    sheet: {
      alt: 'The sheet of “Check GDO codes before the iris opens”, open over the board: its description, and its acceptance criteria with 2 of 3 met.',
    },
    claim: {
      heading: 'Four hours, renewed by its writes',
      text: 'The session’s writes on the card keep renewing it. If it crashes, the claim runs out on its own, or you take it over from the web.',
      alt: 'The card’s Claim field: claimed via Claude Code for 4 hours, with Release and Take over buttons.',
    },
    activity: {
      heading: 'Stamped from the token',
      text: 'The database signs every step with the person and the client in the OAuth token. An agent can’t put another name on one.',
      alt: 'The card’s activity, one line folded open: Claude Code, 6 steps, by carter. Claimed the card, moved the card to In progress, met the criterion “An unknown code keeps the iris shut” with commit 7f3a9c2, met the criterion “A test covers a revoked code” with sgc/dialing-computer#214, added the link sgc/dialing-computer#214, handed off.',
    },
    pr: {
      heading: 'Linked with no GitHub permission',
      text: 'The status comes from the GitHub App on the repository, not from the agent. Pasting the link asked neither of you for GitHub access.',
      alt: 'The link sgc/dialing-computer#214, a pull request: open, checks running, 2 of 9.',
    },
    handoff: {
      heading: 'Read first by the next session',
      text: '<code>read_card</code> points a new session at the latest handoff, so it starts from this comment, not from the old chat.',
      alt: 'A handoff from carter via Claude Code: “Codes now checked against the active list; the control room display is next.” Changed: GDO codes are checked against the active list, not the history. Decided: a revoked code counts as unknown, so the iris stays shut. Next step: show the sending team’s designation on the control room display.',
    },
  },
  transcript: {
    heading: 'How the session got there',
    intro:
      'A session asks <code>next_card</code> for work and gets the top card in <en>Ready</en>, claimed for 4 hours. This is the one that left the card above, shortened.',
    calls: 'Calls',
    refused: 'Refused:',
    reply: 'Reply:',
    notes: {
      next: '<en>Lock chevron 7</en> would come first, but it waits on the power fix, so it is skipped.',
      refused:
        'The database sends this to every client. Forcing the move is one argument away, and the card would keep the unmet count.',
      handoff: 'Its next step is the criterion the move was refused for.',
    },
  },
  connect: {
    heading: 'Connect your agent',
    claude: 'Claude Code: install the plugin. It adds <code>/punaise:pickup</code> and <code>/punaise:handoff</code>.',
    claudeLabel: 'the plugin commands',
    codex: 'Codex: add the server to <code>~/.codex/config.toml</code>, then run <code>codex mcp login punaise</code>.',
    codexLabel: 'the Codex configuration',
  },
  copy: {
    button: 'Copy {{label}}',
    copied: 'Copied',
    failed: 'Copying failed. Select the lines and copy them instead.',
  },
} as const;
