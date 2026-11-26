import { expect, test } from '@playwright/test';
import { addProject, apiCreateTeam, apiToken, observation, ok, openAs, publishAgreement, send, setGitLab, setGitLabUsername, shot, teammate, uniqueProject, uniqueTeam, user } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests create teams, which a running installation may not allow (--allow-create=false).');

test('UC-08: the author sees whose move each MR is, nudges and reassigns a late review, and marks an MR urgent; UC-10: hands an MR back for round 2', async ({ page, request }, info) => {
  test.setTimeout(300_000);
  const path = uniqueProject();
  const fastPath = uniqueProject();

  // The second project promises a response within a minute, and the team set no buffer, so its reviewer is late during the test.
  const teo = await apiCreateTeam({ team: uniqueTeam() });
  await setGitLab(teo);
  await addProject(teo, path);
  const fast = await addProject(teo, fastPath);
  const token = await apiToken(teo);
  await setGitLabUsername(teo, 'teo');
  await publishAgreement(teo, { escalationBufferMinutes: 0, projectResponseTargets: [{ projectId: fast, responseTargetMinutes: 1 }] });
  await teammate(teo.joinLink, 'Ana', 'ana');
  await teammate(teo.joinLink, 'Ben', 'ben');

  let updated = Date.now() - 60_000;
  const see = async (overrides: Record<string, unknown>) => {
    updated += 1000;
    const at = new Date(updated).toISOString();
    const sent = await send(request, token, [observation({ projectPath: path, gitlabUpdatedAt: at, ...overrides })]);
    const id = sent.results[0]?.mergeRequestId as string;
    // The MR is read back until it shows this observation.
    const seenAt = async () => {
      const response = await teo.api.get(`/api/app/merge-requests/${id}`);
      return response.status() === 200 ? ((await response.json()) as { summary: { gitlabUpdatedAt: string } }).summary.gitlabUpdatedAt : null;
    };
    await expect.poll(seenAt, { timeout: 20_000 }).toBe(at);
    return id;
  };
  const named = (username: string) => user(username, `${username.charAt(0).toUpperCase()}${username.slice(1)} Member`);
  const reviewer = (username: string, state = 'unreviewed') => [{ user: named(username), state }];

  const late = await see({ projectPath: fastPath, iid: 133, title: 'PAY-133 Ledger export', jiraKeys: ['PAY-133'], sourceBranch: 'pay-133', reviewers: reviewer('ana') });
  await see({ iid: 136, title: 'PAY-136 Retry policy config', jiraKeys: ['PAY-136'], sourceBranch: 'pay-136', reviewers: reviewer('ben') });
  await see({ iid: 128, title: 'PAY-128 Split the ledger writer', jiraKeys: ['PAY-128'], sourceBranch: 'pay-128', reviewers: reviewer('ana') });
  const answered = await see({
    iid: 128, title: 'PAY-128 Split the ledger writer', jiraKeys: ['PAY-128'], sourceBranch: 'pay-128', reviewers: reviewer('ana', 'requested_changes'),
    activity: [{ kind: 'changes_requested', actor: named('ana'), at: new Date().toISOString() }],
  });
  await see({ iid: 140, title: 'PAY-140 Draft of the new importer', jiraKeys: ['PAY-140'], sourceBranch: 'pay-140', draft: true });

  // R2, UC-08 step 1: whose move each MR is, and the one next action.
  await openAs(page, teo, '/mine');
  const yourMove = page.getByRole('region', { name: 'Your move' });
  const waiting = page.getByRole('region', { name: 'Waiting on others' });
  await expect(yourMove.getByRole('link', { name: /!128 PAY-128/ })).toBeVisible();
  await expect(yourMove.getByText('Ana responded')).toBeVisible();
  await expect(waiting.getByRole('link', { name: /!136 PAY-136/ })).toBeVisible();
  // UC-08 A1: before the target there is no Nudge, and the row says how long the reviewer has left.
  await expect(waiting.getByText(/^Ben has (4 h|3 h 5\d min) left$/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Drafts' })).toBeVisible();
  await shot(page, info, 'r2-my-mrs');

  // UC-10: hand back to the same reviewer. A new round and a new clock start.
  await yourMove.getByRole('button', { name: 'Hand back to Ana' }).click();
  const handBack = page.getByRole('dialog', { name: 'Hand back !128' });
  await expect(handBack.getByText('Round 2 starts with a new response clock for Ana.')).toBeVisible();
  await shot(page, info, 'r4-hand-back');
  await handBack.getByRole('button', { name: 'Hand back to Ana' }).click();
  await expect(page.getByText('Handed back to Ana. Round 2 started.')).toBeVisible();
  await expect(waiting.getByRole('link', { name: /!128 PAY-128/ })).toBeVisible();
  expect((await ok<{ round: number }>(teo.api.get(`/api/app/merge-requests/${answered}`))).round).toBe(2);

  // UC-08 A2: urgent needs a reason, and the sheet says how often the team used it.
  await page.goto(`/mr/${answered}`);
  await page.getByRole('button', { name: 'Mark urgent' }).click();
  const urgent = page.getByRole('dialog', { name: 'Mark urgent: !128' });
  await expect(urgent.getByText('The team sees urgent marks. This would be the 1st this month.')).toBeVisible();
  await urgent.getByRole('radio', { name: 'Blocks several people' }).check();
  await shot(page, info, 'r4-mark-urgent');
  await urgent.getByRole('button', { name: 'Mark urgent' }).click();
  await expect(page.getByText('Urgent: blocks several people', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark urgent' })).toHaveCount(0);

  // UC-08 step 2: once Ana missed the one-minute target, the author can nudge, once.
  const allowed = async () => (await ok<{ summary: { allowedActions: string[] } }>(teo.api.get(`/api/app/merge-requests/${late}`))).summary.allowedActions.includes('nudge');
  await expect.poll(allowed, { timeout: 180_000, intervals: [5_000] }).toBe(true);
  await page.goto('/mine');
  await expect(waiting.getByRole('link').first()).toHaveAccessibleName(/!133 PAY-133/); // past target first
  // The team set no buffer, so the row already offers the reassignment. The card offers both.
  await expect(waiting.getByRole('button', { name: 'Reassign' })).toBeVisible();
  await shot(page, info, 'r2-my-mrs-past-target');
  await page.goto(`/mr/${late}`);
  await page.getByRole('button', { name: 'Nudge' }).click();
  const nudge = page.getByRole('dialog', { name: 'Nudge on !133' });
  await shot(page, info, 'r4-nudge');
  await nudge.getByRole('button', { name: 'Nudge' }).click();
  await expect(page.getByText('Nudged Ana. The nudge shows on the merge request.')).toBeVisible();
  await expect(page.getByText(/^You nudged at /)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Nudge' })).toHaveCount(0);
  await shot(page, info, 'r3-mr-card-nudged');

  // UC-08 steps 3 and 4: with no response after the buffer, Balto proposes the next developer and the author confirms.
  await page.getByRole('button', { name: 'Reassign' }).click();
  const reassign = page.getByRole('dialog', { name: 'Reassign !133' });
  await expect(reassign.getByText('Ana no longer holds it.')).toBeVisible();
  await expect(reassign.getByRole('group', { name: 'Reassign to' }).getByRole('radio', { checked: true })).toHaveAccessibleName(/^Ben Member/);
  await expect(reassign.getByRole('radio', { name: /^Teo Admin/ })).toBeDisabled();
  await shot(page, info, 'r4-reassign');
  await reassign.getByRole('button', { name: 'Reassign to Ben' }).click();
  await expect(page.getByText('Reassigned to Ben, who has a fresh response clock.')).toBeVisible();
  await expect(page.getByText('Teo reassigned it to Ben.')).toBeVisible();
  await shot(page, info, 'r3-mr-card-reassigned');
});
