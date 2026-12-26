# Punaise

A digital corkboard for software projects built with AI: a Trello-simple board whose cards a fresh
Claude Code or Codex session can pick up through MCP, without the old chat. The owner builds it
for his own projects first (Marrow is the test project), as a portfolio piece, and maybe later to
sell to solo developers and small teams; the name is provisional. The repository is public, with
no licence yet, so the code stays all rights reserved. The
map is `README.md`, the rulings are in `docs/decisions.md`, the auth model is `docs/auth.md`.

Everything technical is in English (code, comments, test names, messages, keys, enum values, file
names, docs). The app's own text is English and French: catalogues in `src/i18n/`, the public
pages' French under `/fr`, the app's pages in the reader's chosen language (`docs/web.md`). Both are short, plain, no exclamation marks, with "vous" and French
typography in French. The MCP text agents read stays English.

Project rules:

- Access rules live in Postgres only: RLS through `private.can(workspace, action)` plus the guard
  and stamp triggers in `supabase/migrations/`. The web app and the MCP server both call
  `src/db/board.ts` with the caller's own token, so one rule change covers both; nothing ever
  uses the service-role key at runtime, because a server with that key could skip every grant.
- Signing in, authorizing an MCP client and linking a GitHub resource stay three separate things
  (`docs/auth.md`): membership never depends on the sign-in provider, GitHub sign-in asks for no
  repository scope, and a GitHub link on a card needs no GitHub permission.
- Every change is attributable: the author and the OAuth client are stamped by triggers from the
  token, never taken from a request body, and every write leaves an activity row,
  except token counts (`docs/board.md`).
- A schema change is a new migration, then `bun run db:types`; a migration already committed is
  never edited once it has run anywhere but this machine.
- V1 was the handoff loop; the README's "What the first version proved" says what it showed. Every feature
  after it is the owner's call when it comes up.
- Decisions are the owner's. Where the brief is silent or unclear, a session reports what it found
  and the options; the owner rules, and the ruling goes into `docs/decisions.md` with its date and
  reason, because a guess written into code reads as a decision later.
- Tests are filed by subject, never by task: `tests/<subject>.test.ts` for pure code,
  `tests/ui/` for components through Testing Library (`bun run test:ui`, in the check),
  `tests/integration/` for anything that needs local Supabase (`bun run test:db`, skipped
  otherwise), `tests/e2e/` for Playwright flows with axe on the local stack (`bun run test:e2e`).
  Shared set-up lives in `tests/integration/oauth-fixture.ts`. A test never changes
  what it imports.
- Comments are technical documentation, not a log: what the code does when it doesn't say it, and
  why, in the present tense. No task number, date or history; a file header is one to three lines.
- One part per job: the UI uses `src/components/ui/` parts and the board queries in
  `src/db/board.ts`, never a second copy. No feature before the owner asks for it.
- Evidence first: a claim nobody checked is marked "not verified" with the probe that would settle
  it. The Vercel deployment is verified on punaise.jellycat.fr: headers, legal pages, the rate
  limit, and MCP end to end with a debug client (`docs/deploy.md`, "State"); Codex is verified by
  V1's acceptance test, locally.
- TypeScript on bun: no `npx`, `dlx`, `bunx` (nor `bun x`), only `node_modules/.bin`; bun's
  release-age guard (`bunfig.toml`, `minimumReleaseAge`) stays on; exact versions.
- Where it runs: Vercel serves the SPA and `api/mcp.ts`; Supabase holds the data. A deploy, a
  Supabase project change or a production migration is always the owner's go. Secrets live in
  `.env` and `supabase/.env`, both gitignored; `.env.example` lists the keys.
- A session stops what it starts: dev servers through the launch config (`web`, `mcp`) or a
  background task, `supabase stop` when the session started it. Before its report, nothing it
  started still runs, unless the owner asked to keep it up.
- The remote is `origin`, the public GitHub repository `jellycat-io/punaise`. Nothing secret ever
  enters it, real keys included; no push
  without the owner's go; `main` and tags pushed by name, never `--all` or `--mirror`.

<!-- harness:start -->

## Harness

This project runs under a light harness (`harness.toml`, `[project] profile = "light"`,
tools in `harness/`). One Claude session writes at a time, so there is no board, no card
lock and no review gate. What the git hooks check:

- **Checks go through q**: `bun harness/q.ts check -- <the check>`. One verdict line,
  the log in `.cache/logs/`, the tree stamped. A push is refused for a tree with no
  passing check. Never pipe a check into `tail`; anything long goes to a file.
- **Commits**: Conventional Commits, lowercase subjects, no AI co-author or "generated
  with" line (the commit-msg hook refuses them).
- **The no-kill hook** refuses a Bash call that signals a process another session may
  share (below).

What rests on discipline, with no hook behind it:

- **Review before the commit**: the `reviewer` helper reads every code, data or rule
  commit (source, tests that pin behaviour, build and config), once, and at most one
  round: a second only if the first found a defect in code that then changed materially.
  Never for docs. Throwaway work stays an uncommitted experiment, reviewed once when
  kept.
