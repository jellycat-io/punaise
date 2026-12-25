// The app's routing as a person meets it: a docs page shows signed out, an app page signed out
// shows the sign-in in its place, and a signed-in sign-in page goes on to `/`, which opens the
// last workspace, without either staying in the history.
import { afterEach, describe, expect, test } from 'bun:test';
import { render, screen, waitFor, within } from '@testing-library/react';
import { auth, backend, card, column, ME, seed, WORKSPACE_ID } from './fake-backend.ts';

const { App } = await import('@/app/app.tsx');
const { go } = await import('@/app/navigation.ts');
const { rememberWorkspace } = await import('@/app/last-workspace.ts');

const signedIn = auth.session;
afterEach(() => {
  auth.session = signedIn;
});

describe('routing', () => {
  test('signed out, a docs page shows with Sign in, and its switch opens the other page in place', async () => {
    auth.session = null;
    go('/docs/setup');
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Connect your agent' })).toBeInTheDocument();
    expect(document.title).toBe('Connect your agent · Punaise');
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    const docs = within(screen.getByRole('navigation', { name: 'Docs pages' }));
    expect(docs.getByRole('link', { name: 'Setup' })).toHaveAttribute('aria-current', 'page');
    // The footer's Docs link leads to the setup page, so it is the current page there only.
    expect(screen.getByRole('link', { name: 'Docs' })).toHaveAttribute('aria-current', 'page');
    docs.getByRole('link', { name: 'Permissions' }).click();
    expect(await screen.findByRole('heading', { level: 1, name: 'Permissions' })).toBeInTheDocument();
    expect(location.pathname).toBe('/docs/permissions');
    expect(docs.getByRole('link', { name: 'Permissions' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Docs' })).not.toHaveAttribute('aria-current');
  });

  test('signed out, a board link shows the sign-in page in its place', async () => {
    auth.session = null;
    go(`/w/${WORKSPACE_ID}`);
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Sign in to Punaise' })).toBeInTheDocument();
    expect(location.pathname).toBe(`/w/${WORKSPACE_ID}`);
  });

  test('signed in, /sign-in goes on to `/`, which opens the last workspace, each in place of the last', async () => {
    const backlog = column('Backlog', 1);
    seed([backlog], [card('Fix login', backlog.id, 1)]);
    rememberWorkspace(ME.id, WORKSPACE_ID);
    go('/sign-in');
    const entries = history.length;
    render(<App />);
    await waitFor(() => expect(location.pathname).toBe(`/w/${WORKSPACE_ID}`));
    expect(history.length).toBe(entries);
    expect(await screen.findByRole('heading', { name: 'Marrow', level: 1 })).toBeInTheDocument();
    expect(backend.writes).toEqual([]);
  });
});
