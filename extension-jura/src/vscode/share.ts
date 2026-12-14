// JA-15: Jura's bridge started from VS Code. What the commands "Start the Bridge", "Copy the
// Connection Code" and "Stop the Bridge" do. Nothing listens until you run the first (JR-14). It
// never imports `vscode`: extension.ts hands it the shell and the bridge's start, the tests theirs.
import { join } from 'node:path';
import { codeOf, parseCode, PORT } from '../shared/protocol';
import type { Bridge } from '../bridge/bridge';

/** What the commands need from VS Code, and nothing more. */
export type Shell = {
  /** The address of a port of the workspace on your own computer: in a dev container, VS Code forwards it. */
  forward(port: number): Promise<string>;
  copy(text: string): Promise<void>;
  /** A line in the status bar for a few seconds. */
  say(text: string): void;
  /** The status bar item that says the bridge runs; null takes it away. */
  running(item: { text: string; tooltip: string } | null): void;
  confirm(question: string): Promise<boolean>;
};

export type ShareOptions = {
  shell: Shell;
  /** Starts the bridge on a port; 0 takes any free one. */
  start(port: number): Promise<Bridge>;
  port?: number;
};

const SECRET_OF = /#([^#]*)$/;
const COPIED = 'The connection code is copied. Paste it in Jura in Chrome, at Connect.';

export function createShare(o: ShareOptions) {
  let bridge: Bridge | null = null;
  /** The code at the forwarded address, held while the bridge runs so it can be copied again; never written down. */
  let code: string | null = null;
  let starting: Promise<string | null> | null = null;

  async function begin(): Promise<string | null> {
    const wanted = o.port ?? PORT;
    // A port that is taken, by another window's bridge or anything else: another free one (as the terminal command does).
    const started = await o.start(wanted).catch((e: NodeJS.ErrnoException) => (e.code === 'EADDRINUSE' ? o.start(0) : Promise.reject(e)));
    const address = (await o.shell.forward(started.port).catch(() => `http://127.0.0.1:${started.port}`)).replace(/\/+$/, '');
    const secret = SECRET_OF.exec(started.code)?.[1] ?? '';
    const forwarded = codeOf(address, secret);
    // JA-15.4: Jura in Chrome takes a code on this computer only (JA-02.1). A port forwarded elsewhere is not copied.
    if (!parseCode(forwarded)) {
      await started.close();
      o.shell.say(`VS Code forwards the bridge's port to ${address}, which is not on this computer: Jura in Chrome takes only a 127.0.0.1 or localhost address. Nothing was copied.`);
      return null;
    }
    bridge = started;
    code = forwarded;
    o.shell.running({ text: 'Jura', tooltip: `Jura's bridge runs here: Jura in Chrome reaches it at ${address.replace(/^https?:\/\//, '')} with the connection code. Click to copy the code again or to stop it.` });
    return forwarded;
  }

  async function close(): Promise<void> {
    const open = bridge;
    bridge = null;
    code = null;
    o.shell.running(null);
    await open?.close();
  }

  return {
    /** JA-15.1, JA-15.2: starts the bridge when it does not run, then copies its code. Answers with the code, or null. */
    async start(): Promise<string | null> {
      if (!bridge) {
        starting ??= begin().finally(() => (starting = null));
        await starting;
      }
      if (!code) return null;
      await o.shell.copy(code);
      o.shell.say(COPIED);
      return code;
    },

    /** JA-15.2: the same code again. */
    async copy(): Promise<string | null> {
      if (!code) {
        o.shell.say('Jura\'s bridge is not running here. Run "Jura: Start the Bridge" first.');
        return null;
      }
      await o.shell.copy(code);
      o.shell.say(COPIED);
      return code;
    },

    /** JA-15.3: after you said yes, every turn stops, the port closes and the code is good no more. */
    async stop(): Promise<boolean> {
      if (!bridge) {
        o.shell.say('Jura\'s bridge is not running here.');
        return false;
      }
      if (!(await o.shell.confirm('Stop Jura\'s bridge? Every turn in progress stops, and the connection code is good no more: Jura in Chrome needs a new one.'))) return false;
      await close();
      o.shell.say('Jura\'s bridge is stopped.');
      return true;
    },

    running: (): boolean => bridge !== null,

    /** The window closes: the bridge stops without asking. */
    dispose: close,
  };
}

export type Share = ReturnType<typeof createShare>;

/**
 * JA-15.5: where Claude Code is looked for, in order: the path set in the settings, Claude Code on
 * the path, where its installer puts it, then the one inside VS Code's Claude Code extension.
 */
export function claudeCandidates(o: { setting: string | null; home: string; bundled: string | null }): string[] {
  return [...(o.setting ? [o.setting] : []), 'claude', join(o.home, '.local', 'bin', 'claude'), join(o.home, '.claude', 'local', 'claude'), ...(o.bundled ? [join(o.bundled, 'resources', 'native-binary', 'claude')] : [])];
}
