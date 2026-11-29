import { expect, test, type Page } from '@playwright/test';
import {
  GITLAB, addProject, apiCreateTeam, apiJoin, apiToken, continueToHome, createTeam, createToken, goTo, goToAllMergeRequests, joinTeam, linkParts,
  observation, openAs, send, setGitLab, shot, uniqueProject, uniqueTeam, user,
} from './support';

test.skip(Boolean(process.env.BALTO_E2E_URL), 'These tests create teams, which a running installation may not allow (--allow-create=false).');

/** The team switcher, from the header or the sidebar, whichever this layout shows. */
async function openYourTeams(page: Page) {
  await page.getByRole('button', { name: /Your teams$/ }).filter({ visible: true }).first().click();
  const sheet = page.getByRole('dialog', { name: 'Your teams' });
  await expect(sheet).toBeVisible();
  return sheet;
}

test('UC-18, UC-27: create a team from the start page, see its link once, open Home, and come back to it; E1: the names are asked for', async ({ page }, info) => {
  // UC-27: a browser without a team is sent to the start page, from any screen.
  await page.goto('/projects');
  await expect(page).toHaveURL(/\/start$/);

  // UC-18 E1: nothing is sent until the team's name and the person's names are there.
  await page.goto('/create-team');
  await page.getByRole('button', { name: 'Create the team' }).click();
  await expect(page.getByText('Give the team a name')).toBeVisible();
  await expect(page.getByText('Enter your name')).toBeVisible();
  await expect(page.getByText('Enter your surname')).toBeVisible();
  await expect(page.getByLabel('Team name')).toHaveAttribute('aria-invalid', 'true');

  // UC-18 steps 1 to 4.
  const team = uniqueTeam();
  const link = await createTeam(page, info, { team });
  expect(link.startsWith(`${new URL(page.url()).origin}/join/`)).toBe(true);
  await expect(page.getByText(`${team} exists and you are its admin.`)).toBeVisible();
  await continueToHome(page);

  // UC-18 step 5: the admin goes on with the addresses.
  await page.goto('/team/setup');
  await expect(page.getByRole('heading', { name: `Team setup · ${team}` })).toBeVisible();
  await shot(page, info, 's5-team-setup-empty');

  // UC-27 step 1: the device keeps the member token. Balto opens the team again, with no sign-in.
  await page.goto('/');
  await expect(page).toHaveURL(/\/queue$/);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  // The settings show the link this device keeps (UC-19 step 1).
  await page.goto('/settings');
  await expect(page.getByLabel('Team link')).toHaveValue(link);
});

