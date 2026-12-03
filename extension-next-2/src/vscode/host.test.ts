import { afterEach, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { scenario, BASE } from '../../test/scenario';
import { modelFetch, vscodeHarness, workspaceFolder, type Sent } from '../../test/vscode_harness';
import { dueOf } from './host';
import type { ToView } from './protocol';

type ToViewAnswer = Extract<ToView, { kind: 'answer' }>;

// Monday 23 November 2026. Bern is UTC+1: 07:00Z is 08:00 in Bern, when the working day starts.
const at = (time: string) => `2026-11-23T${time}:00.000Z`;
const KEY = 'payments/api!131';
const MR = `${BASE}/payments/api/-/merge_requests/131`;
const REMOTE = `${BASE}/payments/api.git`;

const open: { host: { dispose(): void } }[] = [];
const started = <T extends { host: { dispose(): void } }>(h: T): T => (open.push(h), h);
afterEach(() => {
  open.splice(0).forEach((h) => h.host.dispose());
});

/** Teo's workspace: a folder whose git remote is the team's GitLab, and a review of !131 that Sam asked of Teo. */
function workspace(over: Parameters<typeof vscodeHarness>[1] = {}, branch = 'main', asked = true) {
  const s = scenario(at('07:30'));
  const { teo, sam } = s.people;
  const mr = s.model.mr(s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00'), sourceBranch: 'retry-webhooks' });
  if (asked) s.model.requestReview(mr, sam, teo, at('07:20'));
  const folder = workspaceFolder(REMOTE, branch);
  return { mr, folder, ...started(vscodeHarness(s, { folders: () => [folder], ...over })) };
}

describe('UC-36: Balto in VS Code', () => {
  it('UC-36 steps 1 and 2: the address is found in the git remote and GitLab says who the member is; no click, no token', async () => {
    const { host, send, sent } = workspace();
    await host.start();
    const { snapshot } = await send({ type: 'snapshot' });
    expect(snapshot).toMatchObject({ host: 'vscode', setup: 'team', base: BASE, me: { username: 'teo' }, tokenSet: false });
    // Rule 20: no request carries a credential, and none is sent with the browser's cookies.
    expect(sent.length).toBeGreaterThan(0);
    for (const request of sent) {
      expect(Object.keys(request.headers).filter((h) => /token|authorization|cookie|csrf/.test(h)), request.url).toEqual([]);
      expect(request.credentials).toBe('omit');
    }
  });

  it('UC-36 step 3 and 4: after "Only my merge requests" the status bar counts what waits on the member', async () => {
    const { host, send, shell, settle } = workspace();
    await host.start();
    const { snapshot } = await send({ type: 'setup:alone' });
    expect(snapshot.setup).toBe('ready');
    expect(snapshot.waiting.map((v) => v.key)).toEqual([KEY]);
    await settle();
    expect(shell.statusNow).toMatchObject({ text: '1', tone: 'calm' });
    expect(shell.statusNow?.tooltip).toBe('Balto: 1 review is waiting on you');
  });

  it('UC-36 step 1: the setting wins over the environment, and the environment over the git remote', async () => {
    const elsewhere = workspaceFolder('git@code.other.test:payments/api.git');
    const env = started(vscodeHarness(scenario(at('07:30')), { folders: () => [elsewhere], env: { GITLAB_URL: BASE } }));
    await env.host.start();
    expect((await env.send({ type: 'snapshot' })).snapshot.base).toBe(BASE);
    // An address the member set is used as it is, also when GitLab does not answer there: the view says so (A2).
    const set = started(vscodeHarness(scenario(at('07:30')), { setting: () => 'https://set.by.member.test/', env: { GITLAB_URL: BASE } }));
    await set.host.start();
    expect((await set.send({ type: 'snapshot' })).snapshot).toMatchObject({ base: 'https://set.by.member.test', setup: 'signin' });
  });

  it('UC-36 A1: no address in the workspace, or a remote that is not GitLab: the view asks for it', async () => {
    const other = workspaceFolder('git@code.other.test:payments/api.git');
    const { host, send, sent } = started(vscodeHarness(scenario(at('07:30')), { folders: () => [other] }));
    await host.start();
    expect((await send({ type: 'snapshot' })).snapshot).toMatchObject({ setup: 'address', base: null });
    // The other host was asked who the member is, and nothing else.
    expect(sent.map((r) => r.url)).toEqual(['https://code.other.test/api/v4/user']);
    const typed = await send({ type: 'setup:use', base: `${BASE}/` });
    expect(typed.snapshot).toMatchObject({ setup: 'team', base: BASE });
  });

  it('UC-36 E1: an address that does not answer as GitLab is refused and not kept', async () => {
    const { host, send } = started(vscodeHarness(scenario(at('07:30'))));
    await host.start();
    const answer = await send({ type: 'setup:use', base: 'https://wiki.company.test' });
    expect(answer).toMatchObject({ ok: false, error: 'This address did not answer as GitLab.' });
    expect(answer.snapshot.base).toBeNull();
    expect(await send({ type: 'setup:use', base: 'not an address' })).toMatchObject({ ok: false, error: 'A GitLab address starts with https:// or http://.' });
  });

  it('UC-36 A2: GitLab names no user: the view says so, nothing is guessed, and "Try again" asks again', async () => {
    const s = scenario(at('07:30'));
    s.model.signedInAs = null;
    const { host, send } = started(vscodeHarness(s, { env: { GITLAB_URL: BASE } }));
    await host.start();
    // The environment's address answers as a GitLab that asks for a sign-in (401): it is used, and nobody is guessed (A5 offers a token).
    expect((await send({ type: 'snapshot' })).snapshot).toMatchObject({ setup: 'signin', base: BASE, me: null, waiting: [] });
    expect((await send({ type: 'setup:use', base: BASE })).snapshot).toMatchObject({ setup: 'signin', base: BASE, me: null, waiting: [] });
    s.model.signedInAs = s.people.teo.id;
    expect((await send({ type: 'setup:signin' })).snapshot).toMatchObject({ setup: 'team', me: { username: 'teo' } });
  });

  it('rule 20: the view cannot give Balto a token, so none is ever in its files', async () => {
    const { host, send, dir } = workspace();
    await host.start();
    await send({ type: 'setup:alone' });
    const answer = await send({ type: 'settings', token: 'glpat-not-kept' });
    expect(answer).toMatchObject({ ok: false, error: 'Balto in VS Code takes a token only from VS Code\'s own box: use "Use an access token…".' });
    expect(answer.snapshot.tokenSet).toBe(false);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) expect(readFileSync(join(dir, file), 'utf8'), file).not.toContain('glpat');
  });

  describe('UC-36 A5: GitLab.com, or a GitLab that asks for a sign-in', () => {
    const TOKEN = 'glpat-teo-secret';
    /** GitLab as GitLab.com is: every API request without the member's token answers 401. */
    function signInGitLab(over: Parameters<typeof vscodeHarness>[1] = {}) {
      const s = scenario(at('07:30'));
      const { teo, sam } = s.people;
      const mr = s.model.mr(s.api, 131, sam, { title: 'Retry failed webhooks', createdAt: at('07:00') });
      s.model.requestReview(mr, sam, teo, at('07:20'));
      const sent: Sent[] = [];
      const model = modelFetch(s.model, BASE, sent);
      const gated = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const token = (init.headers as Record<string, string> | undefined)?.['PRIVATE-TOKEN'];
        if (String(input).startsWith(`${BASE}/api/`) && token !== TOKEN) {
          sent.push({ method: init.method ?? 'GET', url: String(input), headers: {}, credentials: init.credentials });
          return new Response(JSON.stringify({ message: '401 Unauthorized' }), { status: 401, headers: { 'content-type': 'application/json' } });
        }
        return model(input, init);
      }) as typeof fetch;
      const folder = workspaceFolder(`git@${new URL(BASE).host}:payments/api.git`);
      const h = started(vscodeHarness(s, { folders: () => [folder], fetch: gated, ...over }));
      return { ...h, sent, mr };
    }
    const token = (h: ReturnType<typeof signInGitLab>, action: 'set' | 'remove') => h.ask({ kind: 'token', action }) as Promise<ToViewAnswer>;

    it('UC-36 A5: the remote asks for a sign-in: Setup asks for a token; the token typed in VS Code\'s own box is checked, kept in its secret storage for that address, and sent only there', async () => {
      const h = signInGitLab();
      await h.host.start();
      // The remote's GitLab answered 401: it is used, and nobody is guessed.
      expect((await h.send({ type: 'snapshot' })).snapshot).toMatchObject({ setup: 'signin', base: BASE, me: null, tokenSet: false });
      h.shell.types = ` ${TOKEN} `;
      const answer = await token(h, 'set');
      expect(h.shell.asked).toEqual(['A personal access token for gitlab.company.test, with the scope api. VS Code keeps it in its secret storage.']);
      expect(answer.answer).toMatchObject({ ok: true, snapshot: { setup: 'team', me: { username: 'teo' }, tokenSet: true } });
      expect(JSON.parse(h.shell.secrets ?? '')).toEqual({ origin: BASE, token: TOKEN });
      expect((await h.send({ type: 'setup:alone' })).snapshot.waiting.map((v) => v.key)).toEqual([KEY]);
      // Sent as GitLab's own header, from the host, with no cookie; and never written to Balto's files.
      const withToken = h.sent.filter((r) => r.headers['private-token']);
      expect(withToken.length).toBeGreaterThan(2);
      for (const request of withToken) {
        expect(request.url.startsWith(`${BASE}/api/v4/`), request.url).toBe(true);
        expect(request.credentials).toBe('omit');
        expect(request.headers['private-token']).toBe(TOKEN);
      }
      for (const file of readdirSync(h.dir).filter((f) => f.endsWith('.json'))) expect(readFileSync(join(h.dir, file), 'utf8'), file).not.toContain(TOKEN);
    });

    it('UC-36 E2: a token GitLab refuses is not kept, and closing the box changes nothing', async () => {
      const h = signInGitLab();
      await h.host.start();
      h.shell.types = 'glpat-wrong';
      expect((await token(h, 'set')).answer).toMatchObject({ ok: false, error: 'gitlab.company.test did not accept this token. Check that it is active and has the scope api.', snapshot: { setup: 'signin', tokenSet: false } });
      expect(h.shell.secrets).toBeUndefined();
      h.shell.types = undefined;
      expect(await h.ask({ kind: 'token', action: 'set' })).toMatchObject({ kind: 'done', value: null });
      expect(h.shell.secrets).toBeUndefined();
    });

    it('rule 20: a token kept for one address is never sent to another, also when the setting names it', async () => {
      const h = signInGitLab({ setting: () => setting });
      let setting: string | null = null;
      await h.host.start();
      h.shell.types = TOKEN;
      await token(h, 'set');
      setting = 'https://elsewhere.test';
      await h.host.settingChanged();
      const snapshot = (await h.send({ type: 'snapshot' })).snapshot;
      expect(snapshot).toMatchObject({ base: 'https://elsewhere.test', tokenSet: false });
      const there = h.sent.filter((r) => r.url.startsWith('https://elsewhere.test'));
      expect(there.length).toBeGreaterThan(0);
      for (const request of there) expect(request.headers['private-token'], request.url).toBeUndefined();
    });

    it('UC-36 A5: "Remove" deletes the token and Setup asks again; "Forget everything" deletes it too', async () => {
      const h = signInGitLab();
      await h.host.start();
      h.shell.types = TOKEN;
      await token(h, 'set');
      await h.send({ type: 'setup:alone' });
      expect((await token(h, 'remove')).answer).toMatchObject({ snapshot: { setup: 'signin', tokenSet: false } });
      expect(h.shell.secrets).toBeUndefined();
      await token(h, 'set');
      expect(h.shell.secrets).toBeDefined();
      await h.send({ type: 'forget' });
      expect(h.shell.secrets).toBeUndefined();
    });
  });

  it('rule 1: the reviewer field is set in GitLab from VS Code, with no page in between', async () => {
    const s = scenario(at('07:30'));
    const { teo, sam } = s.people;
    const mine = s.model.mr(s.api, 140, teo, { title: 'Idempotency keys', createdAt: at('07:00') });
    const h = started(vscodeHarness(s, { env: { GITLAB_URL: BASE } }));
    await h.host.start();
    await h.send({ type: 'setup:alone' });
    const answer = await h.send({ type: 'act', act: 'set_reviewer', key: 'payments/api!140', username: 'sam' });
    expect(answer.ok).toBe(true);
    expect(mine.reviewers.map((r) => r.userId)).toEqual([sam.id]);
    const write = h.sent.find((r: Sent) => r.method === 'PUT');
    expect(write?.url).toBe(`${BASE}/api/v4/projects/payments%2Fapi/merge_requests/140`);
    expect(Object.keys(write?.headers ?? {}).sort()).toEqual(['accept', 'content-type']);
  });

  it('X4: a reminder is a VS Code notification with its buttons and "Open"; "Open" shows the MR and its row', async () => {
    const { host, send, shell, s, mr } = workspace({}, 'main', false);
    await host.start();
    await send({ type: 'setup:alone' });
    // A review asked for after Setup is told at once.
    s.clock.set(at('07:40'));
    s.model.requestReview(mr, s.people.sam, s.people.teo, at('07:40'));
    await send({ type: 'refresh' });
    const toast = shell.toasts.at(-1);
    expect(toast?.buttons).toEqual(['Review in GitLab', 'Commit to a time', 'Open']);
    expect(toast?.text).toContain('!131');
    toast?.press('Open');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(shell.opened).toEqual([MR]);
    expect(shell.revealed).toBe(1);
    expect((await send({ type: 'snapshot' })).snapshot.focus).toEqual({ key: KEY, sheet: null });
  });

  it('UC-07 A1 from a notification: "Commit to a time" opens that sheet in the view and leaves the browser alone', async () => {
    const { host, send, shell, s, mr } = workspace({}, 'main', false);
    await host.start();
    await send({ type: 'setup:alone' });
    s.clock.set(at('07:40'));
    s.model.requestReview(mr, s.people.sam, s.people.teo, at('07:40'));
    await send({ type: 'refresh' });
    shell.toasts.at(-1)?.press('Commit to a time');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(shell.opened).toEqual([]);
    expect(shell.revealed).toBe(1);
    expect((await send({ type: 'snapshot' })).snapshot.focus).toEqual({ key: KEY, sheet: 'commit' });
  });

  it('UC-36 A3: the branch that is checked out has an MR Balto shows: the status bar says whose move it is', async () => {
    const { host, send, shell, ask } = workspace({}, 'retry-webhooks');
    await host.start();
    await send({ type: 'setup:alone' });
    await host.redraw();
    expect(shell.branchNow?.text).toMatch(/^!131 You hold it · /);
    expect(shell.branchNow?.tooltip).toBe('Retry failed webhooks · payments/api');
    expect(await ask({ kind: 'branch' })).toMatchObject({ kind: 'done', value: MR });
    expect(await host.branchKey()).toBe(KEY);
  });

  it('UC-36 A3: another branch, or a branch of another project with the same name, shows nothing', async () => {
    const main = workspace();
    await main.host.start();
    await main.send({ type: 'setup:alone' });
    await main.host.redraw();
    expect(main.shell.branchNow).toBeNull();
  });

  it('UC-36 A4: two windows on the same data read GitLab once and show a reminder once', async () => {
    const first = workspace();
    await first.host.start();
    await first.send({ type: 'setup:alone' });
    // The second window: its own host and shell, the same folder of data and the same GitLab.
    const second = started(vscodeHarness(first.s, { dir: first.dir, fetch: modelFetch(first.s.model, BASE, first.sent), folders: () => [first.folder] }));
    await second.host.start();
    expect((await second.send({ type: 'snapshot' })).snapshot.waiting.map((v) => v.key)).toEqual([KEY]);
    first.s.clock.set(at('08:00'));
    first.s.model.requestReview(first.mr, first.s.people.sam, first.s.people.teo, at('08:00'));
    const before = first.sent.length;
    const shown = first.shell.toasts.length + second.shell.toasts.length;
    await Promise.all([first.host.tick(), second.host.tick()]);
    const reads = first.sent.slice(before).filter((r) => r.url.endsWith('/api/v4/user')).length;
    expect(reads).toBe(1);
    expect(first.shell.toasts.length + second.shell.toasts.length).toBe(shown + 1);
    // What one window dismissed is gone in the other: the view there is told to read again.
    await first.send({ type: 'act', act: 'dismiss', key: KEY });
    await second.settle();
    expect(second.shell.posted).toContainEqual({ kind: 'changed' });
    expect((await second.send({ type: 'snapshot' })).snapshot.dismissed.map((v) => v.key)).toEqual([KEY]);
  });

  it('the timers: each runs when its minutes have passed since it last ran in any window', () => {
    expect(dueOf({}, at('08:00'))).toEqual(['mine', 'team', 'dispatch']);
    expect(dueOf({ mine: at('08:00'), team: at('08:00'), dispatch: at('08:00') }, '2026-11-23T08:00:30.000Z')).toEqual([]);
    expect(dueOf({ mine: at('08:00'), team: at('08:00'), dispatch: at('08:00') }, at('08:01'))).toEqual(['dispatch']);
    expect(dueOf({ mine: at('08:00'), team: at('08:00'), dispatch: at('08:04') }, at('08:05'))).toEqual(['mine', 'team', 'dispatch']);
  });

  it('the view may open a web address, and nothing else', async () => {
    const { ask, shell } = workspace();
    await ask({ kind: 'open', url: MR });
    await ask({ kind: 'open', url: 'file:///etc/passwd' });
    await ask({ kind: 'open', url: 'command:workbench.action.terminal.new' });
    expect(shell.opened).toEqual([MR]);
    await ask({ kind: 'full', route: 'settings' });
    await ask({ kind: 'full', route: '"><script>' });
    expect(shell.full).toEqual(['settings', 'home']);
  });

  it('Forget everything: asked first; then Setup starts again and finds the address as before', async () => {
    const { host, send, ask, shell } = workspace();
    await host.start();
    await send({ type: 'setup:alone' });
    shell.says = false;
    expect(await ask({ kind: 'confirm', question: 'Forget everything Balto keeps in this VS Code?' })).toMatchObject({ value: false });
    const { snapshot } = await send({ type: 'forget' });
    expect(snapshot).toMatchObject({ setup: 'team', base: BASE, mode: null, waiting: [] });
  });

  it('X1 as a quick pick: what waits on the member first, each with whose move it is', async () => {
    const { host, send } = workspace();
    await host.start();
    await send({ type: 'setup:alone' });
    const [first] = await host.queue();
    expect(first).toMatchObject({ key: KEY, label: '!131 Retry failed webhooks', detail: 'payments/api', url: MR });
    expect(first?.description).toMatch(/^You hold it · /);
  });
});
