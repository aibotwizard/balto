# Extension-next

**Status:** proposal for a person to accept · 27 November 2026 · phases E1 to E4 built in [`extension-next/`](../../extension-next/README.md), not yet tried on a real GitLab ([plan, section 4](plan.md#4-status-of-the-build))

Extension-next is a proposal to deliver Balto as **one Chrome extension with no server**. The company's self-hosted GitLab is the only backend: the extension reads merge requests from it with the member's own sign-in, reminds the member in the browser, and keeps the team's shared settings in one small GitLab project.

The current product is not changed by anything here.

> **These documents are the proposal and the record of each phase.** They were written before and during the build and do not agree with the code everywhere. What extension-next does today, with use cases and acceptance criteria, the C4 architecture, the rules and where code and specification disagree, is in [extension-next/docs](../../extension-next/docs/README.md), which is kept with the code.

## Documents

| Document | What it answers |
|---|---|
| [Specification](specification.md) | What it is, where every kind of data lives, what happens to each of the 27 use cases, which rules change, the open decisions and the risks. Section 11 is the same for VS Code: what differs in data, requests, rules, permissions, decisions and risks |
| [UX specification](ux.md) | The five surfaces of the extension, their layout, actions, states and words; three proposed use cases; section 12 is the rework of the queue built on 30 November 2026 (phase E4b): the row, shortcuts to GitLab, Dismissed, the Inbox, the Overview; section 14 is Balto in VS Code: its surfaces, Setup, Settings, words and the proposed use case UC-36 |
| [Prototype](prototype/index.html) | Every surface in one page, clickable. Open the file in a browser. Invented data, no product code |
| [Plan](plan.md) | Seven phases with acceptance criteria, starting with spikes on the team's real GitLab |
| [Install in VS Code](vscode-install.md) | How to build, install, check, update and remove Balto for VS Code, also in a dev container |
| [In VS Code](vscode.md) | The same extension in VS Code, built on 1 December 2026: where each surface goes, how GitLab is reached without a sign-in, what is kept where, the look, and the proposed use case UC-36 |

## In one minute

- **Install and go.** No server to run, no team to create, no link, no token. The extension recognises the member by their GitLab sign-in.
- **Five surfaces:** a number on the toolbar icon, a popup for a glance, a side panel to work the queue beside GitLab, a small panel on the merge request page, and Chrome's notifications. A full-page view holds the calendar, the team, the agreement and insights.
- **It works alone.** Without a team it shows and reminds about the member's own merge requests.
- **A team is a GitLab project.** `balto-team` holds the agreement and each member's hours and time off. Its members are the team; its maintainers are the admins.
- **GitLab's reviewer field is the only record of who reviews.** Balto suggests the next developer; a person sets them with one click.
- **Also in VS Code,** from the same source, for a workspace or dev container that reaches GitLab without a sign-in: no token, nothing to set up but the team.
- **What is given up:** the phone, reminders while Chrome is closed, chat messages, and browsers other than Chrome and its relatives.

## What a person has to decide

The nine decisions are in [specification, section 9](specification.md#9-decisions-for-a-person). The first is the one that matters: **N1, is this the product, or an option beside the server?** The plan is built so that this can be decided after phase E3, with two weeks of real use, instead of now.

Nothing in the constitution or in AGENTS.md is changed until then. The amendments this would need are listed in [specification, section 7](specification.md#7-rules-that-change).
