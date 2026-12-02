# Extension-next in VS Code

**Status:** asked for and built on 1 December 2026 · [section 9](#9-as-built-and-what-is-not) says what runs and what does not
**Read with:** [specification, section 11](specification.md#11-in-vs-code), [UX specification, section 14](ux.md#14-balto-in-vs-code), [plan](plan.md) · **To install it:** [Install Balto in VS Code](vscode-install.md)

Balto runs in VS Code as well as in Chrome, from the same source. The Chrome extension is not replaced and not changed in what it does. The VS Code extension has the same screens, the same actions and the same rules; only its shell is VS Code's: a view in the side bar, the status bar, VS Code's notifications, and VS Code's colours.

## 1. What was asked

> port extension-next to visual studio code (keep both); it should work the same way; assume that the devcontainer the extension is running in has access to gitlab without auth, so without the need to set a token or something else, just pure gitlab api; it should look and behave the same as the chrome extension, or maybe a bit more vs code like, with the same functions and ui, in the style of vs code

Three things follow:

1. **One source, two shells.** The engine, the core, the GitLab port, the team space and every screen are shared. Nothing is copied.
2. **No sign-in and no token.** The VS Code extension runs where the workspace runs: in the dev container. It calls GitLab's REST interface from there, with no cookie, no token and no page in between. It keeps no credential of any kind.
3. **VS Code's look.** The screens keep their layout and words. Colours, type, corners and controls come from the VS Code theme in use.

## 2. Proposed use case

This behaviour had no use case. **UC-36 Use Balto in VS Code** was written with the build and is for a person to accept or correct. Its text is in [UX, section 14.7](ux.md#147-proposed-use-case), beside the other proposed use cases of extension-next. In one sentence: the address is found, GitLab names the member without a sign-in, the member chooses a team once, and from then on the view, the status bar and VS Code's notifications do what the side panel, the icon and the notifications do in Chrome.

The specification of what differs from Chrome (data, requests, rules, permissions, decisions N10 to N15 and risks S8 to S12) is in [specification, section 11](specification.md#11-in-vs-code). What the member sees, state by state and word by word, is in [UX, section 14](ux.md#14-balto-in-vs-code). This document is the plan and the record of the build.

## 3. Where each surface goes

| In Chrome | In VS Code | Notes |
|---|---|---|
| X0 The toolbar icon and its number | A status bar item, "Balto 3", and the number on Balto's icon in the activity bar | Amber when a watched MR is due soon, red when one is late. No pulse |
| X1 The popup | The command "Balto: Go to a merge request…", a quick pick | The popup is where Setup happens in Chrome. In VS Code, Setup is in the view |
| X2 The side panel | The Balto view in the side bar | The same Home, Overview, Inbox, Days and More. The view can be dragged to the secondary side bar |
| X3 The pill on the MR page | A second status bar item for the MR of the branch that is checked out | "!131 · Ana holds it · 4 h left". A click opens its row in the view |
| X4 Notifications | VS Code's notifications, with the same buttons and "Open" | They show in the VS Code window, not in the operating system |
| X5 The full view | An editor tab, "Balto" | The same screens, wide |
| Setup: allow the address, sign in | Nothing to do when the address is found and GitLab answers | Step 3, the team, is asked once |
| Settings: the icon opens, the theme, the access token | Not shown | VS Code has no popup, the theme is VS Code's, and there is no token |

Native to VS Code, in addition: the view's title bar has Refresh, "Open the full view" and "My merge requests in GitLab"; every one of them is also a command in the palette.

## 4. Structure

```text
extension-next/
  src/core/ gitlab/ teamspace/ engine/ ui/     shared, unchanged in what they do
  src/content/ ui/popup/                       Chrome only
  src/vscode/
    extension.ts        the only file that imports `vscode`: the view, the commands, the status bar
    host.ts             the engine's host: storage, the timers, the messages of the view, notification clicks
    platform.ts         the engine's port (engine/chrome.ts) over the VS Code shell
    file_store.ts       what Balto keeps, as files, one per key, written whole
    lock.ts             one handler at a time, across windows
    http.ts             requests to GitLab: no cookie, no token
    detect.ts           where the GitLab address comes from
    branch.ts           the branch that is checked out
    page.ts             the page of the view: its markup and its content security policy
    protocol.ts         the messages between the view and the host
    webview/main.ts     the view's entry: the shared screens over the VS Code transport
    vscode.css          the look: Balto's tokens set from the VS Code theme
  vscode/package.json   the VS Code manifest
  dist/                 the Chrome extension
  dist-vscode/          the VS Code extension; `balto-vscode.vsix` is built beside it
```

**The seam for the engine** is the port it already has, `engine/chrome.ts`. The engine never reached for the global `chrome`; it was given the port. `src/vscode/platform.ts` implements the same port: storage is files, a notification is a VS Code notification, the badge is the status bar, and what Chrome alone has (content scripts, tabs, the side panel's behaviour) does nothing.

**The seam for the screens** is `ui/transport.ts`. It was four functions over `chrome`; it is now a small interface, `ViewHost`, with Chrome as the default. The view in VS Code sets its own: messages go to the extension host and come back, a link opens in the browser, the full view opens as an editor tab.

**What the screens know about the host** is one field, `Snapshot.host`, `chrome` or `vscode`. It decides words ("this browser", "this VS Code") and which panels of Settings exist. No rule depends on it.

## 5. GitLab access

- Requests go from the extension host to `<address>/api/v4/…`, with `Accept: application/json` and nothing else: no cookie, no token header, no CSRF token. Reads and writes go the same way.
- Every request still passes the guard of `src/gitlab/guard.ts`: reads are `GET` under `/api/v4`; the only writes are the reviewer field and the team space's files, project and branch.
- The extension keeps no token. A message from the view that carries one is refused, so nothing can put a credential into Balto's files (rule 20).
- **The address** (rule 21: none is written in the code) comes from, in order: the setting `balto.gitlabUrl`; the environment variables `BALTO_GITLAB_URL`, `GITLAB_URL`, `GITLAB_HOST`, `CI_SERVER_URL`; the git remotes of the workspace's folders. An address is used only after `GET /api/v4/user` there named a user. If none does, the view asks for the address.
- When GitLab names no user (401), the view says "GitLab did not say who you are" and offers "Try again". Balto does not guess a user.

## 6. What Balto keeps, and several windows

Balto's data is in the extension's own folder of VS Code (`globalStorageUri`), or in the folder the setting `balto.dataFolder` names. One file per key: `settings.json`, `cache.json`, `log.json`, `local.json`, `focus.json`, `alarms.json`. The same data as in Chrome: titles, people and states of merge requests; never code, diffs, comments or descriptions (rule 2).

In a dev container that folder is inside the container. Rebuilding the container forgets it: the team is asked again, and what was dismissed or snoozed returns. What is saved for the team is in GitLab and is not lost. `balto.dataFolder` can name a folder that outlives the container.

Each VS Code window runs its own extension host. Two rules keep them from doing the work twice:

1. **One handler at a time, across windows.** A lock folder beside the data; a holder that stopped is passed over after 20 seconds.
2. **A timer is a time in a file.** `alarms.json` holds when "read my MRs" (every 2 minutes), "read the team" (every 5) and "remind" (every minute) last ran. Every window looks every 30 seconds and runs only what is due. So GitLab is read once, and a reminder is shown once, in the window that ran it.

## 7. Notifications

Only the dispatcher notifies (rule 4), as in Chrome: the daily cap, the fresh read and the working hours are unchanged. In VS Code the dispatcher's notification becomes `showInformationMessage`, or `showWarningMessage` for an urgent one, with the reminder's own buttons and "Open". A test holds that no other file of the VS Code shell shows a message of that kind.

What differs, and is said in Settings: they appear in the VS Code window, bottom right, and in the bell's list; not in the operating system. There is no sound and no "keep on screen" setting. VS Code's own Do Not Disturb hides them.

A button does what it does in Chrome. "Open" shows the MR in the browser and its row in the view. A button that needs a choice ("Commit to a time", "Can't review", "Choose someone") opens that sheet in the view.

## 8. The look

The screens keep their structure. `vscode.css` sets Balto's design tokens from the theme's variables, so every theme works, light, dark and high contrast:

- **Colours:** the side bar's background in the view, the editor's in the full view; `--vscode-focusBorder` for focus; the theme's button, input, badge and list colours; red, amber and green from the theme's chart colours, mixed for the soft backgrounds.
- **Type:** VS Code's font and size (13 px).
- **Shape:** 4 px corners, hairline borders, no shadows on cards; rows highlight like a VS Code list.
- **Navigation:** Home, Overview, Inbox, Days and More are tabs at the top of the view, as VS Code's panels have them. The view's own header is hidden: VS Code's title bar carries the name and the actions.
- **The theme setting is gone:** the view follows VS Code.

## 9. As built, and what is not

Tasks, each with its tests. Tests are named after UC-36 and the rule they hold.

| Task | What | Tests | State |
|---|---|---|---|
| V1 The seam for the screens | `ui/transport.ts` as `ViewHost`; `Snapshot.host`; words and Settings by host; Setup in the view | `src/vscode/view.test.ts` | Built |
| V2 The port over VS Code | `platform.ts`, `file_store.ts`, `lock.ts` | `src/vscode/platform.test.ts`, `src/vscode/store.test.ts` | Built |
| V3 GitLab without a sign-in | `http.ts`, `detect.ts`, `branch.ts`; Setup runs by itself | `src/vscode/host.test.ts` ("UC-36"), `src/vscode/detect.test.ts` | Built |
| V4 The host | `host.ts`: timers as times in a file, the view's messages, notification clicks (shared with Chrome in `engine/note_click.ts`), the status bar, the branch's MR | `src/vscode/host.test.ts`, `src/engine/note_click.test.ts` | Built |
| V5 The shell | `extension.ts`, `vscode/package.json`: the view, the full view, the commands, the quick pick, the status bar | `e2e/vscode-real.spec.ts` in a real VS Code, run on request; `src/architecture.test.ts` holds the manifest and rule 4 | Built |
| V6 The look | `vscode.css` | e2e screenshots, light and dark | Built |
| V7 End to end | The built view in Chromium, wired to the real host and the stub GitLab that asks for no sign-in | `e2e/vscode.spec.ts` | Built |
| V8 Build and documents | `build.mjs` writes `dist-vscode/` and `balto-vscode.vsix`; README; this document | `npm run verify` | Built |

Not built, and why:

1. **No test drives a real VS Code in the verification loop.** That needs VS Code on the machine that runs it. The loop's end-to-end tests run the built view in Chromium against the real host. `e2e/vscode-real.spec.ts` starts a real VS Code with the built extension and an empty profile, and checks the status bar, Setup, Home, the Overview and the full view; it is skipped unless `BALTO_VSCODE` names the program. It passed on VS Code 1.148 on a Mac on 1 December 2026. The quick pick, the notifications' buttons and the commands of the palette were not clicked in a real VS Code; their logic is covered against the recorder.
2. **Notifications in the operating system.** VS Code offers none to an extension. See section 7.
3. **The pulse of the red icon.** The status bar item turns amber or red and does not move.
4. **The popup's glance as a panel.** The quick pick lists the same merge requests and opens one; it has no menus.
5. **The pill's card** (the pill on the MR page opens a small card in Chrome). In VS Code the status bar item opens the row in the view, which has the same actions.
6. **Asking before a found address is used.** Chrome asks the member to allow an address. VS Code has no such question; Balto uses the address the workspace itself names. To turn that off, set `balto.gitlabUrl`.

## 10. Install and try

[Install Balto in VS Code](vscode-install.md) has every step: what the workspace must be able to do, building, installing in a dev container, the first run, updating and removing. In short:

```bash
node extension-next/build.mjs                                   # writes dist-vscode and balto-vscode.vsix
code --install-extension extension-next/balto-vscode.vsix       # in the terminal of the workspace or dev container
```

To try the built extension in a real VS Code against the stub GitLab, with screenshots in `extension-next/e2e/screenshots/`:

```bash
BALTO_VSCODE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" bash scripts/test-e2e-next.sh vscode-real
```

## 11. Found on the way

On "Set up a team space", in both extensions, the button "Create the team space in GitLab" stayed disabled when the team name was typed last, until the view next redrew by itself (up to half a minute). The screen now redraws while the name is typed and keeps the focus and the caret in the field.
