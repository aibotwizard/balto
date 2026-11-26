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
  openReviewLimit: 5, authorOpenMrLimit: null, digestTime: '09:00', preWeekendCheckTime: '14:00', projectResponseTargets: [],
};
// The run uses the real clock, so the partner works every day and all day: the test passes on a Sunday night too.
const ALWAYS = { from: '00:00', to: '23:59' };
const EVERY_DAY = { mon: ALWAYS, tue: ALWAYS, wed: ALWAYS, thu: ALWAYS, fri: ALWAYS, sat: ALWAYS, sun: ALWAYS };

async function signUp(request: APIRequestContext, email: string, purpose: 'create_team' | 'join', invite?: string) {
  await ok(request.post('/api/app/auth/identity', { headers, data: purpose === 'join' ? { proof: proofFor(email), purpose, invite } : { proof: proofFor(email), purpose, firstName: 'Teo', lastName: 'Admin' } }));
}

test('UC-22: the lead makes a Sparring plan, the partner accepts in a second session, and the next MR of the ticket goes to the partner; UC-22 A11: a general sparring partner is named and accepts', async ({ page, browser }, info) => {
  test.setTimeout(120_000);
  const domain = uniqueDomain();
  const path = uniqueProject();
  const teo = page.request;

  // Teo leads the ticket; Ana is the only other developer in the project.
  await signUp(teo, unique('teo', domain), 'create_team');
  const created = await ok(teo.post('/api/app/teams', { headers, data: { name: 'Payments', allowedEmailDomains: [domain] } }));
  const invite = (created.inviteLink.url as string).split('/join/')[1] as string;
  await ok(teo.put('/api/app/team/addresses', { headers, data: { gitlabUrl: GITLAB } }));
  await ok(teo.post('/api/app/projects', { headers, data: { gitlabPath: path } }));
  const token = await ok(teo.post('/api/app/tokens', { headers, data: { name: 'Chrome', rights: ['sync', 'read'] } }));
  const teoId = (await ok(teo.get('/api/app/session'))).member.id as string;
  await ok(teo.patch(`/api/app/members/${teoId}`, { headers, data: { gitlabUsername: 'teo' } }));
  await ok(teo.put('/api/app/agreement/draft', { headers, data: AGREEMENT }));
  await ok(teo.post('/api/app/agreement/publish', { headers }));

  const context = await browser.newContext({ viewport: page.viewportSize() });
  const anaPage = await context.newPage();
  const ana = anaPage.request;
  await signUp(ana, unique('ana', domain), 'join', invite);
  const anaId = (await ok(ana.post('/api/app/join', { headers, data: { firstName: 'Ana', lastName: 'Member' } }))).member.id as string;
  await ok(ana.patch(`/api/app/members/${anaId}`, { headers, data: { gitlabUsername: 'ana' } }));
  await ok(ana.put('/api/app/calendar/me/schedule', { headers, data: { pattern: EVERY_DAY, reviewWindows: [] } }));

  // R6: no plan yet. Without one each MR goes to the next developer.
  await page.goto('/plans');
  await expect(page.getByRole('heading', { name: 'Review plans', level: 1 })).toBeVisible();
  await expect(page.getByText('No review plans')).toBeVisible();
  await shot(page, info, 'r6-plans-empty');

  // R7, UC-22 steps 1 to 5: the ticket, the mode, Balto's proposal ticked, and who is asked.
  await page.getByRole('link', { name: 'New review plan' }).first().click();
  await expect(page.getByRole('heading', { name: 'New review plan', level: 1 })).toBeVisible();
  await page.getByLabel('Jira key', { exact: true }).fill('PAY-150');
  await expect(page.getByRole('heading', { name: 'Who reviews PAY-150?', level: 1 })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Anyone/ })).toBeChecked();
  await expect(page.getByText('Each MR goes to the next developer.')).toBeVisible();
  await page.getByRole('radio', { name: /^Sparring/ }).check();
  await expect(page.getByRole('checkbox', { name: 'Ana Member · partner on 0 tickets' })).toBeChecked();
  await expect(page.getByText('Ana is asked once and accepts or declines under Review plans.')).toBeVisible();
  // A pool needs two people, and this project has one other developer.
  await page.getByRole('radio', { name: /^Pool/ }).check();
  await expect(page.getByText('A pool needs at least two people.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save the pool' })).toBeDisabled();
  await page.getByRole('radio', { name: /^Sparring/ }).check();
  await shot(page, info, 'r7-plan-editor');
  await page.getByRole('button', { name: 'Ask Ana' }).click();

  // R8: the plan waits for Ana, and says how MRs are assigned meanwhile (UC-22 A2).
  await expect(page).toHaveURL(/\/plans\/[^/]+$/);
  await expect(page.getByRole('heading', { name: 'PAY-150', level: 1 })).toBeVisible();
  await expect(page.getByText('Ana was asked.')).toBeVisible();
  await expect(page.getByText('Until Ana accepts, MRs are assigned as in Anyone.')).toBeVisible();
  await shot(page, info, 'r8-plan-asked');
  const planUrl = page.url();

  // UC-22 E2: the ticket has a plan, so a second one opens the first and changes nothing.
  await page.goto('/plans/new');
  await page.getByLabel('Jira key', { exact: true }).fill('PAY-150');
  await page.getByRole('button', { name: 'Use Anyone' }).click();
  await expect(page.getByText('PAY-150 already has a review plan. Nothing was changed.')).toBeVisible();
  expect(page.url()).toBe(planUrl);

  // UC-22 step 4: Ana is asked in her own session, and accepts.
  await anaPage.goto('/plans');
  const asked = anaPage.getByRole('region', { name: 'Asked of you' });
  await expect(asked.getByText('Teo asks you to spar on PAY-150')).toBeVisible();
  await shot(anaPage, info, 'r6-plans-asked-of-you');
  await asked.getByRole('button', { name: 'Accept' }).click();
  await expect(asked).toBeHidden();
  await anaPage.getByRole('navigation', { name: 'Review plans' }).getByRole('link', { name: /I spar on/ }).click();
  await expect(anaPage.getByRole('link', { name: /PAY-150/ })).toBeVisible();

  // The next MR of the ticket became ready ten minutes ago, so its grace period is over.
  const ready = new Date(Date.now() - 10 * 60_000).toISOString();
  const sent = await send(teo, token.secret, [observation({ projectPath: path, iid: 150, title: 'PAY-150 Payout reconciliation', jiraKeys: ['PAY-150'], sourceBranch: 'pay-150', activity: [{ kind: 'marked_ready', actor: user('teo', 'Teo Admin'), at: ready }] })]);
  const id = sent.results[0]?.mergeRequestId as string;
  // Each look runs the worker once, as the emulator starts no scheduler (see assignment.spec.ts).
  const state = async (): Promise<string | null> => {
    await teo.post('/api/dev/worker');
    const response = await teo.get(`/api/app/merge-requests/${id}`);
    if (response.status() === 404) return null;
    return ((await ok(Promise.resolve(response))).summary as { state: string }).state;
  };
  await expect.poll(state, { timeout: 20_000 }).toBe('waiting_for_review');

  // UC-05 A7: it goes to the partner, and the card says why and names the plan.
  await page.goto(`/mr/${id}`);
  await expect(page.getByText('Ana is your sparring partner on PAY-150.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'PAY-150 · Sparring' })).toBeVisible();
  await shot(page, info, 'r3-mr-card-sparring-partner');
  await anaPage.goto(`/mr/${id}`);
  await expect(anaPage.getByText("You are Teo's sparring partner on PAY-150.")).toBeVisible();

  // R8: the plan lists the people with their answer and the ticket's open MR, and never a duration of review.
  await page.getByRole('link', { name: 'PAY-150 · Sparring' }).click();
  await expect(page.getByRole('region', { name: 'Who reviews' })).toContainText('Ana Member');
  await expect(page.getByRole('region', { name: 'Who reviews' })).toContainText('accepted');
  await expect(page.getByRole('link', { name: /PAY-150 Payout reconciliation/ })).toBeVisible();
  await shot(page, info, 'r8-plan');
  await page.goto('/plans');
  await expect(page.getByText(/· Sparring · Ana/)).toBeVisible();
  await expect(page.getByText('1 open MR', { exact: true })).toBeVisible();
  await shot(page, info, 'r6-plans');

  // S4, UC-22 A11: Teo names Ana as his general sparring partner; she accepts once.
  await page.goto('/settings/partner');
  await expect(page.getByText('No general sparring partner')).toBeVisible();
  await page.getByRole('button', { name: 'Name a partner' }).click();
  const sheet = page.getByRole('dialog', { name: 'Name a general sparring partner' });
  await expect(sheet.getByLabel('Partner')).toHaveValue(anaId);
  await sheet.getByRole('button', { name: 'Ask Ana' }).click();
  await expect(page.getByText(/Until Ana accepts, your MRs go to the next developer\./)).toBeVisible();
  await shot(page, info, 's4-general-partner-asked');

  await anaPage.goto('/plans');
  await expect(asked.getByText('Teo asks you to be their general sparring partner')).toBeVisible();
  await asked.getByRole('button', { name: 'Accept' }).click();
  await expect(asked).toBeHidden();

  await page.reload();
  await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
  await expect(page.getByText('Sparring partner on 1 ticket')).toBeVisible();
  // The choice is saved at once and the screen shows what the API answered.
  await page.getByRole('radio', { name: /Only tickets where I choose Sparring/ }).click();
  await expect(page.getByRole('radio', { name: /Only tickets where I choose Sparring/ })).toBeChecked();
  await shot(page, info, 's4-general-partner');

  // UC-22 step 6: the lead ends the plan. It stays as history.
  await page.goto(planUrl);
  await page.getByRole('button', { name: 'End the plan' }).click();
  await page.getByRole('dialog', { name: 'End the plan of PAY-150?' }).getByRole('button', { name: 'End the plan' }).click();
  await expect(page.getByText(/^Ended /)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Change' })).toHaveCount(0);
  await context.close();
});
