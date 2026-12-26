// The landing page at `/`: the hero, the demo board, the screenshots' rows, the transcript's notes,
// connecting an agent. The transcript's tool calls and replies are MCP text and stay in the
// component, in English; so do the demo's calls.
export default {
  heading: 'A shared board for your coding agents.',
  social: {
    alt: 'The Punaise wordmark, the heading “A shared board for your coding agents.”, the Claude Code and Codex badges, and a Punaise board with a card claimed via Claude Code.',
  },
  header: {
    signIn: 'Sign in',
  },
  hero: {
    subline:
      'Claude Code and Codex pick up tasks, work against acceptance criteria, and hand off to the next session. No need to paste the previous conversation.',
    watch: 'Watch the workflow',
    start: 'Get started',
    connect: 'Connect an agent',
    clients: 'Works with',
  },
  demo: {
    columns: {
      ready: 'Ready',
      inProgress: 'In progress',
      done: 'Done',
    },
    card: 'Check GDO codes before the iris opens',
    criteria: {
      unknown: 'An unknown code keeps the iris shut',
      team: 'The control room sees which team sent the code',
      test: 'A test covers a revoked code',
    },
    still: {
      ready: 'Dial from the DHD when the computer is down',
      done: 'Import the gate address database',
    },
    captions: {
      ready: 'Ready: <en>Check GDO codes before the iris opens</en>, 3 criteria.',
      claimed: 'Claude Code calls <en>next_card</en> and claims the card for 4 hours.',
      started: 'It moves the card to <en>In progress</en> and meets the first criterion, with the commit as evidence.',
      linked: 'It links PR #214, the evidence for the test criterion. Checks running.',
      refused: '<en>move_card</en> to <en>Done</en> is refused: one criterion is unmet.',
      handoff: 'Claude Code posts a handoff that names that criterion as the next step, and releases the card.',
      resumed: 'Codex opens the card, reads the handoff first and claims the card.',
      passing: 'Codex meets the last criterion. Checks passing.',
      done: 'All 3 met, so <en>move_card</en> to <en>Done</en> goes through.',
    },
    waiting: 'No agent yet',
    refused: 'Refused',
    handoff: 'Handoff',
    checksPassing: 'Checks passing',
    checksRunning: 'Checks running',
    pause: 'Pause the demo',
    restart: 'Restart the demo',
    previous: 'Previous step',
    next: 'Next step',
    position: 'Step {{step}} of {{total}}:',
  },
  shots: {
    heading: 'Pick up exactly where you left off',
    scenario: 'Demo scenario',
    board: {
      alt: 'The Stargate Command board in Punaise, in four columns: Backlog, Ready, In progress and Done. In Ready, “Lock chevron 7”, urgent, waits on 1 card, “Fix the power draw when the seventh chevron engages”, which is in progress. In In progress, below that card, “Check GDO codes before the iris opens” is urgent, has 2 of 3 criteria met and pull request #214, and is claimed via Claude Code.',
    },
    sheet: {
      alt: 'The sheet of “Check GDO codes before the iris opens”, open over the board: its description, and its acceptance criteria with 2 of 3 met.',
    },
    claim: {
      heading: 'Two agents won’t pick up the same task',
      text: 'A claim lasts four hours, and every write the session makes on the card renews it. If the session crashes, the claim runs out on its own, or you take it over from the web.',
      alt: 'The card’s Claim field: claimed via Claude Code for 4 hours, Claude Code is working, last active at 10:25, with Release and Take over buttons.',
    },
    activity: {
      heading: 'Know exactly who did what',
      text: 'The database attributes each action to the authenticated user and client, read from the OAuth token. An agent can’t put another name on one.',
      alt: 'The card’s activity, one line folded open: Claude Code, 6 steps, by carter. Claimed the card, moved the card to In progress, met the criterion “An unknown code keeps the iris shut” with commit 7f3a9c2, met the criterion “A test covers a revoked code” with sgc/dialing-computer#214, added the link sgc/dialing-computer#214, handed off.',
    },
    pr: {
      heading: 'Track pull requests without giving agents repository access',
      text: 'Pasting a link gives an agent no access to the repository. The status comes from the GitHub App, installed separately on the repository with read-only permissions.',
      alt: 'The link sgc/dialing-computer#214, a pull request: open, checks running, 2 of 9.',
    },
    handoff: {
      heading: 'The next session starts from the handoff',
      text: '<code>read_card</code> points the next session at the latest handoff, whichever client wrote it, so Codex can carry on where Claude Code stopped.',
      alt: 'A handoff from carter via Claude Code: “Codes now checked against the active list; the control room display is next.” Changed: GDO codes are checked against the active list, not the history. Decided: a revoked code counts as unknown, so the iris stays shut. Next step: show the sending team’s designation on the control room display.',
    },
    grants: {
      heading: 'Grant each agent only what it needs',
      text: 'Claude Code and Codex are authorized separately, per workspace and per action. Revoking one on the Connections page cuts it off at its next request, whatever tokens it still holds.',
      alt: 'Two clients on the Connections page. Claude Code, last used just now, may read, comment, manage cards, create and claim cards on Stargate Command. Codex, never used yet, has the same actions but create. Each has Change access and Revoke buttons.',
    },
  },
  transcript: {
    heading: 'The MCP calls, from claim to <en>Done</en>',
    intro:
      'Claude Code takes the card with <code>next_card</code> and stops at a refused move. Codex finishes it from the handoff. The replies are shortened; the refusal is the server’s own.',
    sessions: {
      claude: 'Session 1',
      codex: 'Session 2',
    },
    all: 'View all {{count}} MCP calls',
    calls: 'Calls',
    refused: 'Refused:',
    reply: 'Reply:',
    notes: {
      next: '<en>Lock chevron 7</en> would come first, but it waits on the power fix, so it is skipped.',
      refused: 'Every client gets the same refusal. An override has to be asked for, and the card records it.',
      handoff: 'Its next step is the criterion the move was refused for.',
      read: 'A new session starts from the latest handoff, not from the old chat.',
      done: 'All three criteria have evidence now, so the same move goes through.',
    },
  },
  connect: {
    heading: 'Connect your agent',
    steps: {
      board: 'Create a board.',
      connect:
        'Connect Claude Code or Codex. The first call opens a consent page where you tick the workspaces and actions it gets.',
      card: 'Give it a card link, or ask it for the next card.',
    },
    claude: 'Claude Code: install the plugin. It adds <code>/punaise:pickup</code> and <code>/punaise:handoff</code>.',
    claudeLabel: 'the plugin commands',
    codex: 'Codex: add the server to <code>~/.codex/config.toml</code>, then run <code>codex mcp login punaise</code>.',
    codexLabel: 'the Codex configuration',
    clients:
      'Claude Code and Codex are the verified clients. Punaise runs no model: your agents keep the Claude or ChatGPT subscription you already have.',
    setup: 'Setup in detail',
    permissions: 'How permissions work',
  },
  closing: {
    heading: 'Put your next task on a card',
    signIn: 'Sign in',
    source: 'Source on GitHub',
    credit: 'Built and used by <a>Jellycat Studio</a>',
  },
  copy: {
    button: 'Copy {{label}}',
    copied: 'Copied',
    failed: 'Copying failed. Select the lines and copy them instead.',
  },
} as const;
