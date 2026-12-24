// After the run: the accounts made under @e2e.test go with everything they own, and so does the
// mail sent to them. Bun runs the cleanup, which reaches the database the way the integration fixture does.
import { execFileSync } from 'node:child_process';
import { E2E_DOMAIN, MAILPIT_URL } from './fixtures.ts';

export default async function teardown(): Promise<void> {
  execFileSync('bun', ['tests/e2e/cleanup.ts'], { stdio: 'inherit' });
  const query = new URLSearchParams({ query: `to:@${E2E_DOMAIN}` });
  await fetch(`${MAILPIT_URL}/api/v1/search?${query}`, { method: 'DELETE' }).catch(() => undefined);
}
