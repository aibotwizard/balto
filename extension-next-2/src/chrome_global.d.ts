// The Chrome globals extension-next's pages and service worker use. Declared here instead of
// adding @types/chrome, which would be a new dependency (plan, section 1).
declare namespace chrome {
  namespace tabs {
    type Tab = { id?: number; url?: string; windowId?: number; active?: boolean; title?: string };
    function query(query: { url?: string | string[]; active?: boolean; currentWindow?: boolean; lastFocusedWindow?: boolean }): Promise<Tab[]>;
    function create(properties: { url: string; active?: boolean }): Promise<Tab>;
    function update(tabId: number, properties: { url?: string; active?: boolean }): Promise<Tab | undefined>;
    function sendMessage(tabId: number, message: unknown): Promise<unknown>;
    const onActivated: { addListener(listener: (info: { tabId: number; windowId: number }) => void): void };
    const onUpdated: { addListener(listener: (tabId: number, change: { url?: string; status?: string }, tab: Tab) => void): void };
  }
  namespace windows {
    function getCurrent(): Promise<{ id?: number }>;
    function update(windowId: number, info: { focused?: boolean }): Promise<unknown>;
  }
  namespace runtime {
    const id: string;
    const lastError: { message?: string } | undefined;
    function getURL(path: string): string;
    function sendMessage(message: unknown): Promise<unknown>;
    function openOptionsPage(): Promise<void>;
    const onMessage: { addListener(listener: (message: unknown, sender: { id?: string; tab?: tabs.Tab; url?: string }, sendResponse: (response: unknown) => void) => boolean | void): void; removeListener(listener: unknown): void };
    const onInstalled: { addListener(listener: () => void): void };
    const onStartup: { addListener(listener: () => void): void };
  }
  namespace permissions {
    function request(permissions: { origins: string[] }): Promise<boolean>;
    function contains(permissions: { origins: string[] }): Promise<boolean>;
    const onRemoved: { addListener(listener: (p: { origins?: string[] }) => void): void };
  }
  namespace scripting {
    function executeScript<T>(injection: { target: { tabId: number }; func: (...args: never[]) => T }): Promise<{ result?: T }[]>;
    function getRegisteredContentScripts(): Promise<{ id: string; matches?: string[] }[]>;
    function registerContentScripts(scripts: { id: string; js: string[]; matches: string[]; runAt: 'document_idle'; persistAcrossSessions: boolean }[]): Promise<void>;
    function unregisterContentScripts(filter?: { ids: string[] }): Promise<void>;
  }
  namespace sidePanel {
    function open(options: { tabId?: number; windowId?: number }): Promise<void>;
    function setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
  }
  namespace storage {
    const local: {
      get(keys: string | string[] | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      clear(): Promise<void>;
      setAccessLevel(options: { accessLevel: 'TRUSTED_CONTEXTS' }): Promise<void>;
    };
    const onChanged: { addListener(listener: (changes: Record<string, unknown>, area: string) => void): void };
  }
  namespace alarms {
    function create(name: string, info: { periodInMinutes?: number; delayInMinutes?: number; when?: number }): Promise<void>;
    function clearAll(): Promise<boolean>;
    function get(name: string): Promise<{ name: string } | undefined>;
    const onAlarm: { addListener(listener: (alarm: { name: string }) => void): void };
  }
  namespace notifications {
    function create(id: string, options: unknown): Promise<string>;
    function clear(id: string): Promise<boolean>;
    function getPermissionLevel(): Promise<'granted' | 'denied'>;
    function getAll(): Promise<Record<string, boolean>>;
    const onClicked: { addListener(listener: (id: string) => void): void };
    const onButtonClicked: { addListener(listener: (id: string, button: number) => void): void };
  }
  namespace action {
    function setBadgeText(details: { text: string }): Promise<void>;
    function getBadgeText(details: { tabId?: number }): Promise<string>;
    function setBadgeBackgroundColor(details: { color: string }): Promise<void>;
    function setTitle(details: { title: string }): Promise<void>;
    function setIcon(details: { path: Record<string, string> }): Promise<void>;
    function setPopup(details: { popup: string }): Promise<void>;
  }
}
