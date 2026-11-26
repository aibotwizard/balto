// A fake of the Chrome API surface in src/chrome.ts, for tests.
import type { StorageArea } from '../src/chrome.js';

export type FakeArea = StorageArea & {
  data: Map<string, unknown>;
  accessLevel: 'TRUSTED_CONTEXTS' | 'TRUSTED_AND_UNTRUSTED_CONTEXTS';
  /** What a content script would read: nothing once the area is closed to untrusted contexts. */
  readFromContentScript(key: string): unknown;
  log: string[];
};

export function fakeArea(): FakeArea {
  const data = new Map<string, unknown>();
  const area: FakeArea = {
    data,
    log: [],
    // Chrome's default for storage.local: content scripts can read it.
    accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS',
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      return Object.fromEntries(list.filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))]));
    },
    async set(items) {
      area.log.push(`set ${Object.keys(items).join(',')}`);
      for (const [k, v] of Object.entries(items)) data.set(k, structuredClone(v));
    },
    async remove(keys) {
      for (const k of Array.isArray(keys) ? keys : [keys]) data.delete(k);
    },
    async setAccessLevel({ accessLevel }) {
      area.log.push(`access ${accessLevel}`);
      area.accessLevel = accessLevel;
    },
    readFromContentScript(key) {
      if (area.accessLevel === 'TRUSTED_CONTEXTS') throw new Error('Access to storage is not allowed from this context.');
      return data.get(key);
    },
  };
  return area;
}
