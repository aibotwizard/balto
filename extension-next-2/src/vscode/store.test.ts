import { mkdirSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createFileStore } from './file_store';
import { createLock } from './lock';

const folder = () => mkdtempSync(join(tmpdir(), 'balto-store-'));
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('What Balto keeps in VS Code (vscode.md, section 6)', () => {
  it('one file per key, read back as chrome.storage.local would give it', async () => {
    const dir = folder();
    const store = createFileStore(dir);
    await store.set({ settings: { base: 'https://code.company.test' }, focus: null });
    expect(readdirSync(dir).sort()).toEqual(['focus.json', 'settings.json']);
    expect(await store.get(['settings', 'cache'])).toEqual({ settings: { base: 'https://code.company.test' } });
    expect(await store.get('focus')).toEqual({ focus: null });
    expect(Object.keys(await store.get(null)).sort()).toEqual(['focus', 'settings']);
    await store.clear();
    expect(await store.get(null)).toEqual({});
    store.dispose();
  });

  it('a file someone damaged is as if nothing were kept, and a key that is no name is refused', async () => {
    const dir = folder();
    writeFileSync(join(dir, 'cache.json'), '{"mrs": ');
    const store = createFileStore(dir);
    expect(await store.get('cache')).toEqual({});
    await expect(store.set({ '../elsewhere': 1 })).rejects.toThrow('Balto keeps nothing under');
    store.dispose();
  });

  it('UC-36 A4: what another window wrote is heard here', async () => {
    const dir = folder();
    const mine = createFileStore(dir);
    const theirs = createFileStore(dir);
    let heard = 0;
    mine.onChanged(() => (heard += 1));
    await theirs.set({ log: { dismissed: {} } });
    await wait(250);
    expect(heard).toBeGreaterThan(0);
    expect(await mine.get('log')).toEqual({ log: { dismissed: {} } });
    mine.dispose();
    theirs.dispose();
  });
});

describe('One handler at a time, across windows (vscode.md, section 6)', () => {
  it('two windows never run their handlers at the same time, and each runs in the order asked', async () => {
    const dir = folder();
    const first = createLock(dir);
    const second = createLock(dir);
    const log: string[] = [];
    const work = (name: string, ms: number) => async () => {
      log.push(`${name} in`);
      await wait(ms);
      log.push(`${name} out`);
    };
    await Promise.all([first(work('a', 60)), second(work('b', 20)), first(work('c', 10))]);
    for (let i = 0; i < log.length; i += 2) expect(log[i + 1]).toBe(log[i]?.replace(' in', ' out'));
    expect(log.indexOf('a in')).toBeLessThan(log.indexOf('c in'));
    expect(readdirSync(dir)).toEqual([]);
  });

  it('a window that stopped while it held the lock is passed over; a failed handler lets go', async () => {
    const dir = folder();
    mkdirSync(join(dir, 'lock'));
    const old = new Date(Date.now() - 60_000);
    utimesSync(join(dir, 'lock'), old, old);
    const exclusive = createLock(dir, { staleMs: 1000 });
    expect(await exclusive(async () => 'ran')).toBe('ran');
    await expect(exclusive(async () => Promise.reject(new Error('GitLab said no')))).rejects.toThrow('GitLab said no');
    expect(await exclusive(async () => 'ran again')).toBe('ran again');
  });
});
