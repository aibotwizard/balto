import { expect, type APIRequestContext, type Page, type TestInfo } from '@playwright/test';

export const GITLAB = 'https://gitlab.company.com';
let counter = 0;
/** A fresh address per test: the server keeps its data for the whole run. */
export const unique = (name: string, domain = 'company.com') => `${name}.${Date.now().toString(36)}${(counter += 1)}@${domain}`;
/** A project path no other test's team tracks: one project belongs to one team. */
export const uniqueProject = () => `payments/api-${Date.now().toString(36)}${(counter += 1)}`;
export const uniqueDomain = () => `team${Date.now().toString(36)}${(counter += 1)}.example`;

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

/**
 * What the stand-in identity provider of the dev server and the emulator accepts as proof of an
 * address. Tests that set a team up through the API use it; the screens get there by the link.
 */
export const proofFor = (email: string) => `dev:${email}`;

/** Types the address and asks for the sign-in link. */
export async function askForLink(page: Page, email: string): Promise<void> {
  await page.getByLabel('Corporate email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
}

/** Opens the sign-in link. On a local run no email is sent: "Check your inbox" shows the link instead. */
export async function openSignInLink(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
  await page.getByRole('link', { name: 'Open the sign-in link' }).click();
}

/** Creates a team through the screens and returns its invite link. */
export async function createTeam(page: Page, info: TestInfo | null, options: { email: string; team?: string; domain?: string | null }): Promise<string> {
  await page.goto('/create-team');
  await page.getByLabel('Name', { exact: true }).fill('Teo');
  await page.getByLabel('Surname').fill('Admin');
  if (info) {
    await page.getByLabel('Corporate email').fill(options.email);
    await shot(page, info, 'a3-create-team-1-about-you');
  }
  await askForLink(page, options.email);
  if (info) {
    await expect(page.getByRole('heading', { name: 'Check your inbox' })).toBeVisible();
    await shot(page, info, 'a2-check-your-inbox');
  }
  await openSignInLink(page);
  await page.getByLabel('Team name').fill(options.team ?? 'Payments');
  if (info) await shot(page, info, 'a3-create-team-3-name');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: `Who can join ${options.team ?? 'Payments'}?` })).toBeVisible();
  if (options.domain === null) await page.getByLabel("Only addresses from my company's domain").uncheck();
  if (info) await shot(page, info, 'a3-create-team-4-who-can-join');
  await page.getByRole('button', { name: 'Create the team' }).click();
  await expect(page.getByRole('heading', { name: 'Invite your developers' })).toBeVisible();
  if (info) await shot(page, info, 'a3-create-team-5-invite');
  return page.getByLabel('Invite link').inputValue();
}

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

/** Sends observations the way the extension does: through the public API, with a token. */
export async function send(request: APIRequestContext, secret: string, observations: unknown[], extra: Record<string, unknown> = {}) {
  const response = await request.post('/api/v1/observations', { headers: { Authorization: `Bearer ${secret}` }, data: { observations, ...extra } });
  expect(response.status()).toBe(200);
  return (await response.json()) as { results: { outcome: string; mergeRequestId?: string }[] };
}
