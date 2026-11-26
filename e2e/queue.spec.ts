import { expect, test, type APIRequestContext } from '@playwright/test';
import { GITLAB, proofFor, observation, send, shot, unique, uniqueDomain, uniqueProject, user } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests need the sign-in outbox, which a deployed Balto does not have.');

const headers = { 'X-Balto-Client': 'web' };
const ok = async (response: Promise<import('@playwright/test').APIResponse>) => {
  const r = await response;
  expect(r.status(), await r.text()).toBe(200);
  return r.json();
};
const AGREEMENT = {
  responseTargetMinutes: 240, escalationBufferMinutes: 120, dailyReminderCap: 3, sparringTicketLimit: 2, sparringHintLines: 400,
  openReviewLimit: 5, authorOpenMrLimit: null, digestTime: '09:00', preWeekendCheckTime: '14:00',
};
// The run uses the real clock, so the reviewers work every day and all day: the test passes on a Sunday night too.
const ALWAYS = { from: '00:00', to: '23:59' };
const EVERY_DAY = { mon: ALWAYS, tue: ALWAYS, wed: ALWAYS, thu: ALWAYS, fri: ALWAYS, sat: ALWAYS, sun: ALWAYS };

async function signUp(request: APIRequestContext, email: string, purpose: 'create_team' | 'join', invite?: string) {
  await ok(request.post('/api/app/auth/identity', { headers, data: purpose === 'join' ? { proof: proofFor(email), purpose, invite } : { proof: proofFor(email), purpose, firstName: 'Teo', lastName: 'Admin' } }));
}

async function join(request: APIRequestContext, invite: string, domain: string, first: string, username: string): Promise<string> {
  await signUp(request, unique(username, domain), 'join', invite);
  const id = (await ok(request.post('/api/app/join', { headers, data: { firstName: first, lastName: 'Member' } }))).member.id as string;
  await ok(request.patch(`/api/app/members/${id}`, { headers, data: { gitlabUsername: username } }));
  await ok(request.put('/api/app/calendar/me/schedule', { headers, data: { pattern: EVERY_DAY, reviewWindows: [] } }));
  return id;
}

