// The Chrome globals Jura's pages and service worker use. Declared here instead of adding
// @types/chrome, which would be a new dependency (JR-14).
declare namespace chrome {
  namespace tabs {
    type Tab = { id?: number; url?: string; windowId?: number; active?: boolean; title?: string };
    function query(query: { url?: string | string[]; active?: boolean; currentWindow?: boolean; lastFocusedWindow?: boolean }): Promise<Tab[]>;
    function create(properties: { url: string; active?: boolean }): Promise<Tab>;
    const onActivated: { addListener(listener: (info: { tabId: number; windowId: number }) => void): void };
    const onUpdated: { addListener(listener: (tabId: number, change: { url?: string; status?: string }, tab: Tab) => void): void };
  }
  namespace runtime {
    const id: string;
    function getURL(path: string): string;
    function sendMessage(message: unknown): Promise<unknown>;
    const onMessage: { addListener(listener: (message: unknown, sender: { id?: string; tab?: tabs.Tab; url?: string }, sendResponse: (response: unknown) => void) => boolean | void): void };
    const onInstalled: { addListener(listener: () => void): void };
    const onStartup: { addListener(listener: () => void): void };
  }
  namespace permissions {
    function request(permissions: { origins: string[] }): Promise<boolean>;
    function contains(permissions: { origins: string[] }): Promise<boolean>;
  }
  namespace scripting {
    function executeScript<A extends unknown[], T>(injection: { target: { tabId: number }; func: (...args: A) => T | Promise<T>; args: A }): Promise<{ result?: Awaited<T> }[]>;
  }
  namespace sidePanel {
    function setPanelBehavior(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
  }
  namespace storage {
    type Area = {
      get(keys: string | string[] | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
      clear(): Promise<void>;
    };
    const local: Area;
    const session: Area;
    const onChanged: { addListener(listener: (changes: Record<string, unknown>, area: string) => void): void };
  }
  namespace action {
    function setBadgeText(details: { text: string }): Promise<void>;
    function setBadgeBackgroundColor(details: { color: string }): Promise<void>;
  }
}
