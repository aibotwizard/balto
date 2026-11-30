// A fake of the Chrome API surface extension-next uses, for unit tests.
import type { ChromeApi, NotificationOptions, Tab } from '../src/engine/chrome';

export type FakeChrome = ChromeApi & {
  store: Record<string, unknown>;
  shown: Map<string, NotificationOptions>;
  history: { id: string; title: string }[];
  badge: { text: string; colour: string; title: string };
  /** The 16-pixel file of the toolbar icon now. */
  icon: string;
  /** What a click on the toolbar icon opens now: the action's popup, and whether Chrome opens the side panel. */
  iconClick: { popup: string; panel: boolean };
  /** Makes notifications.create fail, as Chrome does with a refused option. */
  refuseNotifications?: string;
  tabsOpen: Tab[];
  messagesToTabs: { tabId: number; message: unknown }[];
  registered: { id: string; matches?: string[] }[];
  permission: 'granted' | 'denied';
  tabAnswer?: (tabId: number, message: unknown) => Promise<unknown>;
};

export function fakeChrome(): FakeChrome {
  const store: Record<string, unknown> = {};
  const clone = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  const fake: FakeChrome = {
    store,
    shown: new Map(),
    history: [],
    badge: { text: '', colour: '', title: '' },
    icon: '/icons/icon-16.png',
    iconClick: { popup: 'ui/popup/popup.html', panel: false },
    tabsOpen: [],
    messagesToTabs: [],
    registered: [],
    permission: 'granted',
    runtime: {
      id: 'balto-test',
      getURL: (p) => `chrome-extension://balto-test/${p}`,
      sendMessage: async () => undefined,
      onMessage: { addListener() {} },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
    },
    storage: {
      local: {
        async get(keys) {
          const list = keys === null ? Object.keys(store) : Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter((k) => k in store).map((k) => [k, clone(store[k])]));
        },
        async set(items) {
          for (const [k, v] of Object.entries(items)) store[k] = clone(v);
        },
        async clear() {
          for (const k of Object.keys(store)) delete store[k];
        },
      },
    },
    alarms: { create() {}, clearAll() {}, onAlarm: { addListener() {} } },
    notifications: {
      async create(id, options) {
        if (fake.refuseNotifications) throw new Error(fake.refuseNotifications);
        fake.shown.set(id, options);
        fake.history.push({ id, title: options.title });
        return id;
      },
      async clear(id) {
        return fake.shown.delete(id);
      },
      async getPermissionLevel() {
        return fake.permission;
      },
      onClicked: { addListener() {} },
      onButtonClicked: { addListener() {} },
    },
    action: {
      async setBadgeText({ text }) {
        fake.badge.text = text;
      },
      async setBadgeBackgroundColor({ color }) {
        fake.badge.colour = color;
      },
      async setTitle({ title }) {
        fake.badge.title = title;
      },
      async setIcon({ path }) {
        fake.icon = path['16'] ?? '';
      },
      async setPopup({ popup }) {
        fake.iconClick.popup = popup;
      },
    },
    tabs: {
      async query(q) {
        const pattern = Array.isArray(q.url) ? q.url[0] : q.url;
        if (!pattern) return fake.tabsOpen;
        const prefix = pattern.replace(/\*$/, '');
        return fake.tabsOpen.filter((t) => t.url?.startsWith(prefix));
      },
      async create(p) {
        const tab = { id: fake.tabsOpen.length + 1, url: p.url };
        fake.tabsOpen.push(tab);
        return tab;
      },
      async update(id, p) {
        const tab = fake.tabsOpen.find((t) => t.id === id);
        if (tab && p.url) tab.url = p.url;
        return tab;
      },
      async sendMessage(tabId, message) {
        fake.messagesToTabs.push({ tabId, message });
        return fake.tabAnswer ? fake.tabAnswer(tabId, message) : undefined;
      },
    },
    sidePanel: {
      async open() {},
      async setPanelBehavior({ openPanelOnActionClick }) {
        fake.iconClick.panel = openPanelOnActionClick;
      },
    },
    permissions: { contains: async () => true, onRemoved: { addListener() {} } },
    scripting: {
      async getRegisteredContentScripts() {
        return fake.registered;
      },
      async registerContentScripts(scripts) {
        fake.registered.push(...scripts.map((s) => ({ id: s.id, matches: s.matches })));
      },
      async unregisterContentScripts(filter) {
        fake.registered = fake.registered.filter((s) => !filter?.ids.includes(s.id));
      },
    },
  };
  return fake;
}