test('UC-06: the reviewer works the queue, says "I reviewed it", takes an MR that needs a reviewer and one whose reviewer missed the target; UC-06 E2: an open card says it was updated', async ({ page, browser, playwright, baseURL }, info) => {
  test.setTimeout(300_000);
  const domain = uniqueDomain();
  const path = uniqueProject();
  const urgentPath = uniqueProject();
  const teo = page.request;

  // Teo writes the MRs. The second project promises a response within a minute, so its reviewer misses the target during the test.
  await signUp(teo, unique('teo', domain), 'create_team');
  const created = await ok(teo.post('/api/app/teams', { headers, data: { name: 'Payments', allowedEmailDomains: [domain] } }));
  const invite = (created.inviteLink.url as string).split('/join/')[1] as string;
  await ok(teo.put('/api/app/team/addresses', { headers, data: { gitlabUrl: GITLAB } }));
  await ok(teo.post('/api/app/projects', { headers, data: { gitlabPath: path } }));
  const urgent = await ok(teo.post('/api/app/projects', { headers, data: { gitlabPath: urgentPath } }));
  const token = await ok(teo.post('/api/app/tokens', { headers, data: { name: 'Chrome', rights: ['sync', 'read'] } }));
  const teoId = (await ok(teo.get('/api/app/session'))).member.id as string;
  await ok(teo.patch(`/api/app/members/${teoId}`, { headers, data: { gitlabUsername: 'teo' } }));
  await ok(teo.put('/api/app/agreement/draft', { headers, data: { ...AGREEMENT, projectResponseTargets: [{ projectId: urgent.id, responseTargetMinutes: 1 }] } }));
  await ok(teo.post('/api/app/agreement/publish', { headers }));

  const context = await browser.newContext({ viewport: page.viewportSize() });
  const anaPage = await context.newPage();
  const ana = anaPage.request;
  await join(ana, invite, domain, 'Ana', 'ana');
  const ben = await playwright.request.newContext({ ...(baseURL ? { baseURL } : {}) });
  await join(ben, invite, domain, 'Ben', 'ben');

  let updated = Date.now() - 60_000;
  const see = async (overrides: Record<string, unknown>) => {
    updated += 1000;
    const at = new Date(updated).toISOString();
    const sent = await send(teo, token.secret, [observation({ gitlabUpdatedAt: at, ...overrides })]);
    const id = sent.results[0]?.mergeRequestId as string;
    // Where a trigger processes observations, the MR is rebuilt a moment after the answer.
    const seenAt = async () => {
      const response = await teo.get(`/api/app/merge-requests/${id}`);
      return response.status() === 200 ? ((await response.json()) as { summary: { gitlabUpdatedAt: string } }).summary.gitlabUpdatedAt : null;
    };
    await expect.poll(seenAt, { timeout: 20_000 }).toBe(at);
    return id;
  };
  const reviewer = (username: string, state = 'unreviewed') => [{ user: user(username, username), state }];

  // Ben is asked first, in the project with the one-minute target. Ana is asked in the other project.
  const slow = await see({ projectPath: urgentPath, iid: 301, title: 'PAY-301 Fix the payout cut-off', jiraKeys: ['PAY-301'], sourceBranch: 'pay-301', reviewers: reviewer('ben') });
  await see({ projectPath: path, iid: 201, title: 'PAY-201 Retry failed webhooks', jiraKeys: ['PAY-201'], sourceBranch: 'pay-201', changedLines: 96, reviewers: reviewer('ana') });

  // R1, UC-06 step 1: the queue is where a member lands. The row carries the time left and the way to GitLab.
  await anaPage.goto('/');
  await expect(anaPage).toHaveURL(/\/queue$/);
  await expect(anaPage.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  const waiting = anaPage.getByRole('region', { name: 'Waiting on me' });
  await expect(waiting.getByRole('link', { name: /!201 PAY-201 Retry failed webhooks/ })).toBeVisible();
  await expect(waiting.getByText(/(4 h|3 h 5\d min) left/)).toBeVisible();
  await expect(waiting.getByRole('link', { name: 'Review in GitLab' })).toHaveAttribute('href', `${GITLAB}/${path}/-/merge_requests/201`);
  await shot(anaPage, info, 'r1-queue');

  // UC-06 E3: the review was submitted where no extension saw it. "I reviewed it" asks for a fresh look.
  await waiting.getByRole('button', { name: 'More for !201' }).click();
  await anaPage.getByRole('dialog', { name: '!201: what do you want to do?' }).getByRole('button', { name: 'I reviewed it' }).click();
  await expect(waiting.getByText('Checking…')).toBeVisible();
  await shot(anaPage, info, 'r1-queue-checking');
  // A browser with the extension looks, and sees the submitted review: the MR passes to the author (UC-06 A2).
  await see({ projectPath: path, iid: 201, title: 'PAY-201 Retry failed webhooks', jiraKeys: ['PAY-201'], sourceBranch: 'pay-201', changedLines: 96, reviewers: reviewer('ana', 'reviewed'), activity: [{ kind: 'review_submitted', actor: user('ana', 'ana'), at: new Date().toISOString() }], trigger: 'fresh_look' });
  await anaPage.reload();

  // UC-06 A4: the queue is empty, so the team's lists are open. Ana takes the MR that has no reviewer yet.
  const needs = await see({ projectPath: path, iid: 203, title: 'PAY-203 Bump the SDK', jiraKeys: ['PAY-203'], sourceBranch: 'pay-203', changedLines: 12 });
  await anaPage.reload();
  await expect(anaPage.getByText('Nothing is waiting on you')).toBeVisible();
  const needsReviewer = anaPage.getByRole('region', { name: 'Needs reviewer in the team' });
  await expect(needsReviewer.getByRole('link', { name: /!203 PAY-203 Bump the SDK/ })).toBeVisible();
  await shot(anaPage, info, 'r1-queue-empty');
  await needsReviewer.getByRole('button', { name: 'Take it' }).click();
  const sheet = anaPage.getByRole('dialog', { name: 'Take !203?' });
  await expect(sheet.getByText('You become the reviewer of "PAY-203 Bump the SDK", and your response clock starts now.')).toBeVisible();
  await shot(anaPage, info, 'r4-take-it');
  await sheet.getByRole('button', { name: 'Take it' }).click();
  await expect(anaPage.getByText('You took !203. It is in your queue.')).toBeVisible();
  await expect(waiting.getByRole('link', { name: /!203 PAY-203 Bump the SDK/ })).toBeVisible();
  expect(((await ok(teo.get(`/api/app/merge-requests/${needs}`))).summary as { reviewerReason: string }).reviewerReason).toBe('Ana took it.');

  // UC-06 A5: "Take it" is offered only after the reviewer missed the target. The author is never offered it.
  await page.goto(`/mr/${slow}`);
  await expect(page.getByRole('heading', { name: /!301 PAY-301 Fix the payout cut-off/, level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take it' })).toHaveCount(0);
  const pastTarget = async () => ((await ok(ana.get('/api/app/queue'))).pastTarget as { id: string }[]).map((r) => r.id);
  await expect.poll(pastTarget, { timeout: 180_000, intervals: [5_000] }).toEqual([slow]);
  await anaPage.reload();
  const past = anaPage.getByRole('region', { name: 'Past target in the team' });
  await past.getByText('Past target in the team').click();
  await expect(past.getByText('Past the response target')).toBeVisible();
  await shot(anaPage, info, 'r1-queue-past-target');
  await past.getByRole('link', { name: /!301 PAY-301 Fix the payout cut-off/ }).click();
  await expect(anaPage.getByText(/past target/)).toBeVisible();
  await shot(anaPage, info, 'r3-mr-card-take-it');
  await anaPage.getByRole('button', { name: 'Take it' }).click();
  await anaPage.getByRole('dialog', { name: 'Take !301?' }).getByRole('button', { name: 'Take it' }).click();
  await expect(anaPage.getByText('You took it.')).toBeVisible();
  await expect(anaPage.getByRole('link', { name: 'Review in GitLab' })).toBeVisible();
  await shot(anaPage, info, 'r3-mr-card-reviewer');

  // UC-06 E2: the author's card was open all along. A change in GitLab is announced, and shown when asked for.
  await see({ projectPath: urgentPath, iid: 301, title: 'PAY-301 Fix the payout cut-off', jiraKeys: ['PAY-301'], sourceBranch: 'pay-301', changedLines: 345, reviewers: reviewer('ben') });
  await expect(page.getByText('Updated since you opened it')).toBeVisible({ timeout: 45_000 });
  await expect(page.getByText('345 lines')).toHaveCount(0);
  await shot(page, info, 'r3-mr-card-updated');
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page.getByText('Ana took it.')).toBeVisible();
  await expect(page.getByText('Updated since you opened it')).toBeHidden();
  await context.close();
  await ben.dispose();
});
