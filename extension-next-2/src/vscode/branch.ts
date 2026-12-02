// The branch that is checked out in a folder of the workspace (UC-36 A3), read from git's own
// files: no git program is run and nothing but HEAD and the config is read.
import { readFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';

export type Checkout = { branch: string | null; config: string };

/** "ref: refs/heads/feature/x" is the branch "feature/x". A detached HEAD is no branch. */
export function branchOfHead(head: string): string | null {
  return /^ref:\s*refs\/heads\/(.+?)\s*$/m.exec(head)?.[1] ?? null;
}

const text = (path: string): Promise<string | null> => readFile(path, 'utf8').catch(() => null);

export async function checkoutOf(folder: string): Promise<Checkout | null> {
  let gitDir = join(folder, '.git');
  // A worktree or a submodule: `.git` is a file that names the real folder.
  const pointer = /^gitdir:\s*(.+?)\s*$/m.exec((await text(gitDir)) ?? '')?.[1];
  if (pointer) gitDir = isAbsolute(pointer) ? pointer : resolve(folder, pointer);
  const head = await text(join(gitDir, 'HEAD'));
  if (head === null) return null;
  const common = (await text(join(gitDir, 'commondir')))?.trim();
  const configDir = common ? (isAbsolute(common) ? common : resolve(gitDir, common)) : gitDir;
  return { branch: branchOfHead(head), config: (await text(join(configDir, 'config'))) ?? '' };
}
