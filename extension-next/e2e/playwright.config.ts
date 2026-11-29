import { defineConfig } from '@playwright/test';

// The unpacked extension in Chromium against the stub GitLab (plan, section 1). Built by
// "BALTO_E2E_HOST=http://127.0.0.1:5200 node build.mjs" into dist-e2e/.
export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  use: { trace: 'retain-on-failure', screenshot: 'only-on-failure' },
});
