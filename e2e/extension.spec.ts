// T0.24, T0.26: the built extension, in Chromium, against this run's Balto and a fake GitLab that
// answers /api/v4 from the answers recorded on gitlab.com (extension/test/fixtures/gitlab-latest).
// The fake GitLab answers only requests that carry its session cookie, as a real one does.
import { chromium, expect, request as playwrightRequest, test, type APIRequestContext, type BrowserContext, type Page, type Worker } from '@playwright/test';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { proofFor, shot, unique, uniqueProject } from './support';

const ROOT = join(__dirname, '..');
const FIXTURES = join(ROOT, 'extension', 'test', 'fixtures', 'gitlab-latest', 'api');
const IID = 7900;

type FakeGitLab = { base: string; project: string; calls: { method: string; path: string; session: boolean; csrf: string | null; body: string }[]; close(): Promise<void> };
/** T1.14: an MR whose draft flag and reviewers change, as on a GitLab the member works in. Its author is the signed-in user. */
type LiveMr = { draft: boolean; reviewers: { id: number; username: string; name: string }[]; people: { id: number; username: string; name: string }[] };
const CSRF = 'e2e-csrf-token';

async function fakeGitLab(project: string, live?: LiveMr): Promise<FakeGitLab> {
  const calls: FakeGitLab['calls'] = [];
  let base = '';
  const fixture = (file: string) => readFileSync(join(FIXTURES, file), 'utf8').replaceAll('https://gitlab.com', base).replaceAll('gitlab-org/gitlab-runner', project);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', base);
    const session = /_gitlab_session=/.test(req.headers.cookie ?? '');
    const json = (status: number, body: string, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
      res.end(body);
    };
    if (!url.pathname.startsWith('/api/v4/')) {
      // Any page signs the browser in, the way a GitLab session cookie is set.
      if (live && req.method === 'POST' && url.pathname === '/-/e2e/mark-ready') {
        // Stands in for what GitLab's own "Mark as ready" does on its server.
        live.draft = false;
        res.writeHead(204).end();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html', 'Set-Cookie': '_gitlab_session=e2e; Path=/; HttpOnly; SameSite=Lax' });
      res.end(
        `<!doctype html><html><head><title>GitLab</title><meta name="csrf-token" content="${CSRF}"></head><body><main><h1>GitLab</h1>` +
          `<button type="button" onclick="fetch('/-/e2e/mark-ready', { method: 'POST' })">Mark as ready</button></main></body></html>`,
      );
      return;
    }
    const sent: Buffer[] = [];
    req.on('data', (chunk: Buffer) => sent.push(chunk));
    req.on('end', () => answer(Buffer.concat(sent).toString('utf8')));
    function answer(body: string): void {
    calls.push({ method: req.method ?? '', path: url.pathname, session, csrf: (req.headers['x-csrf-token'] as string | undefined) ?? null, body });
    if (!session) return json(401, '{"message":"401 Unauthorized"}');
    const mr = `/api/v4/projects/${encodeURIComponent(project)}/merge_requests`;
    const p = url.pathname;
    if (p === '/api/v4/user') return json(200, '{"id":1,"username":"teo","name":"Teo"}');
    if (p === '/api/v4/version') return json(200, '{"version":"19.6.0"}');
    if (live) {
      const user = (u: LiveMr['people'][number]) => ({ ...u, state: 'active', bot: false });
      if (p === '/api/v4/users') return json(200, JSON.stringify(live.people.filter((u) => u.username === url.searchParams.get('username')).map(user)));
      const shown = () => ({ ...(JSON.parse(fixture('merge_request.json')) as Record<string, unknown>), author: { id: 1, username: 'teo', name: 'Teo Admin' }, assignees: [], draft: live.draft, work_in_progress: live.draft, reviewers: live.reviewers.map(user), updated_at: new Date().toISOString() });
      if (p === `${mr}/${IID}` && req.method === 'PUT') {
        // GitLab changes only for its signed-in user, and only with the page's CSRF token.
        if (req.headers['x-csrf-token'] !== CSRF) return json(403, '{"message":"403 Forbidden"}');
        const ids = (JSON.parse(body) as { reviewer_ids: number[] }).reviewer_ids;
        live.reviewers = live.people.filter((u) => ids.includes(u.id));
        return json(200, JSON.stringify(shown()));
      }
      if (p === `${mr}/${IID}`) return json(200, JSON.stringify(shown()));
      if (p === mr && url.searchParams.get('state') === 'opened') return json(200, JSON.stringify([shown()]));
      if (p === `${mr}/${IID}/reviewers`) return json(200, JSON.stringify(live.reviewers.map((u) => ({ user: user(u), state: 'unreviewed', created_at: '2026-11-22T07:20:47.251Z' }))));
      if (p === `${mr}/${IID}/approvals`) return json(200, JSON.stringify({ ...(JSON.parse(fixture('approvals.json')) as Record<string, unknown>), approved: false, approved_by: [], approvals_left: 1 }));
      if (p === `${mr}/${IID}/notes`) return json(200, '[]');
    }
    if (/^\/api\/v4\/users\/\d+$/.test(p)) return json(200, JSON.stringify({ id: Number(p.split('/').pop()), username: 'x', name: 'x', bot: false }));
    if (p === mr && url.searchParams.get('state') === 'opened') return json(200, `[${fixture('merge_request.json')}]`);
    if (p === mr && url.searchParams.get('state') === 'merged') return json(200, '[]', { 'x-total': '0' });
    if (p === `${mr}/${IID}`) return json(200, fixture('merge_request.json'));
    if (p === `${mr}/${IID}/reviewers`) return json(200, fixture('reviewers.json'));
    if (p === `${mr}/${IID}/approvals`) return json(200, fixture('approvals.json'));
    if (p === `${mr}/${IID}/notes`) return json(200, fixture('notes.json'));
    return json(404, '{"message":"404 Not found"}');
    }
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  // "localhost", so that its cookies are not Balto's (127.0.0.1).
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
  return { base, project, calls, close: () => new Promise((resolve) => server.close(() => resolve())) };
}

/** A copy of extension/dist that talks to this run's Balto and is allowed on both addresses. */
function extensionFor(baltoUrl: string, gitlab: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'balto-ext-'));
  cpSync(join(ROOT, 'extension', 'dist'), dir, { recursive: true });
  const config = readFileSync(join(dir, 'config.js'), 'utf8');
  expect(config).toContain('https://balto-review.web.app');
  writeFileSync(join(dir, 'config.js'), config.replace('https://balto-review.web.app', baltoUrl));
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { host_permissions: string[] };
  // Stands in for the member's click on "Allow" (UC-01 A2), which a test cannot give.
  manifest.host_permissions.push(`${baltoUrl}/*`, `${gitlab}/*`);
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
  return dir;
}

