# Extension-next

**Status:** proposal for a person to accept · 27 November 2026 · phases E1 to E4 built in [`extension-next/`](../../extension-next/README.md), not yet tried on a real GitLab ([plan, section 4](plan.md#4-status-of-the-build))

Extension-next is a proposal to deliver Balto as **one Chrome extension with no server**. The company's self-hosted GitLab is the only backend: the extension reads merge requests from it with the member's own sign-in, reminds the member in the browser, and keeps the team's shared settings in one small GitLab project.

The current product is not changed by anything here.

## Documents

| Document | What it answers |
|---|---|
| [Specification](specification.md) | What it is, where every kind of data lives, what happens to each of the 27 use cases, which rules change, the open decisions and the risks |
| [UX specification](ux.md) | The five surfaces of the extension, their layout, actions, states and words; three proposed use cases; section 12 is the rework of the queue built on 30 November 2026 (phase E4b): the row, shortcuts to GitLab, Dismissed, the Inbox, the Overview |
| [Prototype](prototype/index.html) | Every surface in one page, clickable. Open the file in a browser. Invented data, no product code |
| [Plan](plan.md) | Seven phases with acceptance criteria, starting with spikes on the team's real GitLab |

## In one minute

- **Install and go.** No server to run, no team to create, no link, no token. The extension recognises the member by their GitLab sign-in.
- **Five surfaces:** a number on the toolbar icon, a popup for a glance, a side panel to work the queue beside GitLab, a small panel on the merge request page, and Chrome's notifications. A full-page view holds the calendar, the team, the agreement and insights.
- **It works alone.** Without a team it shows and reminds about the member's own merge requests.
- **A team is a GitLab project.** `balto-team` holds the agreement and each member's hours and time off. Its members are the team; its maintainers are the admins.
- **GitLab's reviewer field is the only record of who reviews.** Balto suggests the next developer; a person sets them with one click.
- **What is given up:** the phone, reminders while Chrome is closed, chat messages, and browsers other than Chrome and its relatives.

## What a person has to decide

The nine decisions are in [specification, section 9](specification.md#9-decisions-for-a-person). The first is the one that matters: **N1, is this the product, or an option beside the server?** The plan is built so that this can be decided after phase E3, with two weeks of real use, instead of now.

Nothing in the constitution or in AGENTS.md is changed until then. The amendments this would need are listed in [specification, section 7](specification.md#7-rules-that-change).
