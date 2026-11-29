import { expect, request as playwrightRequest, type APIRequestContext, type APIResponse, type Page, type TestInfo } from '@playwright/test';
import { BASE_URL } from './address';

export { BASE_URL };
export const GITLAB = 'https://gitlab.company.com';
let counter = 0;
const stamp = () => `${Date.now().toString(36)}${(counter += 1)}`;
/** A project path no other test's team tracks: one project belongs to one team. */
export const uniqueProject = () => `payments/api-${stamp()}`;
/** A team name no other test uses, so a device list with several teams reads clearly. */
export const uniqueTeam = (name = 'Payments') => `${name} ${stamp()}`;

/** Longer than the longest colour transition (foundations 6: 200 ms), so a picture never shows one half-way. */
const SETTLE_MS = 300;

/** A screenshot per screen, per layout, in light and dark, for the review step of the loop. */
export async function shot(page: Page, info: TestInfo, name: string): Promise<void> {
  // The picture shows the screen at rest: no pointer over a control, and no colour caught
  // half-way through the change of theme.
  const size = page.viewportSize();
  if (!info.project.use.hasTouch && size) await page.mouse.move(size.width - 1, 1);
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.waitForTimeout(SETTLE_MS);
    await page.screenshot({ path: `e2e/screenshots/${info.project.name}/${name}-${theme}.png`, fullPage: true });
  }
  await page.emulateMedia({ colorScheme: 'light' });
}

// ------------------------------------------------------------------------------------------------
// Access through the screens (UC-18, UC-02).

export type Names = { firstName: string; lastName: string };

/**
 * Creates a team through the screens: the start page, "Create a team", the form, and the team
 * link Balto shows once. Returns the join link. The page is left on "Share the team link"; its
 * "Continue" opens Home.
 */
