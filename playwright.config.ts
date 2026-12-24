// End-to-end tests (`bun run test:e2e`): Chromium, Firefox and WebKit against the dev server and
// local Supabase, each page scanned by axe for WCAG 2.2 AA in both themes. Files end in .e2e.ts so bun's runner skips them.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.e2e.ts',
  globalTeardown: './tests/e2e/teardown.ts',
  fullyParallel: true,
  // A loaded runner can take seconds to load a card: the board flow gets a minute, each expectation 10 s.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Two, as on CI: more boards loading at once starve the local stack and time the sheet out.
  workers: 2,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: '.cache/playwright/report' }]] : 'list',
  outputDir: '.cache/playwright/results',
  use: {
    baseURL: 'http://127.0.0.1:5199',
    trace: 'retain-on-failure',
    locale: 'en-US',
    timezoneId: 'UTC',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    // The launch config's `web` server; one already running (preview_start "web") is reused.
    command: 'bun run dev',
    url: 'http://127.0.0.1:5199',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
