import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeShell } from '../../test/vscode_harness';
import { applyBadge } from '../engine/badge';
import { COLOURS } from '../engine/badge';
import { createFileStore } from './file_store';
import { createPlatform, OPEN } from './platform';

function platform() {
  const shell = fakeShell();
  const store = createFileStore(mkdtempSync(join(tmpdir(), 'balto-platform-')));
  const chrome = createPlatform({ shell, store });
  const clicks: string[] = [];
  chrome.notifications.onClicked.addListener((id) => void clicks.push(`body ${id}`));
  chrome.notifications.onButtonClicked.addListener((id, button) => void clicks.push(`button ${button} ${id}`));
  return { shell, chrome, clicks, store };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
const note = { type: 'basic' as const, iconUrl: '', title: '!131 Retry failed webhooks', message: 'Sam asked for your review', buttons: [{ title: 'Review in GitLab' }, { title: 'Commit to a time' }] };

describe('The engine\'s port over VS Code (vscode.md, sections 3 and 7)', () => {
  it('X4: a notification is one VS Code notification: its words in one line, its buttons, and "Open"', async () => {
    const { shell, chrome, clicks, store } = platform();
    await chrome.notifications.create('balto|a', note);
    expect(shell.toasts).toMatchObject([{ urgent: false, text: '!131 Retry failed webhooks · Sam asked for your review', buttons: ['Review in GitLab', 'Commit to a time', OPEN] }]);
    shell.toasts[0]?.press('Commit to a time');
    await tick();
    expect(clicks).toEqual(['button 1 balto|a']);
    await chrome.notifications.create('balto|b', { ...note, priority: 2, buttons: [] });
    expect(shell.toasts[1]).toMatchObject({ urgent: true, buttons: [OPEN] });
    shell.toasts[1]?.press(OPEN);
    await tick();
    expect(clicks).toEqual(['button 1 balto|a', 'body balto|b']);
    store.dispose();
  });

  it('X4: closing a notification does nothing; a button of one that was replaced or withdrawn opens the MR, and does no more', async () => {
    const { shell, chrome, clicks, store } = platform();
    await chrome.notifications.create('balto|a', note);
    shell.toasts[0]?.press(undefined);
    await tick();
    expect(clicks).toEqual([]);
    await chrome.notifications.create('balto|a', note);
    await chrome.notifications.clear('balto|a');
    await chrome.notifications.create('balto|a', { ...note, buttons: [{ title: 'Reassign to Ana' }] });
    // The older one is still on the screen in VS Code: its "Commit to a time" is no longer what the MR offers.
    shell.toasts[1]?.press('Commit to a time');
    await tick();
    expect(clicks).toEqual(['body balto|a']);
    shell.toasts[2]?.press('Reassign to Ana');
    await tick();
    expect(clicks).toEqual(['body balto|a', 'button 0 balto|a']);
    store.dispose();
  });

  it('X0: the number, its colour and its words reach the status bar together', async () => {
    const { shell, chrome, store } = platform();
    await applyBadge(chrome, { text: '3', colour: COLOURS.late, title: 'Balto: 3 waiting, 1 past its target', level: 'late', glow: true });
    expect(shell.statusNow).toBeNull();
    await tick();
    expect(shell.statusNow).toEqual({ text: '3', tooltip: 'Balto: 3 waiting, 1 past its target', tone: 'late' });
    await applyBadge(chrome, { text: '', colour: COLOURS.primary, title: 'Balto: nothing is waiting on you', level: 'none', glow: false });
    await tick();
    expect(shell.statusNow).toEqual({ text: '', tooltip: 'Balto: nothing is waiting on you', tone: 'calm' });
    store.dispose();
  });

  it('what only Chrome has does nothing: no permission is asked, no page script, no tab; a link opens in the browser', async () => {
    const { shell, chrome, store } = platform();
    expect(await chrome.permissions.contains({ origins: ['https://code.company.test/*'] })).toBe(true);
    expect(await chrome.notifications.getPermissionLevel()).toBe('granted');
    expect(await chrome.tabs.query({ url: 'https://code.company.test/*' })).toEqual([]);
    expect(await chrome.scripting.getRegisteredContentScripts()).toEqual([]);
    expect(chrome.sidePanel).toBeUndefined();
    await chrome.tabs.create({ url: 'https://code.company.test/payments/api' });
    expect(shell.opened).toEqual(['https://code.company.test/payments/api']);
    store.dispose();
  });
});
