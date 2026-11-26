import { describe, expect, it } from 'vitest';
import { GITLAB } from '../../../test/observation.js';
import type { Status } from '../status.js';
import { PANEL_SCRIPT, syncPanelScript, type ScriptingApi } from './registration.js';

const CONNECTED: Status = {
  connection: { memberFirstName: 'Teo', teamName: 'Payments', isAdmin: false, gitlabUrl: GITLAB, jiraUrl: null, projectPaths: ['payments/api'] },
  problem: null,
  lastSync: null,
};

function fakeChrome(allowed: string[] = [`${GITLAB}/*`]) {
  const scripts = new Map<string, { id: string; js: string[]; matches: string[]; runAt: string; persistAcrossSessions: boolean }>();
  const log: string[] = [];
  const scripting: ScriptingApi = {
    getRegisteredContentScripts: async () => [...scripts.values()],
    registerContentScripts: async (list) => void list.forEach((s) => (log.push(`register ${s.matches.join(',')}`), scripts.set(s.id, s))),
    unregisterContentScripts: async ({ ids }) => void ids.forEach((id) => (log.push(`unregister ${id}`), scripts.delete(id))),
  };
  return { scripting, permissions: { contains: async ({ origins }: { origins: string[] }) => origins.every((o) => allowed.includes(o)) }, scripts, log };
}

describe('T1.14: where the panel\'s content script runs', () => {
  it('UC-01 A2: it is registered for the team\'s GitLab address, once the member allowed Balto there', async () => {
    const chrome = fakeChrome();
    await syncPanelScript(chrome, CONNECTED);
    expect([...chrome.scripts.values()]).toEqual([{ id: PANEL_SCRIPT, js: ['content/panel.js'], matches: [`${GITLAB}/*`], runAt: 'document_idle', persistAcrossSessions: true }]);
    await syncPanelScript(chrome, CONNECTED);
    expect(chrome.log).toEqual([`register ${GITLAB}/*`]);
  });

  it('UC-01 A2, UC-24 E5: without the member\'s permission, without an address or without a connection it runs nowhere', async () => {
    const refused = fakeChrome([]);
    await syncPanelScript(refused, CONNECTED);
    const noAddress = fakeChrome();
    await syncPanelScript(noAddress, { ...CONNECTED, connection: { ...CONNECTED.connection!, gitlabUrl: null } });
    const off = fakeChrome();
    await syncPanelScript(off, { connection: null, problem: null, lastSync: null });
    expect([refused.scripts.size, noAddress.scripts.size, off.scripts.size]).toEqual([0, 0, 0]);
  });

  it('UC-01 A6: a changed address moves it, and disconnecting removes it', async () => {
    const chrome = fakeChrome([`${GITLAB}/*`, 'https://git.new.test/gitlab/*']);
    await syncPanelScript(chrome, CONNECTED);
    await syncPanelScript(chrome, { ...CONNECTED, connection: { ...CONNECTED.connection!, gitlabUrl: 'https://git.new.test/gitlab' } });
    expect([...chrome.scripts.values()].map((s) => s.matches)).toEqual([['https://git.new.test/gitlab/*']]);
    await syncPanelScript(chrome, { connection: null, problem: null, lastSync: null });
    expect(chrome.scripts.size).toBe(0);
  });
});
