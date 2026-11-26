import { expect, test } from '@playwright/test';
import { GITLAB, createTeam, createToken, goTo, observation, send, shot, unique, uniqueDomain, uniqueProject, user } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests need the sign-in outbox, which a deployed Balto does not have.');

test('UC-03: an admin previews the working agreement against history, publishes it, changes it and reads the history (E1, E2)', async ({ page, request }, info) => {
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
  const secret = await createToken(page);
  await page.getByRole('button', { name: 'Done' }).click();

  // 28 reviews in the last four weeks, answered after one to five hours.
  const history = Array.from({ length: 28 }, (_, i) => {
    const day = new Date(Date.now() - (i + 1) * 24 * 60 * 60 * 1000);
    day.setUTCHours(9, 0, 0, 0);
    const approved = new Date(day.getTime() + (1 + (i % 5)) * 60 * 60 * 1000);
    const merged = new Date(approved.getTime() + 10 * 60_000);
    return observation({
      iid: 300 + i, projectPath: path, title: `PAY-${300 + i} Change ${i + 1}`, state: 'merged', trigger: 'history_import', gitlabUpdatedAt: merged.toISOString(),
      reviewers: [{ user: user('ben', 'Ben Outside'), state: 'approved' }], approvedBy: [user('ben', 'Ben Outside')], approvalsStillRequired: 0,
      activity: [
        { kind: 'review_requested', actor: user('teo'), at: day.toISOString() },
        { kind: 'commented', actor: user('ben'), at: new Date(approved.getTime() - 60_000).toISOString() },
        { kind: 'approved', actor: user('ben'), at: approved.toISOString() },
        { kind: 'merged', actor: user('teo'), at: merged.toISOString() },
      ],
    });
  });
  await send(request, secret, history);
  // On Firebase each observation is processed a moment after it is stored: the preview is read once all 28 are in.
  await expect
    .poll(async () => ((await (await page.request.get('/api/app/agreement')).json()) as { preview: { reviews: number } }).preview.reviews, { timeout: 30_000 })
    .toBe(28);

  // UC-03 step 1 and 2: the defaults as a first draft, with the preview.
  await goTo(page, 'Team');
  await page.getByRole('link', { name: 'Agreement' }).click();
  await expect(page.getByRole('heading', { name: 'Working agreement', level: 1 })).toBeVisible();
  await expect(page.getByText('No working agreement yet')).toBeVisible();
  await expect(page.getByLabel('Response target', { exact: true })).toHaveValue('4');
  const preview = page.getByRole('region', { name: 'Preview' });
  await expect(preview).toContainText(/of \d+ reviews would have met this target/);
  await shot(page, info, 's6-agreement-first-draft');

  // UC-03 step 3: publish the first version.
  await preview.getByRole('button', { name: 'Publish the first version…' }).click();
  const first = page.getByRole('dialog', { name: 'Publish the working agreement' });
  await expect(first).toContainText('applies to reviews requested from now');
  await first.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Version 1 is published.')).toBeVisible();
  await expect(page.getByText(/Version 1 · published/)).toBeVisible();

  // UC-03 E1: a value outside its range is refused with the range, and publishing waits.
  const target = page.getByLabel('Response target', { exact: true });
  await target.fill('0');
  await expect(page.getByText('The response target must be more than 0 and at most 40 working hours.')).toBeVisible();
  const publish = preview.getByRole('button', { name: 'Publish…' });
  await expect(publish).toHaveAttribute('aria-disabled', 'true');

  // UC-03 step 2: the draft against the version in force.
  await target.fill('1');
  await expect(preview.getByRole('list', { name: 'Changes in this draft' })).toContainText('Response target 4 h → 1 h');
  await expect(preview).toContainText('Now:');
  await shot(page, info, 's6-agreement-draft');

  // UC-03 E2: rules that leave nobody eligible cannot be published, and the preview names the rule.
  const openReviews = page.getByLabel('Open reviews per person, at most');
  await openReviews.fill('0');
  await expect(preview).toContainText('With at most 0 open reviews per person, nobody can be assigned.');
  await expect(publish).toHaveAttribute('aria-disabled', 'true');
  await openReviews.fill('5');
  await expect(preview).not.toContainText('nobody can be assigned');

  // UC-03 step 3 and 4: the next version, and the history.
  await publish.click();
  const second = page.getByRole('dialog', { name: 'Publish version 2' });
  await expect(second.getByRole('list', { name: 'What changes' })).toContainText('Response target 4 h → 1 h');
  await second.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText('Version 2 is published.')).toBeVisible();
  await page.getByRole('button', { name: 'History' }).click();
  const past = page.getByRole('dialog', { name: 'History of the agreement' });
  await expect(past.getByRole('heading', { name: 'Version 2' })).toBeVisible();
  await expect(past).toContainText('Response target 4 h → 1 h');
  await expect(past).toContainText('The first version.');
  await shot(page, info, 's6-agreement-history');
  await past.getByRole('button', { name: 'Close' }).click();

  // The agreement survives a reload: it is on the server, not in the page.
  await page.reload();
  await expect(page.getByLabel('Response target', { exact: true })).toHaveValue('1');
  await expect(page.getByText(/Version 2 · published/)).toBeVisible();
});
