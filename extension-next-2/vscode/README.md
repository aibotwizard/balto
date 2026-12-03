# Balto for VS Code

Balto makes sure every merge request has one named person whose move it is. This is the same Balto as the Chrome extension, in VS Code: the same screens and rules, in VS Code's look.

- **No server and no account.** Balto calls GitLab from the workspace: GitLab.com, or your team's own. A workspace that reaches GitLab without a sign-in, for example a dev container, needs nothing more. GitLab.com, and a GitLab that asks for a sign-in, need a personal access token.
- **The Balto view** in the side bar: your next decision, every open merge request by stage, the Overview, the Inbox, your days.
- **The status bar:** how many reviews wait on you, and whose move it is on the merge request of the branch you have checked out.
- **Notifications** within your working hours, with the same buttons as in Chrome.

Balto reads titles, people and states. It never reads code, diffs, comments or descriptions, and the only thing it changes in a merge request is the reviewer, after your click.

## Before you start

Balto does not run in Restricted Mode: trust the workspace. Then click Balto's icon in the activity bar.

- **A GitLab the workspace reaches without a sign-in.** In the workspace's terminal, `curl -s https://your-gitlab.example/api/v4/user` prints your own user. Choose your team, or "Only my merge requests". Nothing else is asked.
- **GitLab.com, or a GitLab that asks for a sign-in.** Balto finds the address in the git remote, or you type it, and says that GitLab did not say who you are. Create a personal access token with the scope `api` (on GitLab.com: Preferences, Access tokens), click "Use an access token…" and paste it into VS Code's own box. VS Code keeps it in its secret storage, never in Balto's files; Balto sends it only to the address it was given for, and never shows it in its view. "Remove the token" in Balto's Settings deletes it, and so does "Forget everything".

## Settings

| Setting | What it is |
|---|---|
| `balto.gitlabUrl` | Your GitLab's address. Empty: Balto looks in the environment (`BALTO_GITLAB_URL`, `GITLAB_URL`, `GITLAB_HOST`, `CI_SERVER_URL`) and then in the workspace's git remotes. |
| `balto.dataFolder` | Where Balto keeps what it remembers. In a dev container, a folder that outlives the container. |

## Commands

`Balto: Open`, `Balto: Go to a Merge Request…`, `Balto: Read GitLab Now`, `Balto: Open the Full View`, `Balto: My Merge Requests in GitLab`, `Balto: Show the Merge Request of My Branch`, `Balto: Settings`.

## Claude Code from Chrome

`Balto: Connect Chrome to Claude Code` lets Balto in Chrome send prompts to the Claude Code of this workspace and read its answers. It listens on this machine's loopback address, only after you run it, and copies a connection code to paste in Balto's Claude tab in Chrome. The tab is off until you turn on "Show the Claude tab" in Balto's Settings in Chrome. **Claude for Chrome** in the status bar shows that it is on; a click, or `Balto: Stop Sharing Claude Code with Chrome`, turns it off. Claude Code runs with its own settings: Balto allows it nothing more.