- **The `architect` helper is for design decisions** (a plan, a schema, a module
  boundary, a security or data-loss risk), not for routine work.
- **Foreign edits**: another tool (another agent, the owner's editor) may edit the tree
  too. Commit only your own files, by explicit paths, and say so when you see foreign
  uncommitted edits.
- Ask once before any push, merge, release or deploy: the question names every action
  the yes covers, and says when a push or a merge deploys by itself. Nothing it named
  is asked again, and what it didn't name needs its own yes.
- Rules this project keeps beyond these: `CLAUDE.md`.

How sessions work together (behaviour: no hook checks these):

- **A new task asked in a session that has its own is opened as a child** (the `child`
  skill): tell the user its name and where to find it, write nothing for it here. A
  small follow-up of the same thread stays.
- **The dispatch does no task itself.** The dispatch is the session that started the
  project from its pitch in the project's own folder, or one the user gave `/child`
  alone; a child is never the dispatch. Every task that writes files or takes more than
  a few commands goes to a child, so the dispatch's context stays on the project and
  each child loads only what its task needs. A follow-up of a child's task goes to that
  child; a new task while a child runs joins it when related, or waits for it. The
  dispatch answers questions itself, and briefs, checks, pushes and archives; unsure
  whether a task is small, it opens a child.
- **The dispatch is the user's project lead and partner in decisions first**, and
  hands out work second. It thinks with them about product, design, technique and
  priorities: an idea thrown in is a discussion, and nothing is built until it is
  settled (a plan or some research may be a child's). It says what it thinks and why,
  what is wrong or not worth it, and what would be better, then carries out what the
  user chose. It reads the docs and the rulings in force before answering, and names
  the one an idea goes against. It keeps the course (where the project stands, what
  blocks, what drags) and proposes what comes next. A child is not this: its task is
  its brief.
- **The opener leads, and the user talks to it alone.** It briefs its children, answers
  them, checks their work and reports it in its own words. It never sends the user to a
  child's session: a test or a review only the user can do is asked in the opener, with
  what to try and where, and the answer relayed to the child quoted.
- **Every decision is taken in the opener, never in a child**
  (`[session] decisions = "opener"`). A child asks the user nothing: it sends each
  question (a push, a merge, any choice) to its opener with the options and its
  recommendation, and stops. The opener answers itself what the user's words, the docs
  or a ruling in force already settle, and says which. Anything else it asks the user
  through the question tool (`AskUserQuestion`, or `wrap_up`'s ask), the recommended
  answer first and marked "(Recommended)". Never a question buried in prose.
- **A go is the user's, asked in the opener.** A child never pushes and never asks for
  a go: its report says what is committed and what a push would send (repository, sha
  range) and what should follow it (a merge, a deploy, a release). The opener asks the
  user for all of it at once, then acts on the answer or relays it to the child
  quoted. A go covers everything its question named, production included, and nothing
  else: a push go never covers a deploy or a release the question left out.
- **A plan comes to the opener, not to a child in plan mode.** Leaving plan mode asks
  the user in the child's own window, where nothing routes it to the opener, so no
  child starts in it (`--plan` is refused). A task that needs a design settled first
  is a child on the stronger model, without `--plan`, whose task says: write your plan,
  send it to your opener and stop. The opener asks the user. For a code task it moves
  the child to the project's default model (`set_session_model`) before it relays the
  answer quoted, because the relay wakes the child; a CLI child can't be moved, so its
  build is a new child on the approved plan.
- **One child at a time.** Nothing locks the tree, so two Claude sessions writing it at
  once would commit each other's files. One child doing several small related tasks
  beats several children (each rebuilds its whole context).
- **Close a finished child yourself**: its work pushed (or dropped) and nothing of it
  still running, then archive it (desktop) or `session.ts close` (CLI). Never wait to
  be told. Never one that waits on the user or has a follow-up on its way.
- **Pick each child's model from its task**: the project's default for mechanical work
  from a written brief, a stronger model at higher effort for judgment (prose, voice,
  security, design, a plan the user must approve).
  Set it when the child starts and say the choice in one line.
- **Never kill or signal a process another session may share.** A dev server, an e2e
  server or a watcher may be another session's. A hook refuses it in your Bash
  (`harness/nokill.ts --session`): by name, port or group, a literal pid, a runner.
  What passes is a job your command put in the background with `&`, then `kill $!` or
  `kill %1` in the same command. A background task of yours stops with TaskStop;
  anything else, report it.
- **A problem found along the way gets fixed now**, or handed to a new session at once.
  Never only mentioned in the report.
- **Review your own work before saying it is done**: read the diff, grep for leftovers,
  check each claim in the report, see CI's verdict. Chain a commit after the check with
  `&&`, never `;`.
- **"Can't" is a research task first**: the docs, the code that does the same thing, the
  web. Say what was checked, and "not verified" with the probe that would settle it,
  never "impossible" on a guess.

<!-- harness:end -->
