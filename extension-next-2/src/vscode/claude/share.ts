// Sharing Claude Code with Balto in Chrome (claude-tab.md, section 3; UC-37 step 1 and A6): what the
// commands "Connect Chrome to Claude Code" and "Stop Sharing Claude Code with Chrome" do. Nothing
// listens until the member asks for it. It never imports `vscode`: extension.ts hands it the
// shell, the process runner and the socket, and the tests hand it theirs.
import { basename } from 'node:path';
import { codeOf } from '../../claude/protocol';
import type { FileStore } from '../file_store';
import type { Shell } from '../shell';
import { createBridge } from './bridge';
import { createSessions, type Run } from './conversation';
import { createElsewhere, type ElsewhereFiles } from './elsewhere';
import type { Project } from '../../claude/protocol';
import { createPairing } from './pairing';
import type { Listening, listen } from './server';

export type ShareOptions = {
  shell: Pick<Shell, 'forward' | 'sharing' | 'say' | 'copy' | 'confirm' | 'openInClaude'>;
  store: FileStore;
  /** The folders of the workspace, on disk. Claude Code works in the first. */
  folders(): string[];
  run: Run;
  listen: typeof listen;
  /** A new secret: 256 random bits, in letters a code can carry. */
  random(): string;
  /** A new session id for Claude Code: a UUID. */
  newId(): string;
  /** The port the bridge takes when it is free. */
  port?: number;
  /** UC-37 A11: Claude Code's own files, only read. Without them, no session open elsewhere is listed. */
  claudeFiles?: ElsewhereFiles;
  /** UC-37 A11: the project of a folder. */
  projectOf?(folder: string): Promise<Project | null>;
};

/** Not a registered port, and unlikely to be taken in a dev container. */
export const PORT = 47616;

export function createShare(o: ShareOptions) {
  const pairing = createPairing({ store: o.store, random: o.random });
  const workspace = (): string => o.folders()[0] ?? '';
  const projectOf = o.projectOf;
  const sessions = createSessions({ run: o.run, cwd: workspace, newId: o.newId, ...(projectOf ? { projectOf } : {}) });
  const elsewhere = o.claudeFiles && projectOf ? createElsewhere({ files: o.claudeFiles, projectOf, ours: sessions.claudeSessions, workspace }) : undefined;
  const handle = createBridge({
    sessions,
    allowed: pairing.allowed,
    workspace: () => basename(workspace()),
    openInClaude: (session) => o.shell.openInClaude(session),
    ...(elsewhere ? { elsewhere } : {}),
    ...(projectOf ? { project: () => projectOf(workspace()) } : {}),
  });
  let server: Listening | null = null;
  /** While the member connects, the port and the code are being set: what is kept is not compared yet. */
  let connecting = false;

  /** Listening: forwarded to the member's computer, and said in the status bar. Answers with the address there. */
  async function shown(listening: Listening): Promise<string> {
    const address = await o.shell.forward(listening.port);
    o.shell.sharing({ text: 'Claude for Chrome', tooltip: `Balto in Chrome can send prompts to Claude Code in this workspace, with the connection code, at ${address.replace(/^https?:\/\//, '').replace(/\/+$/, '')}. Click to stop sharing.` });
    return address;
  }

  async function close(): Promise<void> {
    const open = server;
    server = null;
    // Nothing goes on working for a Chrome that can no longer read it. The conversations are kept while the window is open.
    sessions.stopAll();
    o.shell.sharing(null);
    await open?.close();
  }

  // Another window took the sharing over, or "Forget everything" forgot the code: this window stops listening.
  o.store.onChanged(() => {
    if (!server || connecting) return;
    void pairing.kept().then((kept) => (server && !connecting && (!kept || kept.port !== server.port) ? close() : undefined), () => undefined);
  });

  return {
    /** When the window opens: shared before, so shared again, on the same port. Never shared: nothing listens. */
    async start(): Promise<void> {
      const kept = await pairing.kept();
      if (!kept || server || o.folders().length === 0) return;
      try {
        // A port that is taken belongs to another window that shares: it is left alone.
        server = await o.listen({ port: kept.port, strict: true, handle });
      } catch {
        return;
      }
      await shown(server);
    },

    /** "Balto: Connect Chrome to Claude Code". Answers with the code it copied, or null when nothing was copied. */
    async connect(): Promise<string | null> {
      if (o.folders().length === 0) {
        o.shell.say('Open a folder first: Claude Code works in a workspace.');
        return null;
      }
      const kept = await pairing.kept();
      if (kept && !(await o.shell.confirm('Copy a new connection code for Chrome? The code in use stops working, and Balto in Chrome has to be connected again.'))) return null;
      connecting = true;
      try {
        server ??= await o.listen({ port: kept?.port ?? o.port ?? PORT, handle });
        const address = await shown(server);
        const code = codeOf(address, await pairing.mint(server.port));
        await o.shell.copy(code);
        o.shell.say('The connection code is copied. Paste it in Balto in Chrome, on the Claude tab. If the tab is not there, turn on "Show the Claude tab" in Balto\'s Settings in Chrome.');
        return code;
      } finally {
        connecting = false;
      }
    },

    /** "Balto: Stop Sharing Claude Code with Chrome", and a click on the status bar item. */
    async stop(): Promise<void> {
      if (!(await pairing.kept()) && !server) return o.shell.say('Claude Code is not shared with Chrome.');
      if (!(await o.shell.confirm('Stop sharing Claude Code with Chrome? Balto in Chrome can send no more prompts until you connect it again.'))) return;
      connecting = true;
      try {
        await close();
        await pairing.forget();
      } finally {
        connecting = false;
      }
      o.shell.say('Claude Code is no longer shared with Chrome.');
    },

    async dispose(): Promise<void> {
      await close();
    },
  };
}

export type Share = ReturnType<typeof createShare>;
