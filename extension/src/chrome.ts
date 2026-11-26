// The part of Chrome's extension API this extension uses. Every module receives it as an
// argument, so tests run against a fake and nothing reaches for the global `chrome` but index.ts.

export interface StorageArea {
  get(keys: string | string[]): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string | string[]): Promise<void>;
  /** TRUSTED_CONTEXTS keeps the area away from content scripts. */
  setAccessLevel(options: { accessLevel: 'TRUSTED_CONTEXTS' | 'TRUSTED_AND_UNTRUSTED_CONTEXTS' }): Promise<void>;
}

export type MessageSender = { id?: string; url?: string; tab?: { id?: number } };

export interface ChromeApi {
  runtime: {
    id: string;
    onMessage: {
      addListener(
        listener: (message: unknown, sender: MessageSender, sendResponse: (response: unknown) => void) => boolean | void,
      ): void;
    };
    sendMessage(message: unknown): Promise<unknown>;
  };
  storage: { local: StorageArea };
  action: {
    setBadgeText(details: { text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
    setTitle(details: { title: string }): Promise<void>;
  };
  tabs: {
    create(properties: { url: string }): Promise<unknown>;
    /** A tab's address is visible only on sites the member allowed Balto on. */
    query(query: { active?: true; currentWindow?: true }): Promise<{ id?: number; url?: string }[]>;
    get(tabId: number): Promise<{ id?: number; url?: string }>;
    onUpdated: { addListener(listener: (tabId: number, change: { status?: string; url?: string }, tab: { id?: number; url?: string }) => void): void };
    onActivated: { addListener(listener: (info: { tabId: number }) => void): void };
  };
  alarms: {
    create(name: string, info: { periodInMinutes: number; delayInMinutes?: number }): Promise<void>;
    get(name: string): Promise<{ name: string } | undefined>;
    onAlarm: { addListener(listener: (alarm: { name: string }) => void): void };
  };
  scripting: {
    executeScript<T>(injection: { target: { tabId: number }; func: () => T }): Promise<{ result?: T }[]>;
    /** The panel's content script, registered for the team's GitLab address at run time (T1.14). */
    getRegisteredContentScripts(): Promise<{ id: string; js?: string[]; matches?: string[]; runAt?: string; persistAcrossSessions?: boolean }[]>;
    registerContentScripts(scripts: { id: string; js: string[]; matches: string[]; runAt: 'document_idle'; persistAcrossSessions: boolean }[]): Promise<void>;
    unregisterContentScripts(filter: { ids: string[] }): Promise<void>;
  };
  permissions: {
    /** Must be called during the member's click (UC-01, X2 "Never"). */
    request(permissions: { origins: string[] }): Promise<boolean>;
    contains(permissions: { origins: string[] }): Promise<boolean>;
    onAdded: { addListener(listener: () => void): void };
    onRemoved: { addListener(listener: () => void): void };
  };
}
