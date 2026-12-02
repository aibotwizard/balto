// The part of Chrome's extension API that extension-next uses. Modules receive it as an argument,
// so tests run against a fake and only index.ts reaches for the global `chrome`.

export type Tab = { id?: number; url?: string; windowId?: number; active?: boolean };

export type NotificationOptions = {
  type: 'basic';
  iconUrl: string;
  title: string;
  message: string;
  contextMessage?: string;
  buttons?: { title: string }[];
  priority?: number;
  requireInteraction?: boolean;
  silent?: boolean;
};

export interface ChromeApi {
  runtime: {
    id: string;
    getURL(path: string): string;
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: { addListener(listener: (message: unknown, sender: { id?: string; tab?: Tab; url?: string }, sendResponse: (response: unknown) => void) => boolean | void): void };
    onInstalled: { addListener(listener: () => void): void };
    onStartup: { addListener(listener: () => void): void };
  };
  storage: {
    local: {
      get(keys: string | string[] | null): Promise<Record<string, unknown>>;
      set(items: Record<string, unknown>): Promise<void>;
      clear(): Promise<void>;
      setAccessLevel?(options: { accessLevel: 'TRUSTED_CONTEXTS' }): Promise<void>;
    };
  };
  alarms: {
    create(name: string, info: { periodInMinutes?: number; delayInMinutes?: number; when?: number }): Promise<void> | void;
    clearAll(): Promise<boolean> | void;
    onAlarm: { addListener(listener: (alarm: { name: string }) => void): void };
  };
  notifications: {
    create(id: string, options: NotificationOptions): Promise<string> | void;
    clear(id: string): Promise<boolean> | void;
    getPermissionLevel(): Promise<'granted' | 'denied'>;
    onClicked: { addListener(listener: (id: string) => void): void };
    onButtonClicked: { addListener(listener: (id: string, button: number) => void): void };
    onClosed?: { addListener(listener: (id: string, byUser: boolean) => void): void };
  };
  action: {
    setBadgeText(details: { text: string }): Promise<void>;
    setBadgeBackgroundColor(details: { color: string }): Promise<void>;
    setTitle(details: { title: string }): Promise<void>;
    setIcon(details: { path: Record<string, string> }): Promise<void>;
    /** An empty popup lets a click on the icon reach the side panel. */
    setPopup?(details: { popup: string }): Promise<void>;
  };
  tabs: {
    query(query: { url?: string | string[]; active?: boolean; currentWindow?: boolean }): Promise<Tab[]>;
    create(properties: { url: string; active?: boolean }): Promise<Tab>;
    update(tabId: number, properties: { url?: string; active?: boolean }): Promise<Tab | undefined>;
    sendMessage(tabId: number, message: unknown): Promise<unknown>;
    remove?(tabId: number): Promise<void>;
  };
  permissions: {
    contains(permissions: { origins: string[] }): Promise<boolean>;
    remove?(permissions: { origins: string[] }): Promise<boolean>;
    onRemoved: { addListener(listener: (p: { origins?: string[] }) => void): void };
  };
  scripting: {
    getRegisteredContentScripts(): Promise<{ id: string; matches?: string[] }[]>;
    registerContentScripts(scripts: { id: string; js: string[]; matches: string[]; runAt: 'document_idle'; persistAcrossSessions: boolean }[]): Promise<void>;
    unregisterContentScripts(filter?: { ids: string[] }): Promise<void>;
  };
  sidePanel?: {
    open(options: { tabId?: number; windowId?: number }): Promise<void>;
    setPanelBehavior?(behavior: { openPanelOnActionClick: boolean }): Promise<void>;
  };
}
