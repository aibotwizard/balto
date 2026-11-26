// Where the panel's content script runs: on the team's GitLab address and nowhere else. The
// manifest names no address (AGENTS.md rule 21); the script is registered at run time, once the
// team's address is known and the member allowed Balto there (UC-01 A2).
import type { Status } from '../status.js';

export const PANEL_SCRIPT = 'balto-panel';

export type RegisteredScript = { id: string; js?: string[]; matches?: string[]; runAt?: string; persistAcrossSessions?: boolean };
export type ScriptingApi = {
  getRegisteredContentScripts(): Promise<RegisteredScript[]>;
  registerContentScripts(scripts: { id: string; js: string[]; matches: string[]; runAt: 'document_idle'; persistAcrossSessions: boolean }[]): Promise<void>;
  unregisterContentScripts(filter: { ids: string[] }): Promise<void>;
};
type Chrome = { scripting: ScriptingApi; permissions: { contains(permissions: { origins: string[] }): Promise<boolean> } };

export async function syncPanelScript(chrome: Chrome, status: Status): Promise<void> {
  const base = status.connection?.gitlabUrl ?? null;
  const pattern = base ? `${base}/*` : null;
  const wanted = pattern !== null && (await chrome.permissions.contains({ origins: [pattern] })) ? pattern : null;
  const current = (await chrome.scripting.getRegisteredContentScripts()).find((s) => s.id === PANEL_SCRIPT);
  const now = current ? (current.matches ?? []).join(' ') : null;
  if (now === wanted) return;
  if (current) await chrome.scripting.unregisterContentScripts({ ids: [PANEL_SCRIPT] });
  if (wanted !== null) {
    await chrome.scripting.registerContentScripts([{ id: PANEL_SCRIPT, js: ['content/panel.js'], matches: [wanted], runAt: 'document_idle', persistAcrossSessions: true }]);
  }
}
