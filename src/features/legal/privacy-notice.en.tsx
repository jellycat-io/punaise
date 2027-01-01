import { AppLink } from '@/app/link.tsx';
import { Fact, LegalPage } from './legal-page.tsx';
import { PUBLISHER } from './publisher.ts';

/** What Punaise keeps about a person, why, for how long, and their rights (GDPR, articles 13 and 14), in English. */
export function PrivacyNoticeEn() {
  return (
    <LegalPage title="Privacy notice">
      <section>
        <h2>Who is responsible</h2>
        <p>
          The controller of your data is <Fact value={PUBLISHER.name} missing="name" />,{' '}
          <Fact value={PUBLISHER.address} missing="address" />. Write to{' '}
          <Fact value={PUBLISHER.email} missing="email" /> about anything in this notice.
        </p>
      </section>
      <section>
        <h2>What is kept, and why</h2>
        <ul>
          <li>
            Your account: email address, sign-in times, the IP address and browser of each open session, and from GitHub
            if you sign in with it, your username, name and avatar address. Your display name comes from GitHub, or from
            the start of your email address. To sign you in and show who wrote what. Legal basis: the contract you
            accept by using Punaise.
          </li>
          <li>
            What you write: workspaces and their columns, cards and their details (priority, due date, why one is
            blocked, who it is assigned to, labels, milestone, checklists, acceptance criteria and their evidence, which
            cards it waits on), milestones, comments, handoffs and GitHub links, and the activity log of who changed
            what and through which client. That is the service itself. Same basis.
          </li>
          <li>
            Your claims: which card you or one of your MCP clients is working on, since when and until when. To keep two
            sessions off the same card, and to show the workspace’s members when the client was last active. A claim
            goes when it is released or taken over, when you leave its workspace, when the card is done or archived, and
            once it has run out, at the next pickup in its workspace; it also goes with the card or your account. Same
            basis.
          </li>
          <li>
            Token counts, if you turn them on for a client: how many tokens it used while it held a card, by model, and
            when. To show what a card cost at least. Members of the workspace see the card&apos;s tokens by model, its
            estimated cost and when they were counted, without your name, but the card&apos;s activity shows who claimed
            it. Punaise receives no prompt, answer or file this way. The counts are deleted with the card, or when you
            delete them on your account page. If you delete your account, they stay on the card with no link to you.
            Same legal basis.
          </li>
          <li>
            Your notifications: worked out from the activity log, plus which ones you have read. To show what others,
            and your own MCP clients, did to the cards you created or are assigned. Same basis.
          </li>
          <li>
            The MCP clients you authorize, what you allowed each to do, and when each was last used (to within five
            minutes). To enforce those limits and tell your clients apart. Only you see when they were used, and it goes
            when you revoke the client. Same basis.
          </li>
          <li>
            Your grant history: each time a client&apos;s access to a workspace, or to creating workspaces on your
            account, was given, changed or removed. Only you see it, and it goes with your account. To keep a record of
            what you allowed. Same basis.
          </li>
          <li>
            If a workspace owner links the GitHub App: the GitHub accounts and repositories GitHub showed them, which of
            those they linked to the workspace, and when; for each linked pull request, its state and how many checks
            passed, failed or are running, with no title and no names. To show live status on cards. A link goes when it
            is unlinked, or when the owner who made it leaves the workspace or deletes their account; the names of the
            accounts and repositories GitHub showed, linked or not, stay until the App is uninstalled on GitHub. The
            record of which ones the owner can reach goes once the linking is finished or cancelled; one left unfinished
            goes at a later linking. Same basis.
          </li>
          <li>
            Technical logs. The sign-in service records sign-ins and account changes, with your email address, and IP
            addresses. The MCP server writes one line per request, with your user id and the client&apos;s id, and one
            per tool call, with the tool and the client&apos;s id. When a call is refused, that line also holds the
            error message, which can quote what the client sent and what the workspace holds: names of members, columns,
            labels and milestones, card titles, acceptance criteria. The GitHub App writes one line per request, with
            the numbers of the installation, repository and pull request and the id of the card or workspace. To keep
            the service secure and find faults. Legal basis: legitimate interest in a secure service.
          </li>
        </ul>
        <p>No advertising, no analytics, no tracking, and nothing is sold or shared for marketing.</p>
      </section>
      <section>
        <h2>How long</h2>
        <p>
          Your account is kept until you delete it, and so is the sign-in service&apos;s record of it. A workspace only
          you belong to goes with your account. In one you share, what you wrote stays, shown as written by a deleted
          user, until it is deleted or an owner deletes the workspace. Supabase keeps its request and sign-in logs, IP
          addresses included, for one day and makes no backups on the plan Punaise uses; Vercel keeps the logs of the
          MCP server and the GitHub App, error messages included, for one day.
        </p>
      </section>
      <section>
        <h2>Who processes it</h2>
        <ul>
          <li>Supabase: database, sign-in and sign-in emails.</li>
          <li>Vercel: hosting of the site and of the MCP server.</li>
          <li>
            GitHub: if you sign in with it, to prove who you are, with no repository access. GitHub pictures load from
            GitHub itself wherever one shows: in the account menu, on a card assigned to someone, in the list of people
            to assign a card to, and in notifications. GitHub then sees the IP address and browser of whoever is
            looking, even if they never sign in with GitHub and the picture is someone else&apos;s. Separately, where an
            owner installs the Punaise GitHub App, Punaise reads pull request state and checks from the repositories
            they chose, read only, and to link it, which installations and repositories they can reach, with a token
            revoked at once.
          </li>
        </ul>
        <p>
          The database is in Paris (Supabase, on AWS eu-west-3) and the MCP server runs in Paris (Vercel, cdg1). Vercel
          and GitHub are based in the United States and Supabase in Singapore. Transfers to Vercel are protected by the
          standard contractual clauses in its data processing agreement. Whether Supabase&apos;s agreement covers this
          project&apos;s free plan is being confirmed with Supabase, and new accounts are closed meanwhile.
        </p>
      </section>
      <section>
        <h2>On your device</h2>
        <p>
          Your browser keeps your sign-in session (and, while you sign in, a one-time code that ties the answer to this
          browser), your theme and language choices, whether the sidebar is open, whether single-key shortcuts are on,
          the workspace you opened last, and whether you closed a workspace&apos;s offer to turn labels into milestones,
          in local storage. If a new version makes the page reload, the tab also remembers that until the page shows.
          They are needed for the app to work as you set it, so no consent is asked. While an owner links the GitHub
          App, one cookie holds that linking&apos;s id for ten minutes, to tie GitHub&apos;s answer to their browser.
          Punaise sets no other cookie and no tracker. When your browser contacts Supabase, to sign in for instance,
          Supabase&apos;s own domain may set a security cookie (<code>__cf_bm</code>) for 30 minutes.
        </p>
      </section>
      <section>
        <h2>Your rights</h2>
        <p>
          You may access, correct, export or delete your data, object to or restrict its use. Your{' '}
          <AppLink to="/account" className="underline">
            account page
          </AppLink>{' '}
          deletes your account, and exports a file with your account, its sign-in identities and sessions, what you
          wrote and did, the cards assigned to you, your claims and token counts, your notifications in the workspaces
          you belong to, the MCP clients you authorized with your grant history, and the GitHub links you made. The file
          leaves out the sign-in service&apos;s record of your sign-ins, its record of the consents you gave to MCP
          clients, a GitHub App linking still in progress, and the technical logs. To ask for those, or for anything
          else, write to the address above. You may also complain to the CNIL (
          <a href="https://www.cnil.fr" className="underline">
            cnil.fr
          </a>
          ).
        </p>
      </section>
    </LegalPage>
  );
}
