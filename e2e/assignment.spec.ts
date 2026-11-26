import { expect, test } from '@playwright/test';
import { addProject, apiCreateTeam, apiToken, observation, ok, openAs, publishAgreement, runWorker, send, setGitLab, setGitLabUsername, shot, teammate, uniqueProject, uniqueTeam, user } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests need the dev server (--dev): they run the worker on demand.');

const bernToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date());

test('UC-05: an MR with nobody eligible says who is back first (E1); once she is back Balto names her and the card says why', async ({ page, browser, request }, info) => {
  const path = uniqueProject();

  // Teo, the author, creates the team; Ana joins and is the only one who can review.
  const teo = await apiCreateTeam({ team: uniqueTeam() });
  await setGitLab(teo);
  await addProject(teo, path);
  const token = await apiToken(teo);
  await setGitLabUsername(teo, 'teo');
  await publishAgreement(teo);

  const ana = await teammate(teo.joinLink, 'Ana', 'ana');
  await ok(ana.api.post('/api/app/calendar/away', { data: { until: bernToday() } }));

  // The MR became ready ten minutes ago, so its grace period is over.
  const ready = new Date(Date.now() - 10 * 60_000).toISOString();
  const sent = await send(request, token, [observation({ projectPath: path, iid: 131, title: 'PAY-131 Retry failed webhooks', activity: [{ kind: 'marked_ready', actor: user('teo', 'Teo Admin'), at: ready }] })]);
  const id = sent.results[0]?.mergeRequestId as string;

  // The worker runs every few seconds on the dev server; each look runs it once more, so the test
  // does not wait for its next turn. The screens are opened once the worker has run.
  const summary = async (): Promise<{ state: string | null; nobodyEligible: unknown }> => {
    await runWorker(teo.api);
    const response = await teo.api.get(`/api/app/merge-requests/${id}`);
    if (response.status() === 404) return { state: null, nobodyEligible: null };
    return (await ok<{ summary: { state: string; nobodyEligible: unknown } }>(response)).summary;
  };

  // UC-05 E1: nobody is eligible. The card, Home and Attention say who is back first.
  await expect.poll(async () => (await summary()).nobodyEligible, { timeout: 20_000 }).not.toBeNull();
  await openAs(page, teo, `/mr/${id}`);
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
  await ok(ana.api.post('/api/app/calendar/back'));
  await expect.poll(async () => (await summary()).state, { timeout: 20_000 }).toBe('waiting_for_review');
  await page.goto(`/mr/${id}`);
  await expect(page.getByText('Ana: 0 reviews today, 0 this week')).toBeVisible();
  await expect(banner).toBeHidden();
  await expect(page.getByText('Waiting for review').first()).toBeVisible();
  await shot(page, info, 'r3-mr-card-reviewer-named');

  // The reviewer reads the same pick in the second person, in a browser of her own.
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const anaPage = await context.newPage();
  await openAs(anaPage, ana, `/mr/${id}`);
  await expect(anaPage.getByText('You are next.')).toBeVisible();
  await shot(anaPage, info, 'r3-mr-card-you-are-next');
  await context.close();
});
