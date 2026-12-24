// The landing screenshots' capture (scripts/landing-shots/run.ts starts it): Chromium on the dev
// server, one worker, no retries. It writes to a staging folder that run.ts publishes once all pass.
import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'capture.shots.ts',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: 'list',
  outputDir: '../../.cache/playwright/shots',
  use: { baseURL: 'http://127.0.0.1:5199', locale: 'en-US', timezoneId: 'Europe/Paris' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: { command: 'bun run dev', url: 'http://127.0.0.1:5199', reuseExistingServer: true, timeout: 60_000 },
});
