// Storage of extension-next: chrome.storage.local, read at the start of every handler, because the
// service worker keeps nothing in memory (plan, section 1).
import { memberSchema, type MemberFile } from '../teamspace/schemas';
import type { ChromeApi } from './chrome';
import { DEFAULT_PREFS, EMPTY_CACHE, EMPTY_LOG, NO_SETTINGS, type Cache, type Log, type Settings, type Stored } from './model';

const KEYS = ['settings', 'cache', 'log', 'local'] as const;

export async function load(chrome: ChromeApi): Promise<Stored> {
  const raw = await chrome.storage.local.get([...KEYS]);
  let local: MemberFile | null = null;
  if (raw.local) {
    try {
      local = memberSchema.parse(raw.local, 'local');
    } catch {
      local = null;
    }
  }
  return {
    settings: settingsOf(raw.settings as Partial<Settings> | undefined),
    cache: { ...EMPTY_CACHE, ...(raw.cache as Partial<Cache> | undefined) },
    log: { ...EMPTY_LOG, ...(raw.log as Partial<Log> | undefined) },
    local,
  };
}

/** Settings saved by an older version lack the newer fields: they get the defaults. */
function settingsOf(raw: Partial<Settings> | undefined): Settings {
  const settings = { ...NO_SETTINGS, ...raw };
  return { ...settings, prefs: { ...DEFAULT_PREFS, ...raw?.prefs } };
}

export async function save(chrome: ChromeApi, parts: Partial<Stored>): Promise<void> {
  await chrome.storage.local.set(parts as Record<string, unknown>);
}

/** "Forget everything in this browser" (plan E1.4 AC4). */
export async function forget(chrome: ChromeApi): Promise<void> {
  await chrome.storage.local.clear();
}
