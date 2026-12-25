// The whole-page failure: Try again refetches in place, says it is working, keeps the focus when
// the retry fails and says the failure again; a page that comes back takes the place of it.
import { describe, expect, test } from 'bun:test';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { backend, column, ME, seed, WORKSPACE_ID } from './fake-backend.ts';

const { PageFailed } = await import('@/components/page-state.tsx');
const { NotFoundError } = await import('@/db/refusal.ts');
const { useHeldFailure } = await import('@/query/held-failure.ts');
const { WithQuery } = await import('./query.tsx');
const { testQueryClient } = await import('./query-client.ts');
const { WorkspaceSettings } = await import('@/features/workspaces/workspace-settings.tsx');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { MeContext } = await import('@/app/me.ts');

function deferred() {
  let settle!: (failed: boolean) => void;
  const promise = new Promise<void>((resolve, reject) => {
    settle = (failed) => (failed ? reject(new Error('network')) : resolve());
  });
  return { promise, settle };
}

describe('a page that failed to load', () => {
  test('a retry that fails again keeps the focus and says the failure again', async () => {
    let attempt = deferred();
    render(<PageFailed error={new Error('network')} onRetry={() => attempt.promise} />);
    expect(screen.getByRole('heading', { level: 1, name: 'This page did not load' })).toBeTruthy();
    const firstAlert = screen.getByRole('alert');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    const working = screen.getByRole('button', { name: 'Trying again…' });
    expect(working).toHaveAttribute('aria-disabled', 'true');
    expect(working).toHaveFocus();
    // A second press while it works starts nothing.
    await user.click(working);

    await act(async () => {
      attempt.settle(true);
      await attempt.promise.catch(() => undefined);
    });
    const again = screen.getByRole('button', { name: 'Try again' });
    expect(again).toHaveFocus();
    expect(again).toBe(working);
    // A new alert node, so it is said again.
    expect(screen.getByRole('alert')).not.toBe(firstAlert);
    attempt = deferred();
  });

  test('a retry whose answer is final takes the button away and puts focus at the page start', async () => {
    const attempt = deferred();
    function Page() {
      const [error, setError] = useState<unknown>(new Error('network'));
      return (
        <main id="main" tabIndex={-1}>
          <PageFailed
            error={error}
            onRetry={() =>
              attempt.promise.catch((e: unknown) => {
                setError(new NotFoundError('gone'));
                throw e;
              })
            }
          />
        </main>
      );
    }
    render(<Page />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));
    await act(async () => {
      attempt.settle(true);
      await attempt.promise.catch(() => undefined);
    });
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.getElementById('main')).toHaveFocus();
  });

  test('settings that come back after a retry take the place of the failure', async () => {
    seed([column('Backlog', 1)], []);
    backend.failWorkspaces = true;
    render(
      <WithQuery client={testQueryClient()}>
        <MeContext value={ME.id}>
          <TooltipProvider>
            <WorkspaceSettings workspaceId={WORKSPACE_ID} />
          </TooltipProvider>
        </MeContext>
      </WithQuery>,
    );
    const retry = await screen.findByRole('button', { name: 'Try again' }, { timeout: 3000 });
    backend.failWorkspaces = false;
    await userEvent.setup().click(retry);
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Workspace name' })).toBeTruthy());
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('a failure held through its retry', () => {
  test('stays while the retry runs, goes once a load works, and never carries to another page', () => {
    const failed = new Error('network');
    const { result, rerender } = renderHook(
      (props: { failure: Error | null; fetching: boolean; key: string }) =>
        useHeldFailure(props.failure, props.fetching, props.key),
      { initialProps: { failure: failed as Error | null, fetching: false, key: 'a' } },
    );
    expect(result.current).toBe(failed);
    // The retry clears the query's error while it fetches: the failure stays on screen.
    rerender({ failure: null, fetching: true, key: 'a' });
    expect(result.current).toBe(failed);
    // Another workspace starts loading meanwhile: its page is not the failed one.
    rerender({ failure: null, fetching: true, key: 'b' });
    expect(result.current).toBeNull();
    rerender({ failure: failed, fetching: false, key: 'a' });
    rerender({ failure: null, fetching: true, key: 'a' });
    expect(result.current).toBe(failed);
    rerender({ failure: null, fetching: false, key: 'a' });
    expect(result.current).toBeNull();
  });
});
