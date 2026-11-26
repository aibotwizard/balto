import { expect, test } from '@playwright/test';
import { GITLAB, createTeam, shot, unique, uniqueDomain, uniqueProject, goToAllMergeRequests } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests need the sign-in outbox, which a deployed Balto does not have.');

test('UC-26: without any extension or token, a member adds an MR by its link and records its steps', async ({ page }, info) => {
  const path = uniqueProject();
  await createTeam(page, null, { email: unique('teo', uniqueDomain()) });
  await page.getByRole('button', { name: 'Continue to team setup' }).click();
  await page.getByLabel('GitLab address').fill(GITLAB);
  await page.getByRole('button', { name: 'Save addresses' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await page.goto('/projects');
  await page.getByLabel('Project address in GitLab').fill(`${GITLAB}/${path}`);
  await page.getByRole('button', { name: 'Add project' }).click();
  await expect(page.getByText(path)).toBeVisible();

  // No token was created: Home still offers to add a merge request.
  await goToAllMergeRequests(page);
  await expect(page.getByText('Add a merge request by its link and record its steps by hand.')).toBeVisible();
  await page.getByRole('button', { name: 'Add a merge request' }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Add a merge request' });

  // UC-26 E2: a project the team does not track.
  await sheet.getByLabel('Merge request address in GitLab').fill(`${GITLAB}/other/web/-/merge_requests/3`);
  await sheet.getByRole('button', { name: 'Add' }).click();
  await expect(sheet.getByRole('link', { name: 'Add the project' })).toBeVisible();

  await sheet.getByLabel('Merge request address in GitLab').fill(`${GITLAB}/${path}/-/merge_requests/12`);
  await sheet.getByLabel('Title').fill('Retry failed payouts');
  await sheet.getByLabel('Jira key').fill('pay-123');
  await shot(page, info, 'r2-add-mr-sheet');
  await sheet.getByRole('button', { name: 'Add' }).click();

  // The card opens, entered by hand, with the steps the API allows.
  await expect(page.getByRole('heading', { name: '!12 Retry failed payouts' })).toBeVisible();
  await expect(page.getByText('PAY-123')).toBeVisible();
  await expect(page.getByText(/Entered by hand by Teo Admin/)).toBeVisible();
  await expect(page.getByText(/Recorded just now by Teo Admin/)).toBeVisible();
  await shot(page, info, 'r3-mr-card-by-hand');

  await page.getByRole('button', { name: 'Back to draft' }).click();
  await expect(page.getByRole('button', { name: 'Ready', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Ready', exact: true }).click();
  await page.getByRole('button', { name: 'Merged' }).click();
  await expect(page.getByRole('button', { name: 'Merged' })).toHaveCount(0);
  await expect(page.getByText('Merged', { exact: true }).first()).toBeVisible();
});
