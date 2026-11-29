// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { Status } from '../background/status.js';
import { renderPopup, syncedAgo } from './view.js';

const now = new Date('2026-11-23T09:00:00.000Z');
const connected: Status = {
  baltoUrl: 'https://balto.test',
  connection: { memberFirstName: 'Teo', teamName: 'Payments', isAdmin: true, gitlabUrl: 'https://gitlab.company.test', jiraUrl: null, projectPaths: ['payments/api', 'payments/web'] },
  problem: null,
  lastSync: { at: '2026-11-23T08:48:00.000Z', count: 12 },
};

type Context = Parameters<typeof renderPopup>[2];

type Actions = Parameters<typeof renderPopup>[3];

function render(status: Status, connect = vi.fn(), context: Partial<Context> = {}, over: Partial<Pick<Actions, 'requestAccess' | 'setAddress' | 'disconnect'>> = {}) {
  const root = document.createElement('main');
  document.body.replaceChildren(root);
  const openBalto = vi.fn();
  const requestAccess = over.requestAccess ?? vi.fn<Actions['requestAccess']>().mockResolvedValue(true);
  const setAddress = over.setAddress ?? vi.fn<Actions['setAddress']>();
  const openGitLab = vi.fn();
  const setBackgroundRefresh = vi.fn<Actions['setBackgroundRefresh']>().mockImplementation(async (on) => ({ ...status, backgroundRefresh: on }));
  const importHistory = vi.fn<Actions['importHistory']>().mockImplementation(async (projectPath) => ({ ...status, history: [{ projectPath, read: 0, total: null, done: false, stopped: null }] }));
  const disconnect = over.disconnect ?? vi.fn<Actions['disconnect']>().mockResolvedValue({ connection: null, problem: null, lastSync: null, ...(status.baltoUrl ? { baltoUrl: status.baltoUrl } : {}) });
  renderPopup(root, status, { now, page: null, access: { gitlab: true, jira: null }, ...context }, { connect, openBalto, requestAccess, setAddress, openGitLab, setBackgroundRefresh, importHistory, disconnect });
  return { root, openBalto, connect, requestAccess, setAddress, openGitLab, setBackgroundRefresh, importHistory, disconnect };
}

const click = (root: HTMLElement, label: string) => {
  const b = [...root.querySelectorAll('button')].find((x) => x.textContent === label);
  if (!b) throw new Error(`No button "${label}" in: ${root.textContent}`);
  b.click();
};

const serverField = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[name=server]')!;
const tokenField = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[name=token]')!;
const submit = (root: HTMLElement) => root.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
const notConnected: Status = { connection: null, problem: null, lastSync: null };

const gitlabPage = { kind: 'detected', detected: { kind: 'gitlab', base: 'https://gitlab.company.test', version: null, projectPath: 'payments/api', pageType: 'projects:merge_requests:index' } } as const;
const noAddress: Status = { ...connected, connection: { ...connected.connection!, gitlabUrl: null } };

describe('T0.21 AC4: the popup (X1)', () => {
  it('UC-23 step 4, UC-24 step 5: shows "Connected as" and the last sync', () => {
    const { root } = render(connected);
    expect(root.textContent).toContain('Connected as Teo · Payments');
    expect(root.textContent).toContain('Synced 12 MRs, 12 min ago');
    expect(root.textContent).toContain('payments/web');
  });

  it('X1: not connected offers the token field, masked', () => {
    const { root } = render({ connection: null, problem: null, lastSync: null });
    expect(root.textContent).toContain('This browser is not connected');
    expect(tokenField(root).type).toBe('password');
  });

  it('UC-23 E1: after a refused token it shows Reconnect, on the member\'s Balto', () => {
    const { root, openBalto } = render({ ...connected, problem: { kind: 'token_refused' } });
    expect(root.textContent).toContain('Your token expired or was revoked.');
    const button = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Reconnect');
    button?.click();
    expect(openBalto).toHaveBeenCalledWith('https://balto.test/settings/tokens');
  });

  it('UC-23 E2: a token Balto does not accept is said under the field, and the field is cleared', async () => {
    const connect = vi.fn().mockResolvedValue({ ok: false, message: 'Balto does not accept this token.' });
    const { root } = render({ connection: null, problem: null, lastSync: null }, connect);
    serverField(root).value = 'https://balto.test';
    const input = tokenField(root);
    input.value = 'balto_wrongwrongwrongwrong';
    submit(root);
    expect(input.value).toBe('');
    await vi.waitFor(() => expect(root.querySelector('[role=alert]')?.textContent).toBe('Balto does not accept this token.'));
  });

  it('UC-01: says when the team has no GitLab address yet', () => {
    const { root } = render(noAddress, vi.fn(), { page: { kind: 'neither' } });
    expect(root.textContent).toContain('Your team has not set its GitLab address yet.');
    expect(root.textContent).toContain('This page is not GitLab.');
  });

  it('shows dates older than a day in Bern time', () => {
    // 23:30Z on 30 Nov is 1 Dec in Bern.
    expect(syncedAgo('2026-11-30T23:30:00.000Z', new Date('2026-12-03T09:00:00.000Z'))).toMatch(/1.*Dec|Dec.*1/);
  });
});

