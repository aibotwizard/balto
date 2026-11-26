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
// The run uses the real clock, so the reviewer works every day and all day: the test passes on a Sunday night too.
const ALWAYS = { from: '00:00', to: '23:59' };
const EVERY_DAY = { mon: ALWAYS, tue: ALWAYS, wed: ALWAYS, thu: ALWAYS, fri: ALWAYS, sat: ALWAYS, sun: ALWAYS };
const bernToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date());

async function signUp(request: APIRequestContext, email: string, purpose: 'create_team' | 'join', invite?: string) {
  await ok(request.post('/api/app/auth/identity', { headers, data: purpose === 'join' ? { proof: proofFor(email), purpose, invite } : { proof: proofFor(email), purpose, firstName: 'Teo', lastName: 'Admin' } }));
}

test('UC-05: an MR with nobody eligible says who is back first (E1); once she is back Balto names her and the card says why', async ({ page, browser }, info) => {
  const domain = uniqueDomain();
  const path = uniqueProject();
  const teo = page.request;

  // Teo, the author, creates the team; Ana joins and is the only one who can review.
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
  await ok(ana.post('/api/app/calendar/away', { headers, data: { until: bernToday() } }));

  // The MR became ready ten minutes ago, so its grace period is over.
  const ready = new Date(Date.now() - 10 * 60_000).toISOString();
  const sent = await send(teo, token.secret, [observation({ projectPath: path, iid: 131, title: 'PAY-131 Retry failed webhooks', activity: [{ kind: 'marked_ready', actor: user('teo', 'Teo Admin'), at: ready }] })]);
  const id = sent.results[0]?.mergeRequestId as string;

  // The worker runs every few seconds on the dev server. In the emulator no scheduler starts it and
  // an observation is processed a moment after it is stored, so each look runs the worker once and
  // accepts that the MR is not there yet. The screens are opened once the worker has run.
  const summary = async (): Promise<{ state: string | null; nobodyEligible: unknown }> => {
    await teo.post('/api/dev/worker');
    const response = await teo.get(`/api/app/merge-requests/${id}`);
    if (response.status() === 404) return { state: null, nobodyEligible: null };
    return (await ok(Promise.resolve(response))).summary as { state: string; nobodyEligible: unknown };
  };

  // UC-05 E1: nobody is eligible. The card, Home and Attention say who is back first.
  await expect.poll(async () => (await summary()).nobodyEligible, { timeout: 20_000 }).not.toBeNull();
  await page.goto(`/mr/${id}`);
  const banner = page.getByText('Nobody is eligible to review this');
  await expect(banner).toBeVisible();
  await expect(page.getByText(/Ana is back first: .+\. Balto names a reviewer as soon as someone is free\./)).toBeVisible();
  await shot(page, info, 'r3-mr-card-nobody-eligible');
  await page.goto('/all');
  await expect(page.getByText(/Needs reviewer · Ana is back first/)).toBeVisible();
  await shot(page, info, 'r2-home-nobody-eligible');
  await page.goto('/team/attention');
  await expect(page.getByText(/nobody eligible, Ana is back first/)).toBeVisible();
  await shot(page, info, 's8-attention-nobody-eligible');

  // Ana comes back: at its next run the worker names her.
  await ok(ana.post('/api/app/calendar/back', { headers }));
  await expect.poll(async () => (await summary()).state, { timeout: 20_000 }).toBe('waiting_for_review');
  await page.goto(`/mr/${id}`);
  await expect(page.getByText('Ana: 0 reviews today, 0 this week')).toBeVisible();
  await expect(banner).toBeHidden();
  await expect(page.getByText('Waiting for review').first()).toBeVisible();
  await shot(page, info, 'r3-mr-card-reviewer-named');

  // The reviewer reads the same pick in the second person.
  await anaPage.goto(`/mr/${id}`);
  await expect(anaPage.getByText('You are next.')).toBeVisible();
  await shot(anaPage, info, 'r3-mr-card-you-are-next');
  await context.close();
});
