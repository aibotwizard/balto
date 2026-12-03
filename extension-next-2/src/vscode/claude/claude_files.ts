// Claude Code's own files, as Node reads them (UC-37 A11): the folder of the processes that run and
// the records of the conversations. Only read: nothing here writes, and nothing outside Claude
// Code's folder and git's files is opened. elsewhere.ts and project.ts decide what is read.
import { open, readdir, readFile, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ElsewhereFiles } from './elsewhere';
import type { ReadText } from './project';

/** A small file's text, or null when it is not there or is not a file. Big files are not read whole. */
export const readText: ReadText = async (path) => {
  try {
    const found = await stat(path);
    if (!found.isFile() || found.size > 1_000_000) return null;
    return await readFile(path, 'utf8');
  } catch {
    return null;
  }
};

export function claudeFiles(env: Record<string, string | undefined>): ElsewhereFiles {
  return {
    root: env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'),
    list: async (folder) => readdir(folder).catch(() => []),
    read: readText,
    async tail(path, bytes) {
      try {
        const found = await stat(path);
        if (!found.isFile()) return null;
        const stamp = `${found.size}:${found.mtimeMs}`;
        if (bytes <= 0) return { text: '', whole: found.size === 0, stamp };
        const start = Math.max(0, found.size - bytes);
        const file = await open(path, 'r');
        try {
          const buffer = Buffer.alloc(found.size - start);
          await file.read(buffer, 0, buffer.length, start);
          return { text: buffer.toString('utf8'), whole: start === 0, stamp };
        } finally {
          await file.close();
        }
      } catch {
        return null;
      }
    },
    alive(pid) {
      try {
        process.kill(pid, 0);
        return true;
      } catch (error) {
        // The process runs as another user: it is there.
        return (error as NodeJS.ErrnoException).code === 'EPERM';
      }
    },
  };
}