export async function createTeam(page: Page, info: TestInfo | null, options: { team?: string; firstName?: string; lastName?: string } = {}): Promise<string> {
  const team = options.team ?? 'Payments';
  await page.goto('/start');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  if (info) await shot(page, info, 'a1-start');
  // A device with a team already offers "Create another team".
  await page.getByRole('link', { name: /^Create (a|another) team$/ }).click();
  await expect(page.getByRole('heading', { name: 'Create a team', level: 1 })).toBeVisible();
  await page.getByLabel('Team name').fill(team);
  await page.getByLabel('Name', { exact: true }).fill(options.firstName ?? 'Teo');
  await page.getByLabel('Surname').fill(options.lastName ?? 'Admin');
  if (info) await shot(page, info, 'a2-create-team');
  await page.getByRole('button', { name: 'Create the team' }).click();
  await expect(page.getByRole('heading', { name: 'Share the team link' })).toBeVisible();
  if (info) await shot(page, info, 'a2-create-team-link');
  const link = await page.getByLabel('Team link').inputValue();
  expect(link).toMatch(/\/join\/[^/#]+#.+/);
  return link;
}

/** From "Share the team link" after creating a team, on to Home. */
export async function continueToHome(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/queue$/);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

/**
 * Joins the team through its link, in this page's browser. A second person needs a browser of
 * their own (`browser.newContext()`): a device keeps one member per team. Lands on Home.
 */
export async function joinTeam(page: Page, link: string, names: Names, info?: TestInfo): Promise<void> {
  await page.goto(link);
  const join = page.getByRole('button', { name: /^Join / });
  await expect(join).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill(names.firstName);
  await page.getByLabel('Surname').fill(names.lastName);
  if (info) await shot(page, info, 'a3-join');
  await join.click();
  await expect(page).toHaveURL(/\/queue$/);
  await expect(page.getByRole('heading', { name: 'Home', level: 1 })).toBeVisible();
}

// ------------------------------------------------------------------------------------------------
// Access through the API, for tests that need a ready team and test something else.

export type Granted = {
  team: { id: string; name: string };
  member: { id: string; firstName: string; lastName: string; avatarUrl: string | null; role: 'admin' | 'member' };
  memberToken: string;
  joinLink: string | null;
};

/** A member as the tests use one: what Balto granted, and an API context that sends the member token. */
export type Member = { granted: Granted; id: string; api: APIRequestContext; joinLink: string };

/** Fails the test with the answer's body when Balto refuses. */
export async function ok<T = Record<string, unknown>>(response: APIResponse | Promise<APIResponse>): Promise<T> {
  const r = await response;
  expect(r.status(), `${r.url()}: ${await r.text()}`).toBe(200);
  return (await r.json()) as T;
}

/** An API context that calls the app API as this member, with the member token. */
async function apiFor(token: string): Promise<APIRequestContext> {
  return playwrightRequest.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
}

async function asMember(granted: Granted, joinLink: string): Promise<Member> {
  expect(granted.memberToken).toMatch(/^bm_/);
  return { granted, id: granted.member.id, api: await apiFor(granted.memberToken), joinLink };
}

/** The team id and the secret of a join link or a device link. */
export function linkParts(link: string): { kind: 'join' | 'device'; teamId: string; secret: string } {
  const url = new URL(link);
  const match = /^\/(join|device)\/([^/]+)$/.exec(url.pathname);
  if (!match || url.hash.length < 2) throw new Error(`Not a team link: ${link}`);
  return { kind: match[1] as 'join' | 'device', teamId: decodeURIComponent(match[2] as string), secret: url.hash.slice(1) };
}

/** UC-18 through the API: creates a team and returns its first admin. */
export async function apiCreateTeam(options: { team?: string; firstName?: string; lastName?: string } = {}): Promise<Member> {
  const anonymous = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const granted = await ok<Granted>(anonymous.post('/api/app/teams', { data: { name: options.team ?? 'Payments', firstName: options.firstName ?? 'Teo', lastName: options.lastName ?? 'Admin' } }));
  await anonymous.dispose();
  expect(granted.joinLink).toBeTruthy();
  return asMember(granted, granted.joinLink as string);
}

/** UC-02 through the API: joins the team of the link and returns the new member. */
export async function apiJoin(link: string, names: Names): Promise<Member> {
  const { teamId, secret } = linkParts(link);
  const anonymous = await playwrightRequest.newContext({ baseURL: BASE_URL });
  const granted = await ok<Granted>(anonymous.post('/api/app/join', { data: { teamId, secret, ...names } }));
  await anonymous.dispose();
  return asMember(granted, link);
}

const TEAMS_KEY = 'balto.teams.v1';
const ACTIVE_KEY = 'balto.activeTeam';

/**
 * Puts the member on this page's device, as creating or joining would have (teams_store.ts), and
 * opens the path in their team. The device keeps any team it already had.
 */
export async function openAs(page: Page, member: Member, path = '/queue'): Promise<void> {
  const now = new Date().toISOString();
  const entry = {
    teamId: member.granted.team.id,
    teamName: member.granted.team.name,
    memberId: member.id,
    firstName: member.granted.member.firstName,
    lastName: member.granted.member.lastName,
    avatarUrl: member.granted.member.avatarUrl ?? null,
    memberToken: member.granted.memberToken,
    joinLink: member.joinLink,
    joinLinkSavedAt: now,
    joinedAt: now,
    lastOpenedAt: now,
  };
  // Any page of Balto's address gives the storage of that address; the health check draws nothing.
  if (!page.url().startsWith(BASE_URL)) await page.goto('/api/health');
  await page.evaluate(
    ({ entry, teamsKey, activeKey }) => {
      let teams: { teamId: string }[] = [];
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(teamsKey) ?? '[]');
        if (Array.isArray(parsed)) teams = parsed as { teamId: string }[];
      } catch {
        teams = [];
      }
      localStorage.setItem(teamsKey, JSON.stringify([...teams.filter((t) => t.teamId !== entry.teamId), entry]));
      sessionStorage.setItem(activeKey, entry.teamId);
    },
    { entry, teamsKey: TEAMS_KEY, activeKey: ACTIVE_KEY },
  );
  await page.goto(path);
}

// ------------------------------------------------------------------------------------------------
// A team ready for review: GitLab address, a project, an API token and a published agreement.

// The run uses the real clock, so the reviewers work every day and all day: a test passes on a Sunday night too.
const ALWAYS = { from: '00:00', to: '23:59' };
export const EVERY_DAY = { mon: ALWAYS, tue: ALWAYS, wed: ALWAYS, thu: ALWAYS, fri: ALWAYS, sat: ALWAYS, sun: ALWAYS };

export const AGREEMENT = {
  responseTargetMinutes: 240, escalationBufferMinutes: 120, dailyReminderCap: 3, sparringTicketLimit: 2, sparringHintLines: 400,
  openReviewLimit: 5, authorOpenMrLimit: null, digestTime: '09:00', preWeekendCheckTime: '14:00', projectResponseTargets: [] as { projectId: string; responseTargetMinutes: number }[],
};

/** Sets the GitLab address of the member's team, as an admin. */
export async function setGitLab(member: Member, gitlabUrl = GITLAB): Promise<void> {
  await ok(member.api.put('/api/app/team/addresses', { data: { gitlabUrl, acceptUnprotected: true } }));
}

