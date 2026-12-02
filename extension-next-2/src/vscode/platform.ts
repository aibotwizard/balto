// The engine's port over VS Code (vscode.md, section 4). The engine was written against
// engine/chrome.ts and is handed this instead: storage is Balto's files, a notification is a VS
// Code notification, the toolbar icon is the status bar. What only Chrome has does nothing here.
import { COLOURS } from '../engine/badge';
import type { ChromeApi } from '../engine/chrome';
import type { FileStore } from './file_store';
import type { Shell, Tone } from './shell';

/** The button every notification has: in Chrome, a click on the notification's body. */
export const OPEN = 'Open';

const toneOf = (colour: string): Tone => (colour === COLOURS.late ? 'late' : colour === COLOURS.soon ? 'soon' : 'calm');

export function createPlatform(options: { shell: Shell; store: FileStore }): ChromeApi {
  const { shell, store } = options;
  const clicked: ((id: string) => void)[] = [];
  const buttonClicked: ((id: string, button: number) => void)[] = [];
  /** Which showing of a notification is the current one: a click on one that was replaced or withdrawn is a click on the body. */
  const showing = new Map<string, number>();

  // The engine sets the number, its colour and the tooltip one after the other: the status bar gets them together.
  const badge = { text: '', colour: '', title: 'Balto' };
  let pending: ReturnType<typeof setTimeout> | undefined;
  const drawBadge = () => {
    clearTimeout(pending);
    pending = setTimeout(() => shell.status({ text: badge.text, tooltip: badge.title, tone: toneOf(badge.colour) }), 0);
  };

  return {
    runtime: {
      id: 'balto-vscode',
      getURL: (path) => path,
      sendMessage: async () => undefined,
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
    },
    storage: { local: { get: (keys) => store.get(keys), set: (items) => store.set(items), clear: () => store.clear() } },
    // The host has its own timers: a time in a file, so several windows run each one once (host.ts).
    alarms: { create() {}, clearAll() {}, onAlarm: { addListener() {} } },
    notifications: {
      // Only the dispatcher calls this (rule 4): it is the one way a VS Code notification is shown.
      async create(id, o) {
        const turn = (showing.get(id) ?? 0) + 1;
        showing.set(id, turn);
        const labels = (o.buttons ?? []).map((b) => b.title);
        void shell.toast(o.priority === 2, [o.title, o.message].filter(Boolean).join(' · '), [...labels, OPEN]).then(
          (picked) => {
            if (picked === undefined) return;
            const button = showing.get(id) === turn ? labels.indexOf(picked) : -1;
            if (button >= 0) buttonClicked.forEach((l) => l(id, button));
            else clicked.forEach((l) => l(id));
          },
          () => undefined,
        );
        return id;
      },
      // VS Code cannot take a notification off the screen. It is made stale instead: see `showing`.
      async clear(id) {
        showing.set(id, (showing.get(id) ?? 0) + 1);
        return true;
      },
      getPermissionLevel: async () => 'granted',
      onClicked: { addListener: (l) => void clicked.push(l) },
      onButtonClicked: { addListener: (l) => void buttonClicked.push(l) },
    },
    action: {
      async setBadgeText({ text }) {
        badge.text = text;
        drawBadge();
      },
      async setBadgeBackgroundColor({ color }) {
        badge.colour = color;
        drawBadge();
      },
      async setTitle({ title }) {
        badge.title = title;
        drawBadge();
      },
      // The status bar item changes its colour; it has no picture to pulse.
      async setIcon() {},
    },
    tabs: {
      query: async () => [],
      async create({ url }) {
        await shell.openExternal(url);
        return {};
      },
      update: async () => undefined,
      sendMessage: async () => undefined,
    },
    // VS Code asks no permission for an address; the member's setting or the workspace names it.
    permissions: { contains: async () => true, onRemoved: { addListener() {} } },
    // No page of GitLab runs in VS Code, so there is no page script.
    scripting: { getRegisteredContentScripts: async () => [], registerContentScripts: async () => undefined, unregisterContentScripts: async () => undefined },
  };
}
