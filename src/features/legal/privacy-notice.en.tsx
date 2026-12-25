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
            Your account: email address, and from GitHub if you sign in with it, your username, name and avatar address.
            To sign you in and show who wrote what. Legal basis: the contract you accept by using Punaise.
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
            Your notifications: worked out from the activity log, plus which ones you have read. To show what others,
            and your own MCP clients, did to the cards you created or are assigned. Same basis.
          </li>
          <li>
            The MCP clients you authorize, what you allowed each to do, and when each was last used (to within five
            minutes). To enforce those limits and tell your clients apart. Only you see when they were used, and it goes
            when you revoke the client. Same basis.
          </li>
          <li>
            Your grant history: each time you gave, changed or removed a client&apos;s access to a workspace. Only you
            see it, and it goes with your account. To keep a record of what you allowed. Same basis.
          </li>
          <li>
            If a workspace owner links the GitHub App: the GitHub accounts and repositories GitHub showed them, which of
            those they linked to the workspace, and when; for each linked pull request, its state and how many checks
            passed, failed or are running, with no title and no names. To show live status on cards. A link goes when it
            is unlinked, or when the owner who made it leaves the workspace or deletes their account; the account and
            repository names stay until the App is uninstalled on GitHub. Same basis.
          </li>
          <li>
            Technical logs: sign-in events and IP addresses at the authentication service, and one line per request to
            the MCP server with your user id and the client&apos;s id, and one line per GitHub App request with the
            repository and pull request numbers. To keep the service secure and find faults. Legal basis: legitimate
            interest in a secure service.
          </li>
        </ul>
        <p>No advertising, no analytics, no tracking, and nothing is sold or shared for marketing.</p>
      </section>
      <section>
        <h2>How long</h2>
        <p>
          Your account and what you wrote are kept until you delete your account, or until an owner deletes the
          workspace it is in. Supabase keeps its request and sign-in logs for one day and makes no backups on the plan
          Punaise uses; Vercel keeps the MCP server&apos;s logs for one day.
        </p>
      </section>
      <section>
        <h2>Who processes it</h2>
        <ul>
          <li>Supabase: database, sign-in and sign-in emails.</li>
          <li>Vercel: hosting of the site and of the MCP server.</li>
          <li>
            GitHub: if you sign in with it, to prove who you are, with no repository access. Your GitHub picture loads
            from GitHub itself, so GitHub sees your IP address when the header shows it. Separately, where an owner
            installs the Punaise GitHub App, Punaise reads pull request state and checks from the repositories they
            chose, read only, and to link it, which installations and repositories they can reach, with a token revoked
            at once.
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
          Your browser keeps your sign-in session, your theme and language choices, whether the sidebar is open, whether
          single-key shortcuts are on and the workspace you opened last in local storage. They are needed for the app to
          work as you set it, so no consent is asked. While an owner links the GitHub App, one cookie holds that
          linking&apos;s id for ten minutes, to tie GitHub&apos;s answer to their browser. There are no other cookies or
          trackers.
        </p>
      </section>
      <section>
        <h2>Your rights</h2>
        <p>
          You may access, correct, export or delete your data, object to or restrict its use. Your{' '}
          <AppLink to="/account" className="underline">
            account page
          </AppLink>{' '}
          exports everything Punaise holds about you and deletes your account. For anything else, write to the address
          above. You may also complain to the CNIL (
          <a href="https://www.cnil.fr" className="underline">
            cnil.fr
          </a>
          ).
        </p>
      </section>
    </LegalPage>
  );
}
