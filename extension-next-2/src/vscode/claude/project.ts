// The project a folder is in (UC-37 A11): the git repository's name and the branch checked out.
// Read from git's own files, as git keeps them: no process is started and nothing is written.
// A worktree's ".git" is a file that names its folder; its "origin" is in the repository it belongs to.
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import type { Project } from '../../claude/protocol';

/** What reading needs: a file's text, or null when it is not there. */
export type ReadText = (path: string) => Promise<string | null>;

/** The repository's name from a remote's address: its last part, without ".git". */
export function repoName(url: string): string | null {
  const last = url.trim().replace(/\/+$/, '').replace(/\.git$/, '').split(/[/:]/).pop() ?? '';
  return last || null;
}

/** The address of the remote "origin" in git's config, or null. */
export function originOf(config: string): string | null {
  let inOrigin = false;
  for (const raw of config.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('[')) inOrigin = /^\[remote\s+"origin"\]$/.test(line);
    else if (inOrigin) {
      const url = /^url\s*=\s*(.+)$/.exec(line)?.[1];
      if (url) return url.trim();
    }
  }
  return null;
}

/** The branch HEAD names, or the first 7 characters of the commit when none is checked out. */
export function branchOf(head: string): string | null {
  const text = head.trim();
  const ref = /^ref:\s*refs\/heads\/(.+)$/.exec(text)?.[1];
  if (ref) return ref;
  return /^[0-9a-f]{7,64}$/.test(text) ? text.slice(0, 7) : null;
}

/** The project of `folder`: git is looked for in it and in the folders above it. */
export async function projectOf(folder: string, read: ReadText): Promise<Project | null> {
  if (!folder) return null;
  for (let at = folder; ; at = dirname(at)) {
    const dotGit = join(at, '.git');
    // A repository's ".git" is a folder: its HEAD is in it. A worktree's is a file that names its folder.
    let gitDir: string | null = (await read(join(dotGit, 'HEAD'))) !== null ? dotGit : null;
    if (!gitDir) {
      const pointer = /^gitdir:\s*(.+)$/m.exec((await read(dotGit)) ?? '')?.[1]?.trim();
      if (pointer) gitDir = isAbsolute(pointer) ? pointer : resolve(at, pointer);
    }
    if (gitDir) {
      const head = await read(join(gitDir, 'HEAD'));
      const common = (await read(join(gitDir, 'commondir')))?.trim();
      const commonDir = common ? (isAbsolute(common) ? common : resolve(gitDir, common)) : gitDir;
      const origin = originOf((await read(join(commonDir, 'config'))) ?? '');
      // Without "origin", a worktree is named by the repository it belongs to, not by its own folder.
      const name = (origin && repoName(origin)) || basename(common ? dirname(commonDir) : at);
      return { name, branch: head === null ? null : branchOf(head) };
    }
    if (dirname(at) === at) return { name: basename(folder), branch: null };
  }
}

/** projectOf, remembered for a few seconds for each folder: the list is asked for every 3 seconds. */
export function createProjects(o: { read: ReadText; now(): number; keepMs?: number }) {
  const keepMs = o.keepMs ?? 5000;
  const kept = new Map<string, { at: number; project: Promise<Project | null> }>();
  return (folder: string): Promise<Project | null> => {
    const hit = kept.get(folder);
    if (hit && o.now() - hit.at < keepMs) return hit.project;
    const project = projectOf(folder, o.read).catch(() => null);
    kept.set(folder, { at: o.now(), project });
    return project;
  };
}
