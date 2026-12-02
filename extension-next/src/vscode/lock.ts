// One handler at a time (vscode.md, section 6). In Chrome one service worker serves every window.
// In VS Code every window has its own extension host, and all of them write the same files. So a
// handler first waits for the handlers of this window, then for a lock folder the other windows
// respect. A holder that stopped without letting go is passed over once its lock is stale.
import { mkdir, rmdir, stat, utimes } from 'node:fs/promises';
import { join } from 'node:path';

export type Exclusive = <T>(work: () => Promise<T>) => Promise<T>;

export function createLock(dir: string, options: { staleMs?: number; retryMs?: number } = {}): Exclusive {
  const staleMs = options.staleMs ?? 20_000;
  const retryMs = options.retryMs ?? 40;
  const lock = join(dir, 'lock');
  let tail: Promise<unknown> = Promise.resolve();

  async function take(): Promise<void> {
    for (;;) {
      try {
        await mkdir(lock);
        return;
      } catch {
        // Held by another window, or left behind by one that stopped.
        const held = await stat(lock).catch(() => null);
        if (held && Date.now() - held.mtimeMs > staleMs) await rmdir(lock).catch(() => undefined);
        else await new Promise((resolve) => setTimeout(resolve, retryMs));
      }
    }
  }

  async function across<T>(work: () => Promise<T>): Promise<T> {
    await take();
    // A long read of GitLab keeps the lock fresh, so no other window takes it for stale.
    const beat = setInterval(() => void utimes(lock, new Date(), new Date()).catch(() => undefined), Math.max(50, staleMs / 4));
    try {
      return await work();
    } finally {
      clearInterval(beat);
      await rmdir(lock).catch(() => undefined);
    }
  }

  return (work) => {
    const next = tail.then(() => across(work), () => across(work));
    tail = next.catch(() => undefined);
    return next;
  };
}
