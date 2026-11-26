import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE_URL, E2E_PORT } from './address';

// BALTO_E2E_URL: test a running installation (the smoke test after a deploy). No server is started.
// BALTO_E2E_PORT: the port of the server this run starts, when 5005 is taken by a running "npm run dev".
// The run starts the built binary (scripts/test-e2e.sh builds it) with a fresh, empty data folder.
const startServer = !process.env.BALTO_E2E_URL;

// scripts/test-e2e.sh makes the data folder and removes it after the run. Started some other way
// ("npx playwright test"), the run makes its own in the temporary folder and leaves it there.
if (startServer && !process.env.BALTO_E2E_DATA) process.env.BALTO_E2E_DATA = mkdtempSync(join(tmpdir(), 'balto-e2e-'));
const data = process.env.BALTO_E2E_DATA ?? '';

export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [['list'], ['html', { outputFolder: 'report', open: 'never' }]],
  use: { baseURL: BASE_URL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  ...(startServer
    ? {
        webServer: {
          command: `bin/balto serve --dev --addr 127.0.0.1:${E2E_PORT} --base-url ${BASE_URL} --data "${data}" --worker-seconds 5`,
          cwd: '..',
          url: `${BASE_URL}/api/health`,
          reuseExistingServer: false,
          timeout: 30_000,
          // The server's request log, only when asked for: BALTO_E2E_SERVER_LOG=1.
          stdout: 'ignore',
          stderr: process.env.BALTO_E2E_SERVER_LOG === '1' ? 'pipe' : 'ignore',
        },
      }
    : {}),
});