/** Adds a project to the member's team and returns its id. */
export async function addProject(member: Member, gitlabPath: string): Promise<string> {
  return (await ok<{ id: string }>(member.api.post('/api/app/projects', { data: { gitlabPath } }))).id;
}

/** An API token of the member, with both rights. */
export async function apiToken(member: Member): Promise<string> {
  const token = await ok<{ secret: string }>(member.api.post('/api/app/tokens', { data: { name: 'Chrome', rights: ['sync', 'read'] } }));
  expect(token.secret).toMatch(/^balto_/);
  return token.secret;
}

export async function setGitLabUsername(member: Member, username: string): Promise<void> {
  await ok(member.api.patch(`/api/app/members/${member.id}`, { data: { gitlabUsername: username } }));
}

export async function publishAgreement(member: Member, agreement: Partial<typeof AGREEMENT> = {}): Promise<void> {
  await ok(member.api.put('/api/app/agreement/draft', { data: { ...AGREEMENT, ...agreement } }));
  await ok(member.api.post('/api/app/agreement/publish'));
}

/** A teammate who joins by the link, is known by a GitLab username, and works every day, all day. */
export async function teammate(link: string, firstName: string, username: string, reviewWindows: string[] = []): Promise<Member> {
  const member = await apiJoin(link, { firstName, lastName: 'Member' });
  await setGitLabUsername(member, username);
  await ok(member.api.put('/api/app/calendar/me/schedule', { data: { pattern: EVERY_DAY, reviewWindows } }));
  return member;
}

/** Runs the worker once, as the dev server allows (`--dev`), instead of waiting for its next run. */
export async function runWorker(request: APIRequestContext): Promise<void> {
  const response = await request.post('/api/dev/worker');
  expect(response.status(), await response.text()).toBe(200);
}

// ------------------------------------------------------------------------------------------------
// Screens and observations.

/** On a phone some destinations sit under "More". */
export async function goTo(page: Page, destination: 'Home' | 'Members' | 'Projects' | 'Insights' | 'Settings' | 'Team'): Promise<void> {
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav).toBeVisible();
  const link = nav.getByRole('link', { name: destination });
  if (!(await link.isVisible())) await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('link', { name: destination }).filter({ visible: true }).first().click();
}

/** Home opens on the review queue (R1). The team's open MRs are its second view. */
export async function goToAllMergeRequests(page: Page): Promise<void> {
  await goTo(page, 'Home');
  await page.getByRole('navigation', { name: 'Home' }).getByRole('link', { name: 'All merge requests' }).click();
}

export async function createToken(page: Page): Promise<string> {
  await page.goto('/settings/tokens');
  await page.getByRole('button', { name: 'Create token' }).first().click();
  await page.getByLabel('Name', { exact: true }).fill('Chrome on my laptop');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  const secret = await page.getByLabel('Token', { exact: true }).inputValue();
  expect(secret).toMatch(/^balto_/);
  return secret;
}

export const user = (username: string, name = username, isBot = false) => ({ username, name, isBot });

export function observation(overrides: Record<string, unknown> = {}) {
  const iid = (overrides.iid as number | undefined) ?? 7;
  const projectPath = (overrides.projectPath as string | undefined) ?? 'payments/api';
  return {
    gitlabUrl: GITLAB, projectPath, iid, webUrl: `${GITLAB}/${projectPath}/-/merge_requests/${iid}`,
    title: 'PAY-123 Retry failed payouts', state: 'opened', draft: false, author: user('teo', 'Teo Admin'), assignees: [],
    reviewers: [], approvedBy: [], approvalsStillRequired: 1, pipeline: 'success', hasConflicts: false, labels: [],
    sourceBranch: 'pay-123', targetBranch: 'main', changedLines: 120, changedPaths: null, jiraKeys: ['PAY-123'], jiraUrl: null,
    aiFindings: null, hasEvidenceBlock: true, activity: [], gitlabUpdatedAt: new Date(Date.now() - 60_000).toISOString(),
    trigger: 'page_open', readerVersion: '1.0.0', gitlabVersion: '18.5', ...overrides,
  };
}

/** Sends observations the way the extension does: through the public API, with an API token. */
export async function send(request: APIRequestContext, secret: string, observations: unknown[], extra: Record<string, unknown> = {}) {
  const response = await request.post('/api/v1/observations', { headers: { Authorization: `Bearer ${secret}` }, data: { observations, ...extra } });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as { results: { outcome: string; mergeRequestId?: string }[] };
}
