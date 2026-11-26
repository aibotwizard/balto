import { expect, test } from '@playwright/test';
import { shot } from './support';

// Runs against the local server in the loop, and against the live address after a deploy.
test('smoke: the API is up and the app opens on the sign-in screen', async ({ page, request }, info) => {
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  const body = (await health.json()) as { status: string; version: string };
  expect(body.status).toBe('ok');
  if (process.env.BALTO_EXPECT_VERSION) expect(body.version).toBe(process.env.BALTO_EXPECT_VERSION);
  expect(health.headers()['cache-control']).toContain('no-store');

  await page.goto('/');
  await expect(page).toHaveURL(/\/signin$/);
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByLabel('Corporate email')).toBeVisible();
  await shot(page, info, 'a1-sign-in');
});

test('smoke: an unknown API route answers with a refusal, not with the app', async ({ request }) => {
  const response = await request.get('/api/nope');
  expect(response.status()).toBe(404);
  expect(((await response.json()) as { error: string }).error).toBe('not_found');
});

test('UC-23 A6: the sign-in page offers the extension, and Balto serves the archive itself', async ({ page, request }) => {
  await page.goto('/signin');
  const link = page.getByRole('link', { name: 'Download the Balto extension for Chrome' });
  await expect(link).toHaveAttribute('href', '/downloads/balto-extension.zip');
  await expect(page.getByText(/^Version \d+\.\d+\.\d+ · \d+ KB$/)).toBeVisible();
  await expect(page.getByText('Choose "Load unpacked" and pick the unzipped folder.')).toBeVisible();

  const facts = (await (await request.get('/downloads/extension.json')).json()) as { version: string; bytes: number };
  const archive = await request.get('/downloads/balto-extension.zip');
  expect(archive.status()).toBe(200);
  const body = await archive.body();
  // A zip archive, not the app's page: it starts with "PK" and has the size the page states.
  expect(body.subarray(0, 2).toString('latin1')).toBe('PK');
  expect(body.length).toBe(facts.bytes);
  expect(body.includes(Buffer.from('manifest.json'))).toBe(true);
  expect(body.includes(Buffer.from('content/panel.js'))).toBe(true);
});
