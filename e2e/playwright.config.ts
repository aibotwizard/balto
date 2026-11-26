import { defineConfig, devices } from '@playwright/test';

// BALTO_E2E_URL: test a deployed address (the smoke test after a deploy).
// BALTO_E2E_SERVER=external: something else started the server (the Firebase emulators).
// BALTO_E2E_PORT: the port of the dev server this run starts, when 5005 is taken by a running "npm run dev".
const port = process.env.BALTO_E2E_PORT ?? '5005';
const baseURL = process.env.BALTO_E2E_URL ?? `http://127.0.0.1:${port}`;
const startServer = !process.env.BALTO_E2E_URL && process.env.BALTO_E2E_SERVER !== 'external';

export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 45_000,
  reporter: [['list'], ['html', { outputFolder: 'report', open: 'never' }]],
  use: { baseURL, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } } },
    { name: 'phone', use: { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
  ],
  ...(startServer
    ? { webServer: { command: 'node ../backend/lib/dev_server.js', env: { PORT: port }, url: `${baseURL}/api/health`, reuseExistingServer: false, timeout: 30_000 } }
    : {}),
});
