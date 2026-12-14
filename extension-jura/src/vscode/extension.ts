// Jura in VS Code (JA-15): the only file that knows VS Code's API. Three commands and a status bar
// item around the same bridge the terminal command starts (bridge/bridge.ts). It decides nothing
// about Jira: the gate is in Chrome, as with the terminal command.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';
import { startBridge } from '../bridge/bridge';
import { createRun } from '../bridge/run';
import { claudeCandidates, createShare } from './share';

export function activate(context: vscode.ExtensionContext): void {
  const config = () => vscode.workspace.getConfiguration('jura');
  const setting = (key: string): string | null => config().get<string>(key)?.trim() || null;

  const item = vscode.window.createStatusBarItem('jura.bridge', vscode.StatusBarAlignment.Left, 47);
  item.name = 'Jura: the bridge runs';
  item.command = 'jura.menu';

  const say = (text: string) => void vscode.window.setStatusBarMessage(`Jura: ${text}`, 8000);
  const share = createShare({
    shell: {
      // In a dev container the port is in the container: VS Code forwards it to your computer and names the address there.
      forward: async (port) => (await vscode.env.asExternalUri(vscode.Uri.parse(`http://127.0.0.1:${port}`))).toString(),
      copy: async (text) => void (await vscode.env.clipboard.writeText(text)),
      say,
      running(shown) {
        if (!shown) return item.hide();
        item.text = `$(shield) ${shown.text}`;
        item.tooltip = shown.tooltip;
        item.show();
      },
      confirm: async (question) => (await vscode.window.showWarningMessage(question, { modal: true }, 'Stop')) === 'Stop',
    },
    start(port) {
      // Claude Code runs in a folder of Jura's own, kept empty, as with the terminal command: it has no tool to read one anyway (JR-8).
      const cwd = setting('workFolder') ?? join(homedir(), '.jura', 'work');
      mkdirSync(cwd, { recursive: true });
      const bundled = vscode.extensions.getExtension('anthropic.claude-code')?.extensionPath ?? null;
      const run = createRun({ candidates: () => claudeCandidates({ setting: setting('claudePath'), home: homedir(), bundled }), env: process.env });
      return startBridge({ port, cwd, run, random: () => randomBytes(32).toString('base64url'), newId: randomUUID });
    },
  });

  const failed = (e: unknown) => void vscode.window.showErrorMessage(`Jura's bridge could not start: ${e instanceof Error ? e.message : String(e)}`);

  context.subscriptions.push(
    item,
    { dispose: () => void share.dispose() },
    vscode.commands.registerCommand('jura.start', () => share.start().catch(failed)),
    vscode.commands.registerCommand('jura.copy', () => share.copy()),
    vscode.commands.registerCommand('jura.stop', () => share.stop()),
    // The status bar item: the code again, or stop.
    vscode.commands.registerCommand('jura.menu', async () => {
      const picked = await vscode.window.showQuickPick(
        [
          { label: '$(copy) Copy the Connection Code', id: 'copy' },
          { label: '$(debug-stop) Stop the Bridge', id: 'stop' },
        ],
        { placeHolder: 'Jura\'s bridge runs in this window' },
      );
      if (picked?.id === 'copy') await share.copy();
      if (picked?.id === 'stop') await share.stop();
    }),
  );
}

export function deactivate(): void {}