describe('T0.22: address setup in the popup (X2)', () => {
  it('UC-01 E2: on a browser page it says Chrome does not let it read the page', () => {
    const { root } = render(noAddress, vi.fn(), { page: { kind: 'restricted' } });
    expect(root.textContent).toContain('Chrome does not let extensions read this page.');
  });

  it('UC-01 steps 1 to 5: takes the address from the page, asks Chrome for exactly it, then saves it', async () => {
    const saved: Status = { ...connected };
    const setAddress = vi.fn<Actions['setAddress']>().mockResolvedValue({ ok: true, outcome: 'saved', status: saved });
    const { root, requestAccess } = render(noAddress, vi.fn(), { page: gitlabPage, access: { gitlab: null, jira: null } }, { setAddress });
    click(root, 'Take from current page');
    expect(root.textContent).toContain("Use this as your team's GitLab?");
    expect(root.textContent).toContain('https://gitlab.company.test');
    expect(root.textContent).toContain('Everyone in Payments will be asked to allow Balto on this address.');
    click(root, 'Use this address');
    expect(requestAccess).toHaveBeenCalledWith('https://gitlab.company.test');
    await vi.waitFor(() => expect(setAddress).toHaveBeenCalledWith('gitlab', 'https://gitlab.company.test', false));
    await vi.waitFor(() => expect(root.textContent).toContain('Connected as Teo'));
    expect(root.textContent).not.toContain('Take from current page');
  });

  it('UC-01 E3: when the member refuses Chrome\'s question, nothing is saved and it says how to turn it on', async () => {
    const requestAccess = vi.fn<Actions['requestAccess']>().mockResolvedValue(false);
    const { root, setAddress } = render(noAddress, vi.fn(), { page: gitlabPage }, { requestAccess });
    click(root, 'Take from current page');
    click(root, 'Use this address');
    await vi.waitFor(() => expect(root.textContent).toContain('Balto is off for this address.'));
    expect(setAddress).not.toHaveBeenCalled();
  });

  it('UC-01 A3: a member\'s address is sent to the admins as a proposal', async () => {
    const setAddress = vi.fn<Actions['setAddress']>().mockResolvedValue({ ok: true, outcome: 'proposed', status: noAddress });
    const { root } = render(noAddress, vi.fn(), { page: gitlabPage }, { setAddress });
    click(root, 'Take from current page');
    click(root, 'Use this address');
    await vi.waitFor(() => expect(root.textContent).toContain('Sent to your admins.'));
  });

  it('UC-01 A2: a member whose team set the address allows it with one click', async () => {
    const { root, requestAccess } = render(connected, vi.fn(), { access: { gitlab: false, jira: null } });
    expect(root.textContent).toContain('Allow Balto on https://gitlab.company.test?');
    click(root, 'Allow');
    expect(requestAccess).toHaveBeenCalledWith('https://gitlab.company.test');
    await vi.waitFor(() => expect(root.textContent).not.toContain('Allow Balto on'));
  });

  it('UC-01 step 6: on a Jira page, offers to set the Jira address', () => {
    const jira = { kind: 'detected', detected: { kind: 'jira', base: 'https://jira.company.test', version: '11.3.12', projectPath: null, pageType: null } } as const;
    const { root } = render(connected, vi.fn(), { page: jira });
    expect(root.textContent).toContain('Your team has not set its Jira address yet.');
    click(root, 'Take from current page');
    expect(root.textContent).toContain('This page says it is Jira 11.3.12.');
  });

  it('UC-24 E5: a GitLab page on another address is not read', () => {
    const other = { kind: 'detected', detected: { ...gitlabPage.detected, base: 'https://gitlab.other.test' } } as const;
    const { root } = render(connected, vi.fn(), { page: other });
    expect(root.textContent).toContain('This page: nothing is read here.');
  });
});

