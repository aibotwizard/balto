import { expect, test } from '@playwright/test';
import { addProject, apiCreateTeam, apiToken, observation, ok, openAs, publishAgreement, send, setGitLab, setGitLabUsername, shot, teammate, uniqueProject, uniqueTeam, user } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests create teams, which a running installation may not allow (--allow-create=false).');

test('UC-07: the reviewer commits to a time, snoozes, and hands off with "Can\'t review"; UC-07 E2: after two hand-offs the MR needs attention', async ({ page, browser, request }, info) => {
  test.setTimeout(120_000);
  const path = uniqueProject();

  const teo = await apiCreateTeam({ team: uniqueTeam() });
  await setGitLab(teo);
  await addProject(teo, path);
  const token = await apiToken(teo);
  await setGitLabUsername(teo, 'teo');
  await publishAgreement(teo);

  const ana = await teammate(teo.joinLink, 'Ana', 'ana', ['12:00']);
  const ben = await teammate(teo.joinLink, 'Ben', 'ben');
  const benId = ben.id;
  const mia = await teammate(teo.joinLink, 'Mia', 'mia');
  const miaId = mia.id;
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const anaPage = await context.newPage();

  let updated = Date.now() - 60_000;
  const see = async (overrides: Record<string, unknown>) => {
    updated += 1000;
    const at = new Date(updated).toISOString();
    const sent = await send(request, token, [observation({ projectPath: path, gitlabUpdatedAt: at, reviewers: [{ user: user('ana', 'ana'), state: 'unreviewed' }], ...overrides })]);
    const id = sent.results[0]?.mergeRequestId as string;
    // The MR is read back until it shows this observation.
    const seenAt = async () => {
      const response = await teo.api.get(`/api/app/merge-requests/${id}`);
      return response.status() === 200 ? ((await response.json()) as { summary: { gitlabUpdatedAt: string } }).summary.gitlabUpdatedAt : null;
    };
    await expect.poll(seenAt, { timeout: 20_000 }).toBe(at);
    return id;
  };
  const first = await see({ iid: 131, title: 'PAY-131 Retry failed webhooks', jiraKeys: ['PAY-131'], sourceBranch: 'pay-131' });
  const second = await see({ iid: 137, title: 'PAY-137 Bump the SDK', jiraKeys: ['PAY-137'], sourceBranch: 'pay-137', changedLines: 12 });

  // UC-07 A1: Ana commits to a time on the card. The times, each with the moment it means, come from the API.
  await openAs(anaPage, ana, `/mr/${first}`);
  await anaPage.getByRole('button', { name: 'Commit to a time' }).click();
  const commit = anaPage.getByRole('dialog', { name: 'Commit to a time for !131' });
  await expect(commit.getByRole('radio', { name: /^Within 1 hour: / })).toBeChecked();
  await expect(commit.getByRole('radio', { name: /^Tomorrow morning: / })).toBeVisible();
  await shot(anaPage, info, 'r4-commit-to-a-time');
  await commit.getByRole('button', { name: 'Commit', exact: true }).click();
  await expect(anaPage.getByText(/^You committed to respond by .+\. One commitment per round\.$/)).toBeVisible();
  await expect(anaPage.getByRole('button', { name: 'Commit to a time' })).toHaveCount(0);
  await shot(anaPage, info, 'r3-mr-card-committed');
  // The author sees the commitment.
  await openAs(page, teo, `/mr/${first}`);
  await expect(page.getByText(/^Ana committed to respond by .+\.$/)).toBeVisible();
  await shot(page, info, 'r3-mr-card-commitment-for-author');

  // UC-07 A2: Ana has a review window, so she can hide the second MR until then. Only her queue changes.
  await anaPage.goto(`/mr/${second}`);
  await anaPage.getByRole('button', { name: 'Snooze' }).click();
  await expect(anaPage.getByText(/^Hidden from your queue until .+\. The response clock keeps running\.$/).first()).toBeVisible();
  await anaPage.goto('/queue');
  const waiting = anaPage.getByRole('region', { name: 'Waiting on me' });
  await expect(waiting.getByRole('link', { name: /!131 PAY-131/ })).toBeVisible();
  await expect(waiting.getByText(/^You: by /)).toBeVisible();
  await expect(waiting.getByRole('link', { name: /!137 PAY-137/ })).toHaveCount(0);
  const snoozed = anaPage.getByRole('region', { name: 'Snoozed' });
  await snoozed.getByText(/Snoozed until/).click();
  await expect(snoozed.getByRole('link', { name: /!137 PAY-137/ })).toBeVisible();
  await shot(anaPage, info, 'r1-queue-committed-and-snoozed');
  expect((await ok<{ summary: { snoozedUntil: string | null } }>(teo.api.get(`/api/app/merge-requests/${second}`))).summary.snoozedUntil).toBeNull();

  // UC-07 main flow and A3: "Can't review" from the row. Balto proposes the next developer; Ana says "wrong person".
  await waiting.getByRole('button', { name: 'More for !131' }).click();
  await anaPage.getByRole('dialog', { name: '!131: what do you want to do?' }).getByRole('button', { name: "Can't review" }).click();
  const cant = anaPage.getByRole('dialog', { name: "Can't review !131" });
  const proposed = cant.getByRole('group', { name: 'Hand off to' }).getByRole('radio', { checked: true });
  await expect(proposed).toHaveAccessibleName(/^(Ben|Mia) Member/);
  await expect(cant.getByText(/available now · 0 reviews today, 0 this week/).first()).toBeVisible();
  await expect(cant.getByRole('radio', { name: /^Teo Admin/ })).toBeDisabled();
  await cant.getByRole('radio', { name: 'Wrong person' }).check();
  await expect(cant.getByText('You will not be picked for this MR again.')).toBeVisible();
  await shot(anaPage, info, 'r4-cant-review');
  const to = ((await proposed.getAttribute('value')) ?? '') === benId ? { id: benId, name: 'Ben', request: ben.api, next: miaId } : { id: miaId, name: 'Mia', request: mia.api, next: benId };
  await cant.getByRole('button', { name: `Hand off to ${to.name}` }).click();
  await expect(anaPage.getByText(`Handed off to ${to.name}. ${to.name} has a fresh response clock.`)).toBeVisible();
  await expect(waiting.getByRole('link', { name: /!131 PAY-131/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(`Ana handed it off to ${to.name}.`)).toBeVisible();

  // UC-07 E2: the second hand-off is the last. The MR is listed for the admins, and a third is not offered.
  await ok(to.request.post(`/api/app/merge-requests/${first}/hand-off`, { data: { to: to.next, reason: 'no_capacity' } }));
  await page.goto('/team/attention');
  await expect(page.getByText(/handed off twice, Balto stopped reassigning/)).toBeVisible();
  await shot(page, info, 's8-attention-handed-off-twice');
  await page.getByRole('link', { name: /!131 PAY-131/ }).click();
  await expect(page.getByText('Twice: Balto stopped reassigning')).toBeVisible();
  await shot(page, info, 'r3-mr-card-handed-off-twice');
  const third = await (to.next === benId ? ben : mia).api.post(`/api/app/merge-requests/${first}/hand-off`, { data: { to: to.id, reason: null } });
  expect(third.status()).toBe(409);
  await context.close();
});
