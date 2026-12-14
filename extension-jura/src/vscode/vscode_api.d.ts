// The part of VS Code's extension API that Jura uses. Declared here instead of adding @types/vscode,
// which would be a new dependency (JR-14); chrome_global.d.ts does the same for Chrome. Only
// extension.ts imports the module.
declare module 'vscode' {
  type Thenable<T> = PromiseLike<T>;
  export interface Disposable {
    dispose(): void;
  }
  export class Uri {
    static parse(value: string): Uri;
    readonly fsPath: string;
    toString(): string;
  }
  export interface ExtensionContext {
    readonly subscriptions: Disposable[];
  }
  export enum StatusBarAlignment {
    Left = 1,
    Right = 2,
  }
  export interface StatusBarItem extends Disposable {
    name: string | undefined;
    text: string;
    tooltip: string | undefined;
    command: string | undefined;
    show(): void;
    hide(): void;
  }
  export interface QuickPickItem {
    label: string;
    description?: string;
    detail?: string;
  }
  export namespace window {
    function createStatusBarItem(id: string, alignment?: StatusBarAlignment, priority?: number): StatusBarItem;
    function showErrorMessage(message: string, ...items: string[]): Thenable<string | undefined>;
    function showWarningMessage(message: string, options: { modal: boolean; detail?: string }, ...items: string[]): Thenable<string | undefined>;
    /** A line in the status bar that goes away by itself. */
    function setStatusBarMessage(text: string, hideAfterMs: number): Disposable;
    function showQuickPick<T extends QuickPickItem>(items: readonly T[], options?: { placeHolder?: string }): Thenable<T | undefined>;
  }
  export namespace commands {
    function registerCommand(command: string, handler: (...args: unknown[]) => unknown): Disposable;
  }
  export namespace workspace {
    function getConfiguration(section: string): { get<T>(key: string): T | undefined };
  }
  export namespace extensions {
    function getExtension(id: string): { readonly extensionPath: string } | undefined;
  }
  export namespace env {
    /** The address of a port of the workspace as your own computer reaches it; in a remote workspace VS Code forwards the port. */
    function asExternalUri(target: Uri): Thenable<Uri>;
    const clipboard: { writeText(value: string): Thenable<void> };
  }
}