describe('T0.24: sync, background refresh and history in the popup (X1)', () => {
  it('UC-24 E3: Balto out of reach says how many MRs are kept, and for how long', () => {
    const { root } = render({ ...connected, problem: { kind: 'unreachable', since: '2026-11-23T08:00:00.000Z' }, queued: 7 });
    expect(root.textContent).toContain('Balto cannot be reached.');
    expect(root.textContent).toContain('Keeping the latest state of 7 MRs for up to 24 hours.');
  });

  it('UC-24 E1: not signed in to GitLab, with a button that opens the team\'s GitLab', () => {
    const { root, openGitLab } = render({ ...connected, gitlab: { kind: 'not_signed_in' } });
    expect(root.textContent).toContain('You are not signed in to GitLab.');
    expect(root.textContent).toContain('Balto cannot read your MRs and sends nothing.');
    click(root, 'Open GitLab');
    expect(openGitLab).toHaveBeenCalledWith('https://gitlab.company.test');
  });

  it('UC-24 E2: reader out of date names the GitLab version and says nothing is guessed', () => {
    const { root } = render({ ...connected, gitlab: { kind: 'reader_out_of_date', detail: 'Cannot find the pipeline.', gitlabVersion: '19.6.0' } });
    expect(root.textContent).toContain('Balto cannot read GitLab 19.6.0 yet.');
    expect(root.textContent).toContain('nothing is guessed. Your admins were told.');
  });

  it('UC-24 E6: while a large project is read it says how far, not "Synced"', () => {
    const { root } = render({ ...connected, reading: { projectPath: 'payments/api', read: 240, total: 610 } });
    expect(root.textContent).toContain('Reading 240 of 610 open MRs…');
    expect(root.textContent).not.toContain('Synced');
  });

  it('UC-24 A5: background refresh is on unless switched off, and the switch tells the background', async () => {
    const { root, setBackgroundRefresh } = render(connected);
    const box = root.querySelector<HTMLInputElement>('input[role="switch"]');
    expect(box?.checked).toBe(true);
    expect(root.textContent).toContain('Refresh in the background');
    box!.click();
    expect(setBackgroundRefresh).toHaveBeenCalledWith(false);
    await vi.waitFor(() => expect(root.querySelector<HTMLInputElement>('input[role="switch"]')?.checked).toBe(false));
  });

  it('UC-01 step 8, A5: any member can start the history import of a tracked project', async () => {
    const { root, importHistory } = render(connected);
    expect(root.querySelectorAll('ul.history li')).toHaveLength(2);
    click(root, 'Import history');
    expect(importHistory).toHaveBeenCalledWith('payments/api');
    await vi.waitFor(() => expect(root.textContent).toContain('importing, 0 read'));
  });

  it('UC-01 E7: the progress is a bar with its count written out, and why it paused', () => {
    const { root } = render({ ...connected, history: [
      { projectPath: 'payments/api', read: 120, total: 300, done: false, stopped: 'GitLab is slow or out of reach. Continuing later.' },
      { projectPath: 'payments/web', read: 80, total: 80, done: true, stopped: null },
    ] });
    expect(root.textContent).toContain('payments/api · importing, 120 of 300');
    expect(root.querySelector('progress')?.getAttribute('aria-label')).toBe('History of payments/api: 120 of 300');
    expect(root.textContent).toContain('GitLab is slow or out of reach. Continuing later.');
    expect(root.textContent).toContain('payments/web · imported 80 MRs');
  });

  it('UC-01 E2: the import is not offered before Chrome allows Balto on the GitLab address', () => {
    const { root } = render(connected, vi.fn(), { access: { gitlab: false, jira: null } });
    expect(root.querySelector('ul.history')).toBeNull();
  });
});

