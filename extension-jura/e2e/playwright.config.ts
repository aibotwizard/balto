import { defineConfig } from '@playwright/test';

// The unpacked extension in Chromium, a stub Jira on 127.0.0.1:5300, and the real bridge. Built by
// "JURA_E2E_HOST=http://127.0.0.1:5300 node build.mjs" into dist-e2e/ (scripts/e2e.sh does it).
export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 90_000,
  reporter: [['list']],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
