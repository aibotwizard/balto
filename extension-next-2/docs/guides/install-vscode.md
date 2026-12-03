# Install Balto in VS Code

How to build, install, check, update and remove Balto for VS Code. What the member sees is in [UX, Balto in VS Code](../ux.md#9-balto-in-vs-code); how it is built is in [C2 containers](../architecture/c2-containers.md); the behaviour is [UC-36](../use-cases.md#uc-36-use-balto-in-vs-code).

[Documentation index](../README.md)

Each step says whether it was tried. "Tried" means on 1 December 2026, with VS Code 1.148 on a Mac and an empty profile. Nothing here was tried in a real dev container or against a real GitLab yet.

## 1. What you need

- **VS Code 1.90 or newer.**
- **A workspace that reaches your team's GitLab without a sign-in, or a personal access token.** GitLab.com, and a GitLab that asks for a sign-in, need a token with the scope `api` (on GitLab.com: Preferences, Access tokens). Balto asks for it in VS Code's own box when GitLab does not say who you are; VS Code keeps it in its secret storage, and Balto sends it only to that address. Balto sends no cookie and no password. Without a token, check the workspace from its terminal:

  ```bash
  curl -s https://your-gitlab.example/api/v4/user
  ```

  If this prints your own user (`"username": "…"`), Balto will work. If it prints `401 Unauthorized`, GitLab does not know who you are from this workspace, and Balto will say "GitLab did not say who you are." and offer "Use an access token…". *Not tried against GitLab.com.*
- **Node.js and this repository,** to build the extension. The built file is not kept in git.

## 2. Build

From the root of the repository:

```bash
npm install                      # once; the build uses esbuild from the root package
node extension-next/build.mjs    # writes extension-next/balto-vscode.vsix
```

`balto-vscode.vsix` is the whole extension in one file, about 100 KB. You can copy it to another machine or into a container; that machine needs neither Node.js nor the repository. *Tried.*

## 3. Install

Install it **where the workspace runs**. In a dev container that is inside the container, because the container is what reaches GitLab.

### From the terminal

Open VS Code's own terminal in the workspace (in a dev container, the terminal of the container) and run:

```bash
code --install-extension extension-next/balto-vscode.vsix
```

VS Code answers `Extension 'balto-vscode.vsix' was successfully installed.` *Tried on a local VS Code. Not tried inside a dev container.*

### From the Extensions view

1. Open the Extensions view.
2. Click `…` at the top of the view, then **Install from VSIX…**
3. Choose `balto-vscode.vsix`.

In a window that is attached to a dev container, check afterwards that Balto is listed under the container's extensions, not under "Local". *Not tried; this is VS Code's standard way to install a `.vsix`.*

### Without installing

To try it once, in a separate window, without adding it to your extensions:

```bash
code --extensionDevelopmentPath="$PWD/extension-next/dist-vscode" .
```

*Tried.*

### The workspace must be trusted

Balto takes the GitLab address from the workspace, so it does not run in Restricted Mode. If VS Code asks whether you trust the folder, answer yes, or Balto stays off.

## 4. First run

1. Click Balto's icon in the activity bar: a rounded square with a dot.
2. Balto finds the GitLab address and asks GitLab who you are. You type nothing.
3. Choose your team, or **Only my merge requests**. This is asked once.

Then Home shows your next decision, and the status bar shows **Balto** with the number of reviews waiting on you. *Tried, against the stub GitLab of the tests.*

### If Balto asks "Where is your GitLab?"

Balto looks for the address in this order:

1. The setting `balto.gitlabUrl`.
2. The environment variables `BALTO_GITLAB_URL`, `GITLAB_URL`, `GITLAB_HOST`, `CI_SERVER_URL`.
3. The git remotes of the workspace's folders.

If it finds none, type the address in the view, or set it in VS Code's settings:

```json
{ "balto.gitlabUrl": "https://your-gitlab.example" }
```

An address from the environment or a git remote is used only when GitLab names a user there. An address you set yourself is used as it is. If your GitLab is under a sub-path, include it: `https://your-company.example/gitlab`.

### If Balto says "GitLab did not say who you are."

GitLab answered, but without a user. Run the `curl` check of section 1 in the same terminal. When it prints your user, click **Try again**. Balto never guesses a user.

## 5. Dev containers

Three things are worth setting in `devcontainer.json`. *None of them was tried; they are standard dev container settings.*

**The address,** so nobody has to type it:

```json
{
  "customizations": {
    "vscode": { "settings": { "balto.gitlabUrl": "https://your-gitlab.example" } }
  }
}
```

**A folder that outlives the container.** Balto keeps its cache, your team choice and what you dismissed or snoozed in VS Code's folder for the extension, which is inside the container. Rebuilding the container forgets it. To keep it, mount a volume and name it in `balto.dataFolder`:

```json
{
  "mounts": ["source=balto-data,target=/balto-data,type=volume"],
  "customizations": {
    "vscode": { "settings": { "balto.dataFolder": "/balto-data" } }
  }
}
```

The folder must be writable by the user the container runs as; a new volume often belongs to root. `balto.dataFolder` is read when VS Code starts, so reload the window after changing it. What is saved for your team (hours, time off, the working agreement) is in GitLab and is never lost with the container.

**The extension itself** is installed inside the container, so a rebuilt container needs section 3 again. Installing it automatically when the container is created was not tried.

## 6. Update

Build again and install again; the new file replaces the old one:

```bash
node extension-next/build.mjs
code --install-extension extension-next/balto-vscode.vsix
```

Then run **Developer: Reload Window**. Your data stays. *Installing over an installed copy was tried.*

## 7. Remove

```bash
code --uninstall-extension balto.balto
```

*Tried.* To also remove what Balto kept, click **Forget everything in this VS Code** in Balto's Settings before you uninstall. If you set `balto.dataFolder`, you can delete that folder instead.

## 8. Check that it works

| You should see | Where |
|---|---|
| **Balto**, and a number when reviews wait on you | The status bar, at the left |
| `!131 You hold it · 2 h left`, for the merge request of the branch you have checked out | The status bar, beside it |
| Home, Overview, Inbox, Days, More | The Balto view |
| A VS Code notification | Balto's Settings, **Show a test notification** |

Reminders appear in the VS Code window, bottom right, and only within your working hours (Days). They are not notifications of the operating system. VS Code's Do Not Disturb hides them: click the bell at the right end of the status bar.

Every command is in the palette under **Balto:** Open, Go to a Merge Request…, Read GitLab Now, Open the Full View, My Merge Requests in GitLab, Show the Merge Request of My Branch, Settings, Connect Chrome to Claude Code, Stop Sharing Claude Code with Chrome.

## 9. Claude Code from Chrome

Balto in Chrome can send prompts to Claude Code in this workspace. Nothing is set up in the dev container for it: run **Balto: Connect Chrome to Claude Code** in the VS Code window of the workspace, and paste the code it copies in Balto's **Claude** tab in Chrome. Every step, what Claude Code may do, and Bedrock: [Use Claude Code from Chrome](claude-tab.md). *Tried in a local VS Code. Not tried in a dev container.*