test('UC-02, UC-20: a developer opens the team link, joins with their name and appears in Members; UC-02 E2: a name already in the team is refused', async ({ page, browser }, info) => {
  const team = uniqueTeam();
  const link = await createTeam(page, null, { team });
  await continueToHome(page);

  // Another person: a browser of their own.
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const ana = await context.newPage();
  await ana.goto(link);
  await expect(ana.getByRole('heading', { name: `Join ${team}`, level: 1 })).toBeVisible();
  await expect(ana.getByText('1 member', { exact: true })).toBeVisible();
  // The secret leaves the address bar as soon as the page has read it.
  await expect(ana).toHaveURL(new RegExp(`/join/${linkParts(link).teamId}$`));

  // UC-02 E2: the name of someone already in the team, in another case.
  await ana.getByLabel('Name', { exact: true }).fill('teo');
  await ana.getByLabel('Surname').fill('ADMIN');
  await ana.getByRole('button', { name: `Join ${team}` }).click();
  await expect(ana.locator('[aria-invalid="true"]')).toHaveCount(1);
  await expect(ana).toHaveURL(/\/join\//);

  // UC-02 steps 3 and 4.
  await joinTeam(ana, link, { firstName: 'Ana', lastName: 'Member' }, info);
  await context.close();

  await page.goto('/members');
  await expect(page.getByRole('main').getByText('Ana Member')).toBeVisible();
  await expect(page.getByRole('main').getByText('Teo Admin')).toBeVisible();
  await shot(page, info, 't3-members');
});

test('UC-02 E1, UC-27 A3: a wrong link, a link without its secret and a pasted text that is no link show nothing about the team', async ({ page }, info) => {
  const teo = await apiCreateTeam({ team: uniqueTeam('Hidden') });
  const { teamId, secret } = linkParts(teo.joinLink);

  await page.goto(`/join/${teamId}#${secret.slice(0, -2)}xx`);
  await expect(page.getByRole('heading', { name: 'This link does not work', level: 1 })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveText('This link does not work any more. Ask a teammate for the current one.');
  await expect(page.getByText(teo.granted.team.name)).toHaveCount(0);
  await expect(page.getByLabel('Name', { exact: true })).toHaveCount(0);
  await shot(page, info, 'a4-link-does-not-work');
  // A team that does not exist answers the same.
  await page.goto(`/join/no-such-team#${secret}`);
  await expect(page.getByRole('alert')).toHaveText('This link does not work any more. Ask a teammate for the current one.');
  await page.getByRole('link', { name: 'Go to the start' }).click();
  await expect(page).toHaveURL(/\/start$/);

  await page.goto(`/join/${teamId}`);
  await expect(page.getByRole('heading', { name: 'This link is not complete', level: 1 })).toBeVisible();

  // UC-27 A3: a link pasted on the start page; something else is refused before anything is sent.
  await page.goto('/start');
  await page.getByRole('button', { name: 'Paste a team link' }).click();
  await page.getByLabel('Team link').fill('hello');
  await page.getByRole('button', { name: 'Open the link' }).click();
  await expect(page.getByText(/^This is not a team link/)).toBeVisible();
  await page.getByLabel('Team link').fill(teo.joinLink);
  await page.getByRole('button', { name: 'Open the link' }).click();
  await expect(page.getByRole('heading', { name: `Join ${teo.granted.team.name}`, level: 1 })).toBeVisible();

  // The API answers one way for every wrong link.
  const preview = await page.request.post('/api/app/join/preview', { data: { teamId, secret: 'wrong' } });
  expect(preview.status()).toBe(404);
  expect(((await preview.json()) as { error: string }).error).toBe('link_invalid');
});

test('UC-19 A2, A3, E1: an admin makes a new team link; the old one stops working, members already in stay, and only admins can rotate', async ({ page, browser }, info) => {
  const teo = await apiCreateTeam({ team: uniqueTeam() });
  const ana = await apiJoin(teo.joinLink, { firstName: 'Ana', lastName: 'Member' });
  const context = await browser.newContext({ viewport: page.viewportSize() });
  const anaPage = await context.newPage();
  await openAs(anaPage, ana, '/settings');
  await expect(anaPage.getByLabel('Team link')).toHaveValue(teo.joinLink);
  // UC-19 E1: a member who is not an admin is not offered a new link, and the API refuses one.
  await expect(anaPage.getByRole('button', { name: 'Make a new link' })).toHaveCount(0);
  expect((await ana.api.post('/api/app/team/join-link')).status()).toBe(403);

  await openAs(page, teo, '/settings');
  await expect(page.getByLabel('Team link')).toHaveValue(teo.joinLink);
  await page.getByRole('button', { name: 'Make a new link' }).click();
  const sheet = page.getByRole('dialog', { name: 'Make a new team link?' });
  await expect(sheet.getByText('The current link stops working at once.', { exact: false })).toBeVisible();
  await shot(page, info, 's1-new-team-link');
  await sheet.getByRole('button', { name: 'Make a new link' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByLabel('Team link')).not.toHaveValue(teo.joinLink);
  const fresh = await page.getByLabel('Team link').inputValue();
  expect(linkParts(fresh).teamId).toBe(linkParts(teo.joinLink).teamId);
  await shot(page, info, 's1-team-link');

  // The old link answers as UC-02 E1; the new one works.
  const stranger = await browser.newContext({ viewport: page.viewportSize() });
  const strangerPage = await stranger.newPage();
  await strangerPage.goto(teo.joinLink);
  await expect(strangerPage.getByRole('heading', { name: 'This link does not work', level: 1 })).toBeVisible();
  await strangerPage.goto(fresh);
  await expect(strangerPage.getByRole('heading', { name: `Join ${teo.granted.team.name}`, level: 1 })).toBeVisible();
  await stranger.close();

  // Ana is still in the team, and her device sees that its saved link is old (A3).
  expect((await ana.api.get('/api/app/session')).status()).toBe(200);
  await anaPage.reload();
  await expect(anaPage.getByText('An admin changed the team link. Ask them for the new one.')).toBeVisible();
  await expect(anaPage.getByLabel('Team link')).toHaveCount(0);
  await context.close();
});

test('UC-27 A1, E1: a device link opens the team as the same member on another device, once', async ({ page, browser }, info) => {
  const teo = await apiCreateTeam({ team: uniqueTeam() });
  await openAs(page, teo, '/settings');
  await page.getByRole('button', { name: 'Make a device link' }).click();
  const deviceLink = await page.getByLabel('Device link').inputValue();
  expect(linkParts(deviceLink).kind).toBe('device');
  await expect(page.getByText(/^Works once, until /)).toBeVisible();
  await shot(page, info, 's1-device-link');

  const laptop = await browser.newContext({ viewport: page.viewportSize() });
  const other = await laptop.newPage();
  await other.goto(deviceLink);
  await expect(other).toHaveURL(/\/queue$/);
  await expect(other.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  // The same member, not a second one.
  await other.goto('/settings');
  await expect(other.getByLabel('Name', { exact: true })).toHaveValue('Teo');
  await expect(other.getByLabel('Surname')).toHaveValue('Admin');
  const members = (await (await teo.api.get('/api/app/members')).json()) as { members: { status: string }[] };
  expect(members.members.filter((m) => m.status === 'active')).toHaveLength(1);
  await laptop.close();

  // E1: the link worked once.
  const third = await browser.newContext({ viewport: page.viewportSize() });
  const late = await third.newPage();
  await late.goto(deviceLink);
  await expect(late.getByRole('heading', { name: 'This link does not work', level: 1 })).toBeVisible();
  await expect(late.getByRole('alert')).toContainText('A device link works once, for 15 minutes');
  await shot(late, info, 'a4-device-link-used');
  await third.close();
});

test('UC-27, UC-18 A1, UC-02 A4: two teams on one device, the start page lists both, the switcher changes team, and a device forgets one', async ({ page }, info) => {
  const payments = uniqueTeam('Payments');
  const search = uniqueTeam('Search');
  await createTeam(page, null, { team: payments });
  await continueToHome(page);

  // "Add a team" in the switcher leads to the start page, which lists the device's team.
  let sheet = await openYourTeams(page);
  await sheet.getByRole('link', { name: 'Add a team' }).click();
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.getByRole('heading', { name: 'Your teams', level: 1 })).toBeVisible();
  await createTeam(page, null, { team: search, firstName: 'Teo', lastName: 'Lead' });
  await continueToHome(page);

  // UC-27 step 2: both, the one opened last first.
  await page.goto('/start');
  const list = page.getByRole('region', { name: 'Your teams on this device' });
  await expect(list.getByRole('button')).toHaveCount(2);
  await expect(list.getByRole('button').first()).toContainText(search);
  await expect(list.getByRole('button').first()).toContainText('Teo Lead · open');
  await expect(list.getByRole('button').nth(1)).toContainText(payments);
  await shot(page, info, 'a5-your-teams');
  await list.getByRole('button', { name: new RegExp(payments) }).click();
  await expect(page).toHaveURL(/\/queue$/);
  await page.goto('/team/setup');
  await expect(page.getByRole('heading', { name: `Team setup · ${payments}` })).toBeVisible();

  // UC-27 step 4: the switcher in the shell.
  sheet = await openYourTeams(page);
  await expect(sheet.getByRole('button', { name: new RegExp(payments) })).toHaveAttribute('aria-current', 'true');
  await shot(page, info, 'a6-team-switcher');
  await sheet.getByRole('button', { name: new RegExp(search) }).click();
  await expect(sheet).toBeHidden();
  await page.goto('/team/setup');
  await expect(page.getByRole('heading', { name: `Team setup · ${search}` })).toBeVisible();

  // UC-02 A4: forget this device for Search. The other team stays on the device.
  sheet = await openYourTeams(page);
  await sheet.getByRole('button', { name: 'Forget this device' }).click();
  const forget = page.getByRole('dialog', { name: 'Forget this device?' });
  await forget.getByRole('button', { name: 'Forget this device' }).click();
  await expect(page).toHaveURL(/\/start$/);
  await expect(page.getByText(`This device no longer opens ${search}.`)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Your teams on this device' }).getByRole('button')).toHaveCount(1);
  await expect(page.getByRole('region', { name: 'Your teams on this device' })).toContainText(payments);
});

test('UC-20 A5, A6, E1, UC-27 E2: an admin removes a member, a member leaves, and the last admin cannot leave while others are in', async ({ page, browser }, info) => {
  const teo = await apiCreateTeam({ team: uniqueTeam() });
  const team = teo.granted.team.name;
  const ana = await apiJoin(teo.joinLink, { firstName: 'Ana', lastName: 'Member' });
  const ben = await apiJoin(teo.joinLink, { firstName: 'Ben', lastName: 'Member' });

  // A6: Ana leaves from Settings. Her device returns to the start page.
  const anaContext = await browser.newContext({ viewport: page.viewportSize() });
  const anaPage = await anaContext.newPage();
  await openAs(anaPage, ana, '/settings#leave');
  await anaPage.getByRole('button', { name: 'Leave team…' }).click();
  const leave = anaPage.getByRole('dialog', { name: `Leave ${team}?` });
  await shot(anaPage, info, 's1-leave-team');
  await leave.getByRole('button', { name: `Leave ${team}` }).click();
  await expect(anaPage).toHaveURL(/\/start$/);
  await expect(anaPage.getByText(`You left ${team}.`)).toBeVisible();
  expect((await ana.api.get('/api/app/session')).status()).toBe(401);
  await anaContext.close();

  // A5: Teo removes Ben in Members. Ben's device finds out at its next call (UC-27 E2).
  const benContext = await browser.newContext({ viewport: page.viewportSize() });
  const benPage = await benContext.newPage();
  await openAs(benPage, ben, '/queue');
  await expect(benPage.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
  await openAs(page, teo, '/members');
  await expect(page.getByRole('main').getByText('Ana Member')).toHaveCount(0);
  await page.getByRole('listitem').filter({ hasText: 'Ben Member' }).getByRole('button', { name: 'Remove' }).click();
  const remove = page.getByRole('dialog', { name: 'Remove Ben Member?' });
  await shot(page, info, 't3-members-remove');
  await remove.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('main').getByText('Ben Member')).toHaveCount(0);
  expect((await ben.api.get('/api/app/session')).status()).toBe(401);
  await benPage.reload();
  await expect(benPage).toHaveURL(/\/start$/);
  await expect(benPage.getByText(`This device is no longer in ${team}.`, { exact: false })).toBeVisible();
  await benContext.close();

  // E1: with Cleo still in the team, the last admin cannot leave.
  await apiJoin(teo.joinLink, { firstName: 'Cleo', lastName: 'Member' });
  await page.goto('/settings#leave');
  await page.getByRole('button', { name: 'Leave team…' }).click();
  await page.getByRole('dialog', { name: `Leave ${team}?` }).getByRole('button', { name: `Leave ${team}` }).click();
  await expect(page.getByRole('dialog', { name: `Leave ${team}?` }).getByRole('alert')).toContainText('Name another admin first');
  const refused = await teo.api.post('/api/app/leave');
  expect(refused.status()).toBe(409);
  expect(((await refused.json()) as { error: string }).error).toBe('last_admin');
});

test('UC-23, UC-01, UC-21, UC-04: token, GitLab address, project, and observations appear on Home with holder and last seen', async ({ page, request }, info) => {
  const path = uniqueProject();
  await createTeam(page, null, { team: uniqueTeam() });
  await continueToHome(page);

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
  const teo = await apiCreateTeam({ team: uniqueTeam() });
  await setGitLab(teo);
  await addProject(teo, path);
  const secret = await apiToken(teo);
  await openAs(page, teo, '/queue');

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
