export const PANEL_SCRIPT = 'balto-panel';
export async function syncPanelScript(chrome, status) {
    const base = status.connection?.gitlabUrl ?? null;
    const pattern = base ? `${base}/*` : null;
    const wanted = pattern !== null && (await chrome.permissions.contains({ origins: [pattern] })) ? pattern : null;
    const current = (await chrome.scripting.getRegisteredContentScripts()).find((s) => s.id === PANEL_SCRIPT);
    const now = current ? (current.matches ?? []).join(' ') : null;
    if (now === wanted)
        return;
    if (current)
        await chrome.scripting.unregisterContentScripts({ ids: [PANEL_SCRIPT] });
    if (wanted !== null) {
        await chrome.scripting.registerContentScripts([{ id: PANEL_SCRIPT, js: ['content/panel.js'], matches: [wanted], runAt: 'document_idle', persistAcrossSessions: true }]);
    }
}
