// What Balto keeps in VS Code (vscode.md, section 6): one file per key, in the extension's own
// folder, written whole and swapped in, so a reader in another window never sees half a file.
// The same shape as chrome.storage.local, which is what the engine's store asks for.
import { mkdirSync, watch, type FSWatcher } from 'node:fs';
import { readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export type FileStore = {
  get(keys: string | string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  clear(): Promise<void>;
  /** Called a moment after anything changed, in this window or another. */
  onChanged(listener: () => void): void;
  dispose(): void;
};

const KEY = /^[a-z][a-zA-Z]*$/;
const fileOf = (dir: string, key: string): string => {
  if (!KEY.test(key)) throw new Error(`Balto keeps nothing under "${key}".`);
  return join(dir, `${key}.json`);
};

export function createFileStore(dir: string): FileStore {
  mkdirSync(dir, { recursive: true });
  const listeners: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => listeners.forEach((l) => l()), 60);
  };
  let watcher: FSWatcher | undefined;
  try {
    // Another window wrote: this one hears of it. The lock folder and half-written files are not news.
    watcher = watch(dir, { persistent: false }, (_event, name) => (name && String(name).endsWith('.json') ? changed() : undefined));
    watcher.on('error', () => undefined);
  } catch {
    watcher = undefined;
  }

  const read = async (key: string): Promise<[string, unknown] | null> => {
    try {
      return [key, JSON.parse(await readFile(fileOf(dir, key), 'utf8'))];
    } catch {
      // Not kept yet, or a file someone damaged: as if nothing were kept.
      return null;
    }
  };

  return {
    async get(keys) {
      const names = keys === null ? (await readdir(dir).catch(() => [] as string[])).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).filter((k) => KEY.test(k)) : Array.isArray(keys) ? keys : [keys];
      const found = await Promise.all(names.map(read));
      return Object.fromEntries(found.filter((f): f is [string, unknown] => f !== null));
    },
    async set(items) {
      for (const [key, value] of Object.entries(items)) {
        const file = fileOf(dir, key);
        const half = `${file}.${process.pid}.${(seq += 1)}.tmp`;
        await writeFile(half, JSON.stringify(value === undefined ? null : value));
        await rename(half, file);
      }
      changed();
    },
    async clear() {
      for (const name of await readdir(dir).catch(() => [] as string[])) if (name.endsWith('.json')) await rm(join(dir, name), { force: true });
      changed();
    },
    onChanged: (listener) => void listeners.push(listener),
    dispose() {
      clearTimeout(timer);
      watcher?.close();
    },
  };
}
