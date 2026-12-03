// The part of VS Code's extension API that Balto uses. Declared here instead of adding
// @types/vscode, which would be a new dependency (plan, section 1); chrome_global.d.ts does the
// same for Chrome. Only extension.ts imports the module.
declare module 'vscode' {
  type Thenable<T> = PromiseLike<T>;
  export interface Disposable {
    dispose(): void;
  }
  export class Uri {
    static file(path: string): Uri;
    static parse(value: string): Uri;
    static joinPath(base: Uri, ...parts: string[]): Uri;
    readonly fsPath: string;
    toString(): string;
  }
  export class ThemeColor {
    constructor(id: string);
  }
  export enum StatusBarAlignment {
    Left = 1,
    Right = 2,
  }
  export enum ViewColumn {
    Active = -1,
  }
  /** Kept by VS Code in the system's keychain, outside the extension's folder (UC-36 A5). */
  export interface SecretStorage {
    get(key: string): Thenable<string | undefined>;
    store(key: string, value: string): Thenable<void>;
    delete(key: string): Thenable<void>;
  }
  export interface ExtensionContext {
    readonly subscriptions: Disposable[];
    readonly extensionUri: Uri;
    readonly globalStorageUri: Uri;
    readonly secrets: SecretStorage;
  }
  export interface WebviewOptions {
    enableScripts?: boolean;
    localResourceRoots?: readonly Uri[];
  }
  export interface Webview {
    options: WebviewOptions;
    html: string;
    readonly cspSource: string;
    asWebviewUri(resource: Uri): Uri;
    postMessage(message: unknown): Thenable<boolean>;
    onDidReceiveMessage(listener: (message: unknown) => void): Disposable;
  }
  export interface WebviewView {
    readonly webview: Webview;
    badge?: { value: number; tooltip: string } | undefined;
    show(preserveFocus?: boolean): void;
    onDidDispose(listener: () => void): Disposable;
  }
  export interface WebviewPanel {
    readonly webview: Webview;
    iconPath?: Uri;
    reveal(column?: ViewColumn): void;
    onDidDispose(listener: () => void): Disposable;
  }
  export interface WebviewViewProvider {
    resolveWebviewView(view: WebviewView): void | Thenable<void>;
  }
  export interface StatusBarItem extends Disposable {
    name: string | undefined;
    text: string;
    tooltip: string | undefined;
    command: string | undefined;
    backgroundColor: ThemeColor | undefined;
    show(): void;
    hide(): void;
  }
  export interface QuickPickItem {
    label: string;
    description?: string;
    detail?: string;
  }
  export namespace window {
    function registerWebviewViewProvider(viewId: string, provider: WebviewViewProvider, options?: { webviewOptions?: { retainContextWhenHidden?: boolean } }): Disposable;
    function createWebviewPanel(viewType: string, title: string, showOptions: ViewColumn, options?: WebviewOptions & { retainContextWhenHidden?: boolean }): WebviewPanel;
    function createStatusBarItem(id: string, alignment?: StatusBarAlignment, priority?: number): StatusBarItem;
    function showInformationMessage(message: string, ...items: string[]): Thenable<string | undefined>;
    function showWarningMessage(message: string, ...items: string[]): Thenable<string | undefined>;
    function showWarningMessage(message: string, options: { modal: boolean; detail?: string }, ...items: string[]): Thenable<string | undefined>;
    /** A line in the status bar that goes away by itself. */
    function setStatusBarMessage(text: string, hideAfterMs: number): Disposable;
    function showInputBox(options?: { prompt?: string; placeHolder?: string; password?: boolean; ignoreFocusOut?: boolean }): Thenable<string | undefined>;
    function showQuickPick<T extends QuickPickItem>(items: readonly T[] | Thenable<readonly T[]>, options?: { placeHolder?: string; matchOnDescription?: boolean; matchOnDetail?: boolean }): Thenable<T | undefined>;
  }
  export namespace commands {
    function registerCommand(command: string, handler: (...args: unknown[]) => unknown): Disposable;
    function executeCommand(command: string, ...args: unknown[]): Thenable<unknown>;
  }
  export namespace workspace {
    const workspaceFolders: readonly { readonly uri: Uri }[] | undefined;
    function getConfiguration(section: string): { get<T>(key: string): T | undefined };
    function onDidChangeConfiguration(listener: (event: { affectsConfiguration(section: string): boolean }) => void): Disposable;
  }
  export namespace extensions {
    function getExtension(id: string): { readonly extensionPath: string } | undefined;
  }
  export namespace env {
    function openExternal(target: Uri): Thenable<boolean>;
    /** The address of a port of the workspace as the member's own computer reaches it; in a remote workspace VS Code forwards the port. */
    function asExternalUri(target: Uri): Thenable<Uri>;
    const clipboard: { writeText(value: string): Thenable<void> };
  }
}