describe('ROADMAP R13: Balto\'s address in the popup', () => {
  it('UC-23 step 3: asks for Balto\'s address next to the token, offering the one set before', () => {
    const { root } = render({ ...notConnected, baltoUrl: 'https://balto.company.internal' });
    expect(root.textContent).toContain("Balto's address");
    expect(serverField(root).value).toBe('https://balto.company.internal');
    expect(serverField(root).placeholder).toBe('https://balto.company.internal');
    expect(render(notConnected).root.querySelector<HTMLInputElement>('input[name=server]')!.value).toBe('');
  });

  it('UC-23 step 4: tidies the address, asks Chrome for exactly it during the click, then connects', async () => {
    const connect = vi.fn().mockResolvedValue({ ok: true, status: connected });
    const { root, requestAccess } = render(notConnected, connect);
    serverField(root).value = ' Balto.Company.Internal/tools/balto/ ';
    tokenField(root).value = 'balto_0123456789abcdefghij';
    submit(root);
    expect(requestAccess).toHaveBeenCalledWith('https://balto.company.internal/tools/balto');
    expect(tokenField(root).value).toBe('');
    await vi.waitFor(() => expect(connect).toHaveBeenCalledWith('https://balto.company.internal/tools/balto', 'balto_0123456789abcdefghij', false));
    await vi.waitFor(() => expect(root.textContent).toContain('Connected as Teo'));
  });

  it('a malformed address is said under the field; nothing is asked and the token stays', () => {
    const connect = vi.fn();
    const { root, requestAccess } = render(notConnected, connect);
    serverField(root).value = 'https://balto.test/queue?x=1';
    tokenField(root).value = 'balto_0123456789abcdefghij';
    submit(root);
    expect(root.querySelector('[role=alert]')?.textContent).toContain('without a page');
    expect(tokenField(root).value).toBe('balto_0123456789abcdefghij');
    expect(requestAccess).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('UC-01 E4 for Balto: an http:// address needs "Use it anyway" before anything is asked', async () => {
    const connect = vi.fn().mockResolvedValue({ ok: true, status: connected });
    const { root, requestAccess } = render(notConnected, connect);
    serverField(root).value = 'http://balto.lan';
    tokenField(root).value = 'balto_0123456789abcdefghij';
    submit(root);
    expect(root.textContent).toContain('This address is not protected.');
    expect(requestAccess).not.toHaveBeenCalled();
    click(root, 'Use it anyway');
    expect(requestAccess).toHaveBeenCalledWith('http://balto.lan');
    await vi.waitFor(() => expect(connect).toHaveBeenCalledWith('http://balto.lan', 'balto_0123456789abcdefghij', true));
  });

  it('a Balto on this computer over http needs no warning', async () => {
    const connect = vi.fn().mockResolvedValue({ ok: true, status: connected });
    const { root } = render(notConnected, connect);
    serverField(root).value = 'http://127.0.0.1:5005';
    tokenField(root).value = 'balto_0123456789abcdefghij';
    submit(root);
    await vi.waitFor(() => expect(connect).toHaveBeenCalledWith('http://127.0.0.1:5005', 'balto_0123456789abcdefghij', false));
  });

  it('UC-01 E3 for Balto: when the member refuses Chrome\'s question, the token is not sent', async () => {
    const connect = vi.fn();
    const requestAccess = vi.fn<Actions['requestAccess']>().mockResolvedValue(false);
    const { root } = render(notConnected, connect, {}, { requestAccess });
    serverField(root).value = 'https://balto.test';
    tokenField(root).value = 'balto_0123456789abcdefghij';
    submit(root);
    await vi.waitFor(() => expect(root.textContent).toContain('Balto is off for this address.'));
    expect(connect).not.toHaveBeenCalled();
  });

  it('"Open" goes to the member\'s Balto, and the address is shown with the connection', () => {
    const { root, openBalto } = render(connected);
    expect(root.textContent).toContain('https://balto.test');
    click(root, 'Open ↗');
    expect(openBalto).toHaveBeenCalledWith('https://balto.test/');
  });

  it('without an address there is no link to Balto, only the setup', () => {
    const { root } = render({ ...connected, baltoUrl: null });
    expect(root.textContent).toContain('This browser is not connected');
    expect([...root.querySelectorAll('button')].map((b) => b.textContent)).not.toContain('Open ↗');
  });

  it('UC-01 A2 for Balto: when Chrome no longer allows the server, the popup asks again', async () => {
    const { root, requestAccess } = render(connected, vi.fn(), { access: { gitlab: true, jira: null, balto: false } });
    expect(root.textContent).toContain('Allow Balto on https://balto.test?');
    click(root, 'Allow');
    expect(requestAccess).toHaveBeenCalledWith('https://balto.test');
    await vi.waitFor(() => expect(root.textContent).not.toContain('Allow Balto on https://balto.test?'));
  });

  it('UC-23: a connected browser can change its Balto server; the address it used is offered again', async () => {
    const { root, disconnect } = render(connected);
    click(root, 'Change server');
    expect(disconnect).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(root.textContent).toContain('This browser is not connected'));
    expect(serverField(root).value).toBe('https://balto.test');
    expect(tokenField(root).value).toBe('');
  });

  it('the setup says where Balto\'s address comes from', () => {
    const { root } = render(notConnected);
    expect(root.textContent).toContain('The address you open Balto at in your browser.');
  });
});
