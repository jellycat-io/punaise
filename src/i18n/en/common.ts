// What every page can show: the shell, the footer, the account menu, theme, language, sign-in.
export default {
  shell: {
    skip: 'Skip to content',
    sidebar: 'Sidebar ({{shortcut}})',
    home: 'Punaise',
  },
  pageState: {
    notFound: {
      title: 'Page not found',
      heading: 'Page not found',
      text: 'The address may be wrong, or the page is not shared with you.',
      home: 'Go to your workspaces',
      landing: 'Go to the home page',
    },
    reconnecting: {
      title: 'Reconnecting',
      heading: 'Reconnecting to Punaise',
      text: 'The page will come back as soon as the connection does.',
      signIn: 'Sign in',
    },
    failed: {
      title: 'Page not loaded',
      heading: 'This page did not load',
      text: 'Check your connection, then try again.',
      retry: 'Try again',
      retrying: 'Trying again…',
    },
  },
  realtime: {
    paused: 'Live updates paused. Reconnecting…',
    back: 'Live updates are back.',
  },
  footer: {
    nav: 'Docs, legal and source',
    docs: 'Docs',
    privacy: 'Privacy',
    legal: 'Legal notice',
    source: 'Source',
    sourceWhere: 'on GitHub',
    version: 'Version',
    build: ', build',
  },
  theme: {
    group: 'Theme',
    system: 'Follow the system',
    light: 'Light',
    dark: 'Dark',
  },
  language: {
    label: 'Language',
  },
  account: {
    yourAccount: 'Your account',
    account: 'Account',
    connections: 'Connections',
    shortcuts: 'Keyboard shortcuts',
    signOut: 'Sign out',
    signOutFailed: 'You are still signed in: signing out failed. Try again.',
  },
  errors: {
    failed: 'Something went wrong. Try again.',
    someone: 'someone',
  },
  docs: {
    nav: 'Docs pages',
    setup: 'Setup',
    permissions: 'Permissions',
  },
  signIn: {
    link: 'Sign in',
    title: 'Sign in',
    heading: 'Sign in to Punaise',
    consentReason: 'An MCP client is asking for access to your board.',
    github: 'Continue with GitHub',
    or: 'or',
    email: 'Email',
    emailPlaceholder: 'you@example.com',
    sendLink: 'Email me a sign-in link',
    sent: 'Sign-in link sent to {{email}}.',
    checkInbox: 'Check your inbox for the link.',
    closed: 'New accounts are closed for now. Existing accounts sign in as usual.',
    failed: 'Sign-in failed. Try again.',
    signedOut: 'You are signed out. Sign in again.',
  },
  notify: {
    close: 'Close the notification',
    actionHint: '{{message}} {{action}} is in the notifications, Alt+T.',
  },
  ui: {
    close: 'Close',
    navigation: 'Navigation',
    sidebar: 'Sidebar',
  },
  /** A retry found the first try made, its text since changed; the text stays in its field. */
  earlierAdded: 'Your earlier version was added. This one is still in the field.',
  workspaceGone: 'That workspace was deleted, or you are no longer a member.',
  legal: {
    toFill: '[to fill: {{what}}]',
    missing: {
      name: 'legal name',
      status: 'status',
      address: 'address',
      email: 'contact email',
      phone: 'phone',
      director: 'publication director',
    },
  },
} as const;
