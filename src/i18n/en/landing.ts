// The landing page at `/`: the hero, the demo board, the session transcript's notes, connecting an agent.
// The transcript's tool calls and replies are MCP text and stay in the component, in English.
export default {
  heading: 'A kanban board your coding agent can read.',
  header: {
    signIn: 'Sign in',
  },
  hero: {
    subline:
      'Punaise is a small board with an MCP server. A Claude Code or Codex session calls <code>next_card</code>, gets the top card in Ready, and holds a claim on it for 4 hours while it works.',
    signIn: 'Sign in',
    watch: 'Watch it run',
  },
  demo: {
    columns: {
      ready: 'Ready',
      inProgress: 'In progress',
      done: 'Done',
    },
    card: 'Rate limit the MCP endpoint',
    criteria: {
      limit: '429 after 60 calls a minute',
      header: 'A Retry-After header',
      test: 'A test covers the limit',
    },
    still: {
      ready: 'Import cards from a CSV',
      done: 'Write the privacy notice',
    },
    captions: {
      ready: 'Ready: Rate limit the MCP endpoint, 3 criteria.',
      claimed: 'Claude Code calls <tool>next_card</tool> and gets it. Claimed for 4 hours.',
      started: '<tool>move_card</tool> to In progress. Criterion 1 met, with a link to the commit.',
      linked: 'PR #42 linked. Checks running.',
      passing: 'Checks passing. Criteria 2 and 3 met.',
      done: 'All 3 met, so <tool>move_card</tool> to Done goes through.',
    },
    checksPassing: 'Checks passing',
    checksRunning: 'Checks running',
    pause: 'Pause the demo',
    position: 'The demo, step {{step}} of {{total}}:',
  },
  transcript: {
    heading: 'A session, abridged',
    calls: 'Calls',
    refused: 'Refused:',
    reply: 'Reply:',
    notes: {
      next: 'Top of Ready. Nobody else gets it for 4 hours.',
      tick: 'The tick carries its evidence: here, the commit.',
      link: 'Live status once the GitHub App is on the repo.',
      refused: 'It can’t skip the work by accident.',
      moved: 'The activity says “via Claude Code”.',
    },
    facts: {
      dependencies:
        'A card can wait on up to 20 others. <code>next_card</code> skips it until they’re done or archived.',
      claims: 'A claim lasts 15 minutes to 12 hours, and the holder’s own writes renew it.',
      grants: 'A client reaches only the workspaces and actions you tick for it.',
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
