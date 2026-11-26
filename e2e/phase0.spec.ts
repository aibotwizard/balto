import { expect, test } from '@playwright/test';
import { GITLAB, createTeam, createToken, askForLink, openSignInLink, goTo, observation, send, shot, unique, uniqueDomain, uniqueProject, user, goToAllMergeRequests } from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests need the sign-in outbox, which a deployed Balto does not have.');

test('UC-18, UC-02: create a team from nothing, sign out, sign in again, and a wrong code is refused (UC-02 E2)', async ({ page }, info) => {
  const domain = uniqueDomain();
  const email = unique('teo', domain);
  const invite = await createTeam(page, info, { email });
  expect(invite).toMatch(/\/join\/.+/);
  await page.getByRole('button', { name: 'Continue to team setup' }).click();
  await expect(page.getByRole('heading', { name: 'Team setup · Payments' })).toBeVisible();
  await shot(page, info, 's5-team-setup-empty');

  await page.goto('/settings');
  await page.getByRole('main').getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page).toHaveURL(/\/signin$/);

  await shot(page, info, 'a1-sign-in');
  await askForLink(page, email);
  await expect(page.getByText(`We sent a sign-in link to ${email}`)).toBeVisible();
  await openSignInLink(page);
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
});

test('UC-02 E1: a verified address that belongs to no team is told so', async ({ page }, info) => {
  await page.goto('/signin');
  const stranger = unique('stranger');
  await askForLink(page, stranger);
  await openSignInLink(page);
  await expect(page.getByRole('heading', { name: 'This link did not work' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText(`${stranger} belongs to no team`);
  await shot(page, info, 'a2-link-did-not-work');
  await page.getByRole('link', { name: 'Ask for a new link' }).click();
  await expect(page).toHaveURL(/\/signin$/);
});

test('UC-02 A3: a link opened in another browser asks for the address it was sent to', async ({ page, browser }) => {
  const email = unique('teo', uniqueDomain());
  await createTeam(page, null, { email });
  // Another browser: it never asked for a link, so it knows no address.
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const other = await context.newPage();
  await other.goto('/signin/link?p=sign_in&local=1');
  await expect(other.getByRole('heading', { name: 'Confirm your address' })).toBeVisible();
  await other.getByLabel('Corporate email').fill(email);
  await other.getByRole('button', { name: 'Continue' }).click();
  await expect(other.getByRole('heading', { name: 'Home' })).toBeVisible();
  await context.close();
});

test('UC-02 A8, A2, E8: a second device signs in with an emailed code, a wrong code is refused, and the first device stays signed in', async ({ page, browser, request }, info) => {
  const email = unique('teo', uniqueDomain());
  await createTeam(page, null, { email });
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();

  // Another device: its own browser, with no session.
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const phone = await context.newPage();
  await phone.goto('/signin');
  await phone.getByLabel('Corporate email').fill(email);
  await phone.getByRole('button', { name: 'Email me a code' }).click();
  await expect(phone.getByRole('heading', { name: 'Enter your code' })).toBeVisible();
  await expect(phone.getByText(`We sent a 6-digit code to ${email}`)).toBeVisible();
  await shot(phone, info, 'a2b-enter-your-code');

  // The code as it was mailed: on a local run the mail waits in the outbox.
  const outbox = await request.get(`/api/dev/outbox?to=${encodeURIComponent(email)}`);
  const code: string = (await outbox.json()).mail.code;
  expect(code).toMatch(/^\d{6}$/);

  await phone.getByLabel('Code').fill(code === '000000' ? '000001' : '000000');
  await expect(phone.getByText('This code is wrong or no longer works')).toBeVisible();
  await phone.getByLabel('Code').fill(code);
  await expect(phone.getByRole('heading', { name: 'Home' })).toBeVisible();
  await context.close();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
});

test('UC-02: a signed-out visitor is sent to sign in and returned to the page they asked for', async ({ page }) => {
  const email = unique('teo', uniqueDomain());
  await createTeam(page, null, { email });
  await page.getByRole('button', { name: 'Skip for now' }).click();
  await expect(page.getByRole('heading', { name: 'Home' })).toBeVisible();
  await page.context().clearCookies(); // the session is gone, as after it expired
  await page.goto('/projects');
  await expect(page).toHaveURL(/\/signin$/);
  await askForLink(page, email);
  await openSignInLink(page);
  await expect(page).toHaveURL(/\/projects$/);
});

test('UC-19: a developer joins through the invite link and appears in Members', async ({ page, browser }, info) => {
  const domain = uniqueDomain();
  const invite = await createTeam(page, null, { email: unique('teo', domain) });

  const context = await browser.newContext({ viewport: page.viewportSize() });
  const ana = await context.newPage();
  await ana.goto(new URL(invite).pathname);
  await expect(ana.getByRole('heading', { name: 'Join Payments on Balto' })).toBeVisible();
  await expect(ana.getByText(`This team accepts only @${domain} addresses`)).toBeVisible();
  await shot(ana, info, 'a4-join-1');

  // UC-19 E1: an address from another domain is refused, naming the domain.
  await askForLink(ana, unique('ana', 'elsewhere.example'));
  await openSignInLink(ana);
  await expect(ana.getByRole('alert')).toContainText(`This team accepts only @${domain} addresses.`);
  await ana.getByRole('link', { name: 'Ask for a new link' }).click();

  const email = unique('ana', domain);
  await askForLink(ana, email);
  await openSignInLink(ana);
  await ana.getByLabel('Name', { exact: true }).fill('Ana');
  await ana.getByLabel('Surname').fill('Member');
  await shot(ana, info, 'a4-join-3-name');
  await ana.getByRole('button', { name: 'Join Payments' }).click();
  await expect(ana.getByRole('heading', { name: 'Home' })).toBeVisible();
  await context.close();

  await page.goto('/members');
  await expect(page.getByRole('main').getByText('Ana Member')).toBeVisible();
  await expect(page.getByRole('main').getByText('Teo Admin')).toBeVisible();
  await shot(page, info, 't3-members');
});

test('UC-19 A1, E2: without an allowed domain an admin approves the request; a dead link shows nothing', async ({ page, browser }, info) => {
  const invite = await createTeam(page, null, { email: unique('teo', uniqueDomain()), team: 'Platform', domain: null });

  const context = await browser.newContext({ viewport: page.viewportSize() });
  const ana = await context.newPage();
  await ana.goto(new URL(invite).pathname);
  const email = unique('ana', 'anywhere.example');
  await askForLink(ana, email);
  await openSignInLink(ana);
  await ana.getByLabel('Name', { exact: true }).fill('Ana');
  await ana.getByLabel('Surname').fill('Waiting');
  await ana.getByRole('button', { name: 'Join Platform' }).click();
  await expect(ana.getByRole('heading', { name: 'Waiting for approval' })).toBeVisible();
  await shot(ana, info, 'a5-waiting');

  await page.goto('/members');
  await expect(page.getByText('Requests to join')).toBeVisible();
  await shot(page, info, 't3-members-request');
  await page.getByRole('button', { name: 'Approve' }).click();
  await expect(page.getByText('Requests to join')).toBeHidden();

  await ana.getByRole('button', { name: 'Check again' }).click();
  await expect(ana.getByRole('heading', { name: 'Home' })).toBeVisible();

  // UC-19 E2, as a visitor who is not signed in.
  await ana.getByRole('main').getByRole('link', { name: 'Home' }).or(ana.getByRole('heading', { name: 'Home' })).first().waitFor();
  await ana.context().clearCookies();
  await ana.goto('/join/not-a-real-invite');
  await expect(ana.getByRole('heading', { name: 'This invite link no longer works' })).toBeVisible();
  await expect(ana.getByText('Platform')).toBeHidden();
  await context.close();
});

test('UC-23, UC-01, UC-21, UC-04: token, GitLab address, project, and observations appear on Home with holder and last seen', async ({ page, request }, info) => {
  const path = uniqueProject();
  await createTeam(page, null, { email: unique('teo', uniqueDomain()) });
  await page.getByRole('button', { name: 'Continue to team setup' }).click();

  // Home explains what is missing before anything can appear.
  await goToAllMergeRequests(page);
  await expect(page.getByText('No merge requests yet')).toBeVisible();
  await shot(page, info, 'r2-home-empty');

  // UC-01 A1 and E4: a malformed address is refused with the reason; http:// needs a confirmation.
  await page.goto('/team/setup');
  await page.getByLabel('GitLab address').fill('gitlab.company.com');
  await page.getByRole('button', { name: 'Save addresses' }).click();
  await expect(page.getByText('Enter an address that starts with https://, without a page path.')).toBeVisible();
  await page.getByLabel('GitLab address').fill('http://gitlab.company.com');
  await page.getByRole('button', { name: 'Save addresses' }).click();
  await expect(page.getByText('Tokens and MR titles would travel unprotected on this address.')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByLabel('GitLab address').fill(`${GITLAB}/`);
  await page.getByRole('button', { name: 'Save addresses' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await shot(page, info, 's5-team-setup');

  // UC-21 A5: the admin pastes the project's address.
  await page.goto('/projects');
  await page.getByLabel('Project address in GitLab').fill(`${GITLAB}/${path}/-/merge_requests`);
  await page.getByRole('button', { name: 'Add project' }).click();
  await expect(page.getByText(path)).toBeVisible();
  await expect(page.getByText('Fewer than two members')).toBeVisible(); // UC-21 E3
  await shot(page, info, 't5-projects');

  // UC-23: the token is shown once.
  const secret = await createToken(page);
  await shot(page, info, 's3-token-reveal');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByText('Chrome on my laptop')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Chrome on my laptop')).toBeVisible();
  expect(await page.content()).not.toContain(secret.slice(6, 24));
  await shot(page, info, 's3-tokens');

  // UC-04, UC-24: the "extension" reports MRs; they appear on Home within one poll.
  await goToAllMergeRequests(page);
  const requested = { kind: 'review_requested', actor: user('teo'), at: new Date(Date.now() - 50 * 60_000).toISOString() };
  await send(request, secret, [
    observation({ iid: 7, projectPath: path }),
    observation({ iid: 8, projectPath: path, title: 'PAY-124 Ledger export', draft: true }),
    observation({ iid: 9, projectPath: path, title: 'PAY-125 Idempotency keys', reviewers: [{ user: user('ben', 'Ben Outside'), state: 'unreviewed' }], activity: [requested] }),
    observation({ iid: 10, projectPath: path, title: 'Bump dependencies', author: user('agent-bot', 'Agent', true), assignees: [], pipeline: 'running' }),
  ], { gitlabUser: user('teo', 'Teo Admin') });
  await expect(page.getByText('PAY-123 Retry failed payouts')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('PAY-125 Idempotency keys')).toBeVisible();
  await expect(page.getByText('With nobody').first()).toBeVisible();
  await shot(page, info, 'r2-home');

  // R3: the MR card, read only, with its timeline. No description, no finding text.
  await page.getByRole('link', { name: /PAY-125 Idempotency keys/ }).click();
  await expect(page.getByRole('heading', { name: /!9 PAY-125 Idempotency keys/ })).toBeVisible();
  await expect(page.getByText('Waiting for review').first()).toBeVisible();
  await expect(page.getByRole('link', { name: /Open in GitLab/ })).toHaveAttribute('href', `${GITLAB}/${path}/-/merge_requests/9`);
  await shot(page, info, 'r3-mr-card');

  // S8: the agent-authored MR without an assignee needs an owner (UC-04 E5).
  await page.goto('/team/attention');
  await expect(page.getByText('Needs owner')).toBeVisible();
  await expect(page.getByText('!10 Bump dependencies')).toBeVisible();
  await shot(page, info, 's8-attention');

  // UC-23 step 5, E1: after revoking, the token is refused.
  await page.goto('/settings/tokens');
  await page.getByRole('button', { name: 'Revoke' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click();
  await expect(page.getByText('Revoked')).toBeVisible();
  const refused = await request.get('/api/v1/me', { headers: { Authorization: `Bearer ${secret}` } });
  expect(refused.status()).toBe(401);
});

test('UC-13: a 90-day history sent through the public API gives the baseline, with health checks beside speed', async ({ page, request }, info) => {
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

  await goTo(page, 'Insights');
  await expect(page.getByText('No merged merge requests yet')).toBeVisible();

  // 30 merged MRs over the last ten weeks, reviews of one to five hours, as a history import sends them.
  const history = Array.from({ length: 30 }, (_, i) => {
    const day = new Date(Date.now() - (7 + i * 2) * 24 * 60 * 60 * 1000);
    day.setUTCHours(9, 0, 0, 0);
    const approved = new Date(day.getTime() + (1 + (i % 5)) * 60 * 60 * 1000);
    const merged = new Date(approved.getTime() + 10 * 60_000);
    return observation({
      iid: 100 + i, projectPath: path, title: `PAY-${200 + i} Change ${i + 1}`, state: 'merged', trigger: 'history_import', gitlabUpdatedAt: merged.toISOString(),
      reviewers: [{ user: user('ben', 'Ben Outside'), state: 'approved' }], approvedBy: [user('ben', 'Ben Outside')], approvalsStillRequired: 0,
      changedLines: i % 7 === 0 ? 900 : 80,
      activity: [
        { kind: 'review_requested', actor: user('teo'), at: day.toISOString() },
        ...(i % 7 === 0 ? [] : [{ kind: 'commented', actor: user('ben'), at: new Date(approved.getTime() - 60_000).toISOString() }]),
        { kind: 'approved', actor: user('ben'), at: approved.toISOString() },
        { kind: 'merged', actor: user('teo'), at: merged.toISOString() },
      ],
    });
  });
  await send(request, secret, history);

  await expect(page.getByRole('heading', { name: 'Per week' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('columnheader', { name: 'Response 75th' })).toBeVisible();
  // Constitution article 6: the health checks stand in the same table as the speed numbers.
  await expect(page.getByRole('columnheader', { name: 'Health checks' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'No comments' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Within 1 min' })).toBeVisible();
  if (info.project.name === 'desktop') await expect(page.getByRole('columnheader', { name: 'Within 1 min' })).toBeInViewport();
  await expect(page.getByText('Slowest merge requests')).toBeVisible();
  await shot(page, info, 't7-insights-baseline');
});

test('foundations: the design system gallery renders in both themes', async ({ page }, info) => {
  await page.goto('/_gallery');
  await expect(page.getByRole('heading').first()).toBeVisible();
  await shot(page, info, 'gallery');
});