async function teamWithToken(request: APIRequestContext, gitlab: string, project: string): Promise<string> {
  const headers = { 'X-Balto-Client': 'web' };
  const email = unique('teo');
  const ok = async (call: Promise<{ ok(): boolean; json(): Promise<unknown>; text(): Promise<string> }>) => {
    const response = await call;
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<Record<string, unknown>>;
  };
  await ok(request.post('/api/app/auth/identity', { headers, data: { proof: proofFor(email), purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' } }));
  await ok(request.post('/api/app/teams', { headers, data: { name: 'Payments', allowedEmailDomains: ['company.com'] } }));
  await ok(request.put('/api/app/team/addresses', { headers, data: { gitlabUrl: gitlab, acceptUnprotected: true } }));
  await ok(request.post('/api/app/projects', { headers, data: { gitlabPath: project } }));
  const token = await ok(request.post('/api/app/tokens', { headers, data: { name: 'Chrome', rights: ['sync', 'read'] } }));
  return token.secret as string;
}

const AGREEMENT = { responseTargetMinutes: 240, escalationBufferMinutes: 120, dailyReminderCap: 3, sparringTicketLimit: 2, sparringHintLines: 400, openReviewLimit: 5, authorOpenMrLimit: null, digestTime: '09:00', preWeekendCheckTime: '14:00', projectResponseTargets: [] };

/** T1.14: Teo's team with Ana in the project, both known by their GitLab usernames, and a published agreement. Returns Teo's token. */
async function teamOfTwo(request: APIRequestContext, baseURL: string, gitlab: string, project: string): Promise<string> {
  const headers = { 'X-Balto-Client': 'web' };
  const json = async (call: Promise<{ ok(): boolean; json(): Promise<unknown>; text(): Promise<string> }>) => {
    const response = await call;
    expect(response.ok(), await response.text()).toBe(true);
    return response.json() as Promise<Record<string, never>>;
  };
  await json(request.post('/api/app/auth/identity', { headers, data: { proof: proofFor(unique('teo')), purpose: 'create_team', firstName: 'Teo', lastName: 'Admin' } }));
  const created = (await json(request.post('/api/app/teams', { headers, data: { name: 'Payments', allowedEmailDomains: ['company.com'] } }))) as unknown as { inviteLink: { url: string } };
  await json(request.put('/api/app/team/addresses', { headers, data: { gitlabUrl: gitlab, acceptUnprotected: true } }));
  await json(request.post('/api/app/projects', { headers, data: { gitlabPath: project } }));
  const teo = (await json(request.get('/api/app/session', { headers }))) as unknown as { member: { id: string } };
  await json(request.patch(`/api/app/members/${teo.member.id}`, { headers, data: { gitlabUsername: 'teo' } }));
  await json(request.put('/api/app/agreement/draft', { headers, data: AGREEMENT }));
  await json(request.post('/api/app/agreement/publish', { headers }));

  const ana = await playwrightRequest.newContext({ baseURL });
  await json(ana.post('/api/app/auth/identity', { headers, data: { proof: proofFor(unique('ana')), purpose: 'join', invite: created.inviteLink.url.split('/join/')[1] } }));
  const joined = (await json(ana.post('/api/app/join', { headers, data: { firstName: 'Ana', lastName: 'Member' } }))) as unknown as { member: { id: string } };
  await json(ana.patch(`/api/app/members/${joined.member.id}`, { headers, data: { gitlabUsername: 'ana' } }));
  await ana.dispose();
  const token = (await json(request.post('/api/app/tokens', { headers, data: { name: 'Chrome', rights: ['sync', 'read'] } }))) as unknown as { secret: string };
  return token.secret;
}

/**
 * The Balto panel as Chrome's accessibility tree has it. The panel lives in a closed shadow
 * root, which the page's scripts and Playwright's locators cannot enter; a person and a screen
 * reader can. So the test reads what they read, and clicks where they click.
 */
async function panelOn(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  type AxNode = { nodeId: string; parentId?: string; role?: { value: string }; name?: { value: string }; backendDOMNodeId?: number; properties?: { name: string; value: { value: unknown } }[] };
  const read = async (): Promise<AxNode[]> => {
    const { nodes } = (await cdp.send('Accessibility.getFullAXTree')) as { nodes: AxNode[] };
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const region = nodes.find((n) => n.role?.value === 'region' && n.name?.value === 'Balto');
    if (!region) return [];
    const inside = (n: AxNode | undefined): boolean => (n === undefined ? false : n.nodeId === region.nodeId || inside(n.parentId ? byId.get(n.parentId) : undefined));
    return nodes.filter(inside);
  };
  return {
    text: async () => (await read()).filter((n) => n.role?.value === 'StaticText').map((n) => n.name?.value ?? '').join(' ').replace(/\s+/g, ' '),
    has: async (role: string, name: string) => (await read()).some((n) => n.role?.value === role && n.name?.value === name),
    async click(role: string, name: string) {
      const node = (await read()).find((n) => n.role?.value === role && n.name?.value === name);
      expect(node?.backendDOMNodeId, `${role} "${name}" in the Balto panel`).toBeDefined();
      const { model } = (await cdp.send('DOM.getBoxModel', { backendNodeId: node?.backendDOMNodeId as number })) as { model: { content: number[] } };
      const [x1, y1, , , x3, y3] = model.content as [number, number, number, number, number, number];
      await page.mouse.click((x1 + x3) / 2, (y1 + y3) / 2);
    },
  };
}

/** What the background answers the popup: a status, or the outcome of connecting. */
type Answer = {
  ok?: boolean;
  status?: unknown;
  problem?: unknown;
  queued?: number;
  gitlab?: unknown;
  lastSync?: { count: number } | null;
  history?: { done: boolean }[];
};

/** The popup page, and a way to send it the messages its buttons send. */
async function openPopup(context: BrowserContext, worker: Worker) {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${new URL(worker.url()).host}/popup/popup.html`);
  const send = (message: Record<string, unknown>) =>
    popup.evaluate((m) => (globalThis as unknown as { chrome: { runtime: { sendMessage(x: unknown): Promise<unknown> } } }).chrome.runtime.sendMessage(m), message) as Promise<Answer>;
  return { popup, send };
}

test.describe('the extension end to end', () => {
  test.skip(({ isMobile }) => isMobile, 'The extension runs in Chrome on a computer.');

  let gitlab: FakeGitLab;
  let context: BrowserContext;
  let worker: Worker;
  let dir: string;

  test.beforeEach(async ({ baseURL }) => {
    gitlab = await fakeGitLab(uniqueProject());
    dir = extensionFor(baseURL as string, gitlab.base);
    // The "chromium" channel runs Chrome's own headless mode, the one that loads extensions.
    context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  });

  test.afterEach(async () => {
    await context?.close();
    await gitlab?.close();
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  test('UC-23, UC-24 A1, A8, UC-01 step 8: connect, read an MR through GitLab with the session, see it on Home, import history', async ({ request }) => {
    const secret = await teamWithToken(request, gitlab.base, gitlab.project);
    const { send } = await openPopup(context, worker);

    // UC-23 steps 3 and 4: the pasted token is accepted, and the team's address and project come back.
    const connected = await send({ type: 'connect', token: secret });
    expect(connected).toMatchObject({ ok: true, status: { connection: { gitlabUrl: gitlab.base, projectPaths: [gitlab.project] } } });

    // UC-24 A1: the member opens the MR in GitLab; the background reads it and Balto shows it.
    const tab = await context.newPage();
    await tab.goto(`${gitlab.base}/users/sign_in`);
    await tab.goto(`${gitlab.base}/${gitlab.project}/-/merge_requests/${IID}`);
    const headers = { 'X-Balto-Client': 'web' };
    await expect.poll(async () => ((await (await request.get('/api/app/home', { headers })).json()) as { open: { reference: string }[] }).open.map((m) => m.reference), { timeout: 15_000 }).toContain(`!${IID}`);
    const home = (await (await request.get('/api/app/home', { headers })).json()) as { open: { reference: string; lastSeenBy: string; state: string }[] };
    expect(home.open.find((m) => m.reference === `!${IID}`)).toMatchObject({ lastSeenBy: 'Teo Admin', state: 'waiting_for_review' });

    // Decision D28: only GET, only /api/v4, always with the member's session.
    expect(gitlab.calls.length).toBeGreaterThan(0);
    expect(gitlab.calls.every((c) => c.method === 'GET' && c.session)).toBe(true);

    // UC-24 A8: the overview reads the same MR again; it goes as "still the same", and nothing is wrong.
    await tab.goto(`${gitlab.base}/${gitlab.project}/-/merge_requests`);
    await expect.poll(() => gitlab.calls.some((c) => c.path.endsWith('/merge_requests')), { timeout: 15_000 }).toBe(true);
    await expect.poll(async () => (await send({ type: 'status' })).lastSync?.count, { timeout: 15_000 }).toBe(1);
    const status = await send({ type: 'status' });
    expect(status).toMatchObject({ problem: null, queued: 0 });
    expect(status.gitlab ?? null).toBeNull();

    // UC-01 step 8: the history import runs through and the baseline says it is complete.
    await send({ type: 'import_history', projectPath: gitlab.project });
    await expect.poll(async () => (await send({ type: 'status' })).history?.[0]?.done, { timeout: 15_000 }).toBe(true);
    const baseline = (await (await request.get('/api/app/insights/baseline', { headers })).json()) as { historyImport: unknown };
    expect(baseline.historyImport).toEqual({ percent: 100, done: true });
  });

  test('UC-25, UC-24 A2: the author chooses who reviews in the panel, marks the MR ready in GitLab, and sets the named reviewer in GitLab', async ({ request, baseURL }, info) => {
    test.setTimeout(120_000);
    await gitlab.close();
    const live: LiveMr = { draft: true, reviewers: [], people: [{ id: 1, username: 'teo', name: 'Teo Admin' }, { id: 501, username: 'ana', name: 'Ana Member' }] };
    gitlab = await fakeGitLab(gitlab.project, live);
    await context.close();
    rmSync(dir, { recursive: true, force: true });
    dir = extensionFor(baseURL as string, gitlab.base);
    context = await chromium.launchPersistentContext('', { channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 }, args: [`--disable-extensions-except=${dir}`, `--load-extension=${dir}`] });
    worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

    const secret = await teamOfTwo(request, baseURL as string, gitlab.base, gitlab.project);
    const { send } = await openPopup(context, worker);
    expect(await send({ type: 'connect', token: secret })).toMatchObject({ ok: true });

    // UC-25 steps 1 and 2: on the MR page the panel shows the holder and asks who reviews.
    const tab = await context.newPage();
    await tab.goto(`${gitlab.base}/users/sign_in`);
    await tab.goto(`${gitlab.base}/${gitlab.project}/-/merge_requests/${IID}`);
    const panel = await panelOn(tab);
    await expect.poll(() => panel.text(), { timeout: 20_000 }).toContain('You hold it · Draft');
    expect(await panel.text()).toContain('No clock while it is a draft');
    expect(await panel.text()).toContain('Who reviews this MR?');
    // The panel is a guest: it is in the page, and the page's scripts cannot read it.
    expect(await tab.evaluate(() => ({ hosts: document.querySelectorAll('balto-panel').length, open: document.querySelector('balto-panel')?.shadowRoot ?? null, text: document.querySelector('balto-panel')?.textContent }))).toEqual({ hosts: 1, open: null, text: '' });
    // The token never reaches the page (AGENTS.md rule 20).
    expect(await tab.evaluate((token) => document.documentElement.outerHTML.includes(token) || JSON.stringify({ ...localStorage, ...sessionStorage }).includes(token), secret)).toBe(false);

    // Step 3: the author chooses Ana as sparring partner and saves.
    await panel.click('radio', 'Sparring');
    await shot(tab, info, 'x3-panel-1-who-reviews');
    await panel.click('button', 'Save review plan');
    await expect.poll(() => panel.text(), { timeout: 15_000 }).toContain('Plan: Sparring · Ana');

    // Steps 4 to 6, UC-24 A2: GitLab's own "Mark as ready". The extension reports what GitLab shows afterwards.
    await tab.getByRole('button', { name: 'Mark as ready' }).click();
    await expect.poll(() => panel.text(), { timeout: 30_000 }).not.toContain('Draft');
    // Balto names Ana at the worker's next run, with no five-minute wait; the panel asks again when the page is opened.
    await expect
      .poll(async () => {
        // In the emulator no scheduler starts the worker, so each look runs it once (as in assignment.spec.ts).
        await request.post('/api/dev/worker');
        await tab.reload();
        await tab.waitForTimeout(1500);
        return panel.has('button', 'Set Ana as reviewer in GitLab');
      }, { timeout: 60_000, intervals: [2000] })
      .toBe(true);
    expect(await panel.text()).toContain('Ana holds it');
    await shot(tab, info, 'x3-panel-2-set-reviewer');
    expect(gitlab.calls.every((c) => c.method === 'GET')).toBe(true);

    // Step 7: the one change to GitLab, after the click, as the author.
    await panel.click('button', 'Set Ana as reviewer in GitLab');
    await expect.poll(() => live.reviewers.map((r) => r.username), { timeout: 15_000 }).toEqual(['ana']);
    await expect.poll(() => panel.has('button', 'Set Ana as reviewer in GitLab'), { timeout: 45_000 }).toBe(false);
    expect(await panel.text()).toContain('Ana holds it');
    const writes = gitlab.calls.filter((c) => c.method !== 'GET');
    expect(writes).toEqual([{ method: 'PUT', path: `/api/v4/projects/${encodeURIComponent(gitlab.project)}/merge_requests/${IID}`, session: true, csrf: CSRF, body: JSON.stringify({ reviewer_ids: [501] }) }]);

    // The panel has no control that approves or merges (AGENTS.md rule 1).
    expect(await panel.has('button', 'Approve')).toBe(false);
    expect(await panel.has('button', 'Merge')).toBe(false);
  });

  test('UC-24 E1: signed out of GitLab, the extension says so and sends nothing', async ({ request }) => {
    const secret = await teamWithToken(request, gitlab.base, gitlab.project);
    const { popup, send } = await openPopup(context, worker);
    await send({ type: 'connect', token: secret });
    // The page is answered without GitLab's session cookie: this browser is signed out.
    const tab = await context.newPage();
    await tab.route(`${gitlab.base}/**`, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<title>GitLab</title>' }));
    await tab.goto(`${gitlab.base}/${gitlab.project}/-/merge_requests/${IID}`);
    await expect.poll(async () => (await send({ type: 'status' })).gitlab, { timeout: 15_000 }).toEqual({ kind: 'not_signed_in' });
    await popup.reload();
    await expect(popup.getByText('You are not signed in to GitLab.')).toBeVisible();
    const home = (await (await request.get('/api/app/home', { headers: { 'X-Balto-Client': 'web' } })).json()) as { open: unknown[] };
    expect(home.open).toEqual([]);
  });
});
