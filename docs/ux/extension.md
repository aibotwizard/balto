# Browser extension

**Status:** draft for team review · 22 November 2026
**Read with:** [UX overview](README.md), [foundations](foundations.md), [C3 browser extension components](../architecture/c3-components.md#browser-extension-components)

The extension for Chrome has three surfaces a member sees: the popup behind its toolbar icon, the address setup, and the Balto panel on GitLab's MR page. This document specifies them. They serve UC-01, UC-21, UC-23, UC-24 and UC-25. What the extension reads and sends is specified in the use cases and the architecture, not here.

## Rules for all three surfaces

| Rule | What it means |
|---|---|
| **The same look as the app** | The extension loads the same file of tokens as the app: colour, type and motion from [foundations](foundations.md), sections 4 to 6, and the components of section 7. The font is bundled with the extension, so nothing is fetched from a page. |
| **The system theme** | Popup, options page and panel follow `prefers-color-scheme`. The panel has its own surface and border, so it reads on a light and on a dark GitLab. |
| **No rules** | The surfaces show what the API returns: the holder, the clock, the allowed actions and the reason when one is not allowed. They compute none of it ([C3](../architecture/c3-components.md#rules-about-the-extensions-structure), rule 1). |
| **The panel is a guest on GitLab's page** | It is rendered in a shadow root, so GitLab's styles do not reach it and its styles do not reach GitLab. It never covers one of GitLab's own controls, never moves GitLab's content, and stays under GitLab's own dialogs and menus. |
| **The panel does not look like GitLab** | It carries the Balto mark and Balto's colours, so a member always knows which tool is speaking and which tool an action goes to. |
| **Collapsible, and it remembers** | The panel collapses to a pill. Whether it is collapsed, and on which side it sits, is remembered in this browser. |
| **Quiet** | No sound, no animation in a loop, no pop-up over the page. The toolbar icon carries at most one small mark. |
| **Accessible** | The same rules as the app ([foundations](foundations.md), section 11). The panel is a labelled region reachable by keyboard after GitLab's main content. It never takes focus when the page loads. |

---

## X1 Popup

**Where:** the extension's toolbar icon, 360 px wide · **Use cases:** UC-23 main flow steps 3 to 5, A1, A3, E1, E2, E3 · UC-24 main flow step 5, A5, A6, E1 to E6 · UC-21 step 1 · UC-01 step 8, A2, A5, E3, E7, E8 · **Phase:** 0

**Purpose.** Tells the member whether their browser is feeding Balto, and offers the few things only the extension can do: connect, allow an address, track a project, import history.

```text
Connected
┌──────────────────────────────────────┐
│ ◖ Balto                 ⚙   Open ↗   │
├──────────────────────────────────────┤
│ ● Connected as Teo · Payments        │
│   GitLab user @teo                   │
│                                      │
│ Synced 12 MRs, just now              │
│   payments-api             8 open    │
│   payments-web             4 open    │
│ Reader up to date · GitLab 18.5      │
├──────────────────────────────────────┤
│ This page                            │
│ infra-modules is not tracked.        │
│ ┌──────────────────────────────────┐ │
│ │  Track this project in Balto     │ │
│ └──────────────────────────────────┘ │
├──────────────────────────────────────┤
│ History                              │
│ payments-api · last 90 days          │
│ ▓▓▓▓▓▓▓░░░░░░  61 of 140 MRs         │
│ Keep this tab open until it is done. │
├──────────────────────────────────────┤
│ Refresh in the background      [on]  │
│ Re-reads open MRs every 10 minutes   │
│ while Chrome runs.                   │
└──────────────────────────────────────┘

Not connected
┌──────────────────────────────────────┐
│ ◖ Balto                              │
├──────────────────────────────────────┤
│ This browser is not connected        │
│ Nothing is read and nothing is sent. │
│                                      │
│ Balto's address                      │
│ ┌──────────────────────────────────┐ │
│ │ https://balto.company.com        │ │
│ └──────────────────────────────────┘ │
│ The address your team opens Balto at.│
│ ┌──────────────────────────────────┐ │
│ │        Connect to Balto          │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Or paste an API token                │
│ ┌──────────────────────────┐ ┌─────┐ │
│ │ balto_••••••••••••       │ │ Use │ │
│ └──────────────────────────┘ └─────┘ │
│ Create one in Balto under Settings,  │
│ API tokens.                          │
└──────────────────────────────────────┘

Needs attention: one block replaces the status
┌──────────────────────────────────────┐
│ ◖ Balto                 ⚙   Open ↗   │
├──────────────────────────────────────┤
│ ▲ Your token expired or was revoked  │
│   Nothing is being sent.             │
│ ┌──────────────────────────────────┐ │
│ │            Reconnect             │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

**Content**

- **Header.** The Balto mark, a gear that opens the options page (X2), and "Open", which opens the Balto app.
- **Balto's address**, while not connected. The extension holds no built-in address: Balto runs on the company's own server, at an address only the member knows. The field is normalised like the GitLab address (scheme, host, optional port and sub-path, no trailing slash). The first time, Chrome asks to allow the extension on it (UC-23 step 3). Once connected, the address shows under "Connected as", with "Change server" to connect this browser to another Balto. The field says where the address comes from: "The address you open Balto at in your browser."
- **Status block.** Who the browser is connected as, the team, and the GitLab user the extension found signed in (UC-23 step 4, UC-02 step 7).
- **Sync block.** The last sync in words, then one line per tracked project with its number of open MRs (UC-24 step 5). Then the reader's state and the GitLab version it read.
- **This page.** Shown only when the current tab has something to offer: an untracked project on the team's GitLab, a page where an address could be taken (X2), or a project whose history can be imported.
- **History.** One line per import with a progress bar and a count. The bar has the count as text, so it is not the only signal.
- **Background refresh.** A switch with one sentence saying what it does (UC-24 A5).
- The popup shows no MR titles. It is a status display, and the app is one click away.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Connect to Balto | Asks Chrome to allow the extension on Balto's address, then opens `/connect` on it in a new tab ([A7](screens-access.md#a7-connect-the-extension)). After the member confirms there, the popup shows "Connected as Teo". | UC-23 step 3, A1 |
| Paste a token, Use | Asks Chrome to allow the extension on Balto's address, calls the API there with the token and shows "Connected as Teo · Payments". The field is masked and is cleared after use. | UC-23 steps 3 and 4 |
| Reconnect | The same as "Connect to Balto". After reconnecting, the extension sends a fresh snapshot, and the popup says so: "Reconnected. Sent a fresh snapshot of 12 MRs." | UC-23 E1 |
| Track this project in Balto | Balto creates the project with its open MRs. The line becomes "Tracking infra-modules · 5 open". | UC-21 step 1, UC-24 A6 |
| Import history | Reads the MRs merged in the last 90 days through this browser, in portions, while Chrome runs; no GitLab tab needs to stay open. Offered for each tracked project once Chrome allows Balto on the GitLab address. A project the member cannot see in GitLab says so and is not imported. | UC-01 step 8, A5, E7, E8 |
| Refresh in the background, on or off | Turns the ten-minute re-read on or off for this browser | UC-24 A5 |
| Allow Balto on this address | Chrome's own permission question for the team's GitLab or Jira address | UC-01 A2 |
| Change server, under "Connected as" | Clears the token. The popup returns to "This browser is not connected", with Balto's address still in its field to change, and a new token for the new server. | UC-23, C3 token store |

**States**

Each state below replaces the status block with one block: a mark, one sentence saying what is wrong, one sentence saying what Balto does meanwhile, and at most one button.

| State | Text | Button | Flow |
|---|---|---|---|
| Token expired or revoked | "Your token expired or was revoked. Nothing is being sent." | Reconnect | UC-23 E1, UC-24 E4 |
| Pasted token not accepted | Under the field: "Balto does not accept this token." The same words for a wrong and an unknown token. | — | UC-23 E2 |
| Balto's address is wrong | Under the address: "Enter an address like https://balto.company.com." when malformed; "Balto does not answer at this address." when it does not answer, or answers as something else. Nothing is saved. | — | UC-23 E7 |
| Balto's address uses `http://` | A confirmation: "Your token and MR titles would travel unprotected to this address." with "Use it anyway". | — | UC-23 E7, UC-01 E4 |
| The member refused Chrome's question for Balto's address | "The extension cannot reach Balto without your permission. Click Connect again to allow it." | Connect to Balto | UC-23 step 3 |
| Token expires within seven days | A line under the status: "Your token expires on 29 Nov." | Connect again | UC-23 A3 |
| Not allowed on the team's address yet | "Allow Balto on `https://gitlab.company.com`? Your team's admin set this address." | Allow | UC-01 A2 |
| The member refused Chrome's question | "Balto is off for `gitlab.company.com`. To turn it on, click Allow again, or open Chrome's settings for this extension and choose Site access." | Allow | UC-01 E3 |
| No address set for the team | "Your team has not set its GitLab address yet." | Set the address (opens X2) | UC-01 |
| Not signed in to GitLab | "You are not signed in to GitLab. Balto cannot read your MRs and sends nothing." | Open GitLab | UC-24 E1 |
| Reader out of date | "Balto cannot read GitLab 18.6 yet: the MR page. That part is not sent, and nothing is guessed. Your admins were told." | — | UC-24 E2 |
| Balto cannot be reached | "Balto cannot be reached at balto.company.com. Keeping the latest state of 7 MRs for up to 24 hours." | Retry | UC-24 E3 |
| Slowed down | "Balto asked this browser to slow down. Next sync at 10:42." | — | UC-23 E3 |
| The extension is too old | "This version of the extension is out of date. Update it to keep syncing." | Update | C4, public API rules |
| A page outside the team's address or tracked projects | "This page: nothing is read here." No block is replaced. | — | UC-24 E5 |
| Reading a large project | "Reading 240 of 610 open MRs…" The sync line says "Synced" only when all were read. | — | UC-24 E6 |
| Import interrupted | "Stopped at 61 of 140. The baseline is partial." | Continue | UC-01 E7 |
| Import finished | "Imported 140 MRs from payments-api. Open the baseline in Balto." | Open | UC-01 step 9 |
| A project the member cannot see in GitLab | It is not listed, and cannot be imported from this browser. | — | UC-01 E8, UC-24 E7 |
| The member was removed from the team | As "Token expired or revoked". Reconnecting opens Balto, which no longer holds the team on that device and shows its start page. | Reconnect | UC-23 E4 |

**The toolbar icon**

| Icon | Meaning |
|---|---|
| The Balto mark in colour, no mark on it | Connected and synced. The tooltip reads "Synced 12 MRs, just now" (UC-24 step 5). |
| The Balto mark with a small amber "!" | Something needs the member: reconnect, allow an address, sign in to GitLab, reader out of date, Balto unreachable |
| The Balto mark in grey | Off: not connected, or the current page is not on the team's addresses |

The icon never shows a number. The count of MRs waiting on a member belongs to the app ([notifications](notifications.md), section 7).

**Never**

- The token after it was used. The field is masked, and the token stays in the extension's own storage, never in a page (AGENTS.md rule 20).
- An untracked project prompted on the page or on the icon. A company's GitLab holds many projects that are not the team's, so the offer to track one waits in the popup.
- MR titles, diffs or comment text.

---

## X2 Address setup

**Where:** the popup, and the options page · **Use cases:** UC-01 main flow steps 1 to 6, A1, A2, A3, A6, E1 to E5, E9 · **Phase:** 0

**Purpose.** Tells the extension where the team's GitLab and Jira are. An admin sets each address once, by typing it or by taking it from the page they are on. Every other member only allows it. The same two addresses are shown in the app's team setup ([S5](screens-team.md)).

```text
Options page, for an admin
┌──────────────────────────────────────────────────────────────────────┐
│ ◖ Balto extension                                                    │
│                                                                      │
│ Connection                                                           │
│  ● Connected as Teo · Payments · admin                [Disconnect]   │
│  Balto at https://balto.company.com                                  │
│                                                                      │
│ Where your team's tools are                                          │
│                                                                      │
│  GitLab address                                                      │
│  ┌──────────────────────────────────────────┐                        │
│  │ https://gitlab.company.com               │ [Take from current page]│
│  └──────────────────────────────────────────┘                        │
│  ✓ Allowed in this browser · set by Teo on 22 Nov                    │
│                                                                      │
│  Jira address (optional)                                             │
│  ┌──────────────────────────────────────────┐                        │
│  │                                          │ [Take from current page]│
│  └──────────────────────────────────────────┘                        │
│  Open a page of your Jira in the other tab, then click the button.   │
│                                                                      │
│  The addresses may be inside your company network. Only your browser │
│  opens them. Balto's servers never do.                               │
│                                                                      │
│ Refresh in the background                                    [on]    │
│ About                                                                │
│  Extension 0.4.0 · reader tested on GitLab 18.3 to 18.5              │
└──────────────────────────────────────────────────────────────────────┘

Popup, on a GitLab page, before any address is set
┌──────────────────────────────────────┐
│ ◖ Balto                 ⚙   Open ↗   │
├──────────────────────────────────────┤
│ Your team has not set its GitLab     │
│ address yet.                         │
│ ┌──────────────────────────────────┐ │
│ │     Take from current page       │ │
│ └──────────────────────────────────┘ │
│ Or type it in the options.           │
└──────────────────────────────────────┘

Confirmation
┌──────────────────────────────────────┐
│ Use this as your team's GitLab?      │
│                                      │
│ https://gitlab.company.com           │
│ This page says it is GitLab 18.5.    │
│                                      │
│ Everyone in Payments will be asked   │
│ to allow Balto on this address.      │
│ Chrome asks you next.                │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │        Use this address          │ │
│ └──────────────────────────────────┘ │
│                Cancel                │
└──────────────────────────────────────┘
```

**Content**

- **Two Fields:** "GitLab address" and "Jira address (optional)", each with a "Take from current page" button beside it. In the popup, only the button for the kind of page in the current tab is shown.
- **The confirmation** shows the base address the extension worked out, including a sub-path when there is one, for example `https://dev.company.com/gitlab`, and what the page says about itself. It names what happens next: every member is asked to allow it, and Chrome asks now.
- **Under each field,** one status line: whether this browser is allowed on the address, and who set it and when (UC-01 rules).
- **For a member who is not an admin** the fields are read-only text, with "Set by your team's admin".
- A typed address is tidied when the field loses focus: no trailing slash, no page path. The tidied form is what the field then shows (UC-01 rules).

**Actions**

| Action | Result | Flow |
|---|---|---|
| Take from current page | The extension checks that the page is GitLab, or Jira, works out the base address and shows the confirmation | UC-01 steps 1 to 3 |
| Use this address | Chrome's own permission question. When the admin allows it, the address is saved for the team, and the status line reads "✓ Allowed in this browser · set by Teo just now". | UC-01 steps 4 and 5 |
| The same, on a Jira page | Sets the Jira address | UC-01 step 6 |
| Type an address, Save | Saves it for the team. The status line reads "Not checked yet. Balto checks it on the first page it sees there." | UC-01 A1 |
| Allow Balto on `https://gitlab.company.com` | For a member whose team already has the address: one button, then Chrome's question. Nothing is typed. | UC-01 A2 |
| Take from current page, as a member, before any address is set | The address is sent as a proposal. The status line reads "Sent to your admins. Balto reads nothing until one of them confirms." | UC-01 A3 |
| Set a different address, as an admin | A Sheet asks "Is this the same GitLab at a new address?" with "Yes, the same installation: keep the projects and their history" and "No, a different installation". Every member's extension then asks them to allow the new address. | UC-01 A6 |

After the GitLab address is set, the popup offers the next steps on the right pages: "Track this project in Balto" on a project's MR overview, then "Import history" (X1, UC-01 steps 7 and 8).

**States**

| State | What the surface shows | Flow |
|---|---|---|
| The current page is not GitLab, or not Jira | "This page is not GitLab." Nothing is saved. The extension decides by what the page states about itself, not by its address. | UC-01 E1 |
| A browser page, a file, or a page the extension may not read | The button is disabled, with the reason next to it: "Chrome does not let extensions read this page." | UC-01 E2 |
| The member refuses Chrome's question | "Balto is off for this address. Click Allow to be asked again, or use Chrome's settings for this extension, Site access." The address stays saved for the team when an admin set it. | UC-01 E3 |
| A typed address is malformed, or has no scheme | Under the field: "Enter an address that starts with https://, for example https://gitlab.company.com". Not saved. | UC-01 E4 |
| A typed address starts with `http://` | A Sheet: "This address is not protected. Tokens and MR titles would travel unprotected." with "Use it anyway" and "Cancel". | UC-01 E4 |
| A typed address turns out not to be GitLab | On the first page the extension sees there: the status line reads "This address is not GitLab. Nothing is sent." with "Correct the address". The admin sees the same in team setup. | UC-01 E5 |
| A proposal is waiting for an admin | For the member: "Sent to your admins." For an admin: the proposed address with "Confirm" and "Reject". The admin's notification does the same ([notifications](notifications.md), section 4.2). | UC-01 A3 |
| Not connected | The fields are disabled: "Connect to Balto first." | UC-01 precondition |
| The address changed, and this browser has not allowed the new one | The "Allow" state of X1, naming the new address | UC-01 A6 |
| "No, a different installation" was chosen | Not defined by UC-01 A6. It needs a decision before this Sheet can be built: see the open point at the end of this document. | UC-01 A6 |

**Never**

- A built-in or suggested address. Both fields start empty, and the placeholder is `https://` only (AGENTS.md rule 21).
- Access to any address but the two the team set and Balto's own. Chrome's question names exactly one address ([C3](../architecture/c3-components.md#rules-about-the-extensions-structure), rule 7).
- A request for Chrome's permission without a click. Chrome grants it only on a click, and the button is that click.

---

## X3 Balto panel

**Where:** GitLab's MR page, on the team's GitLab address, in a tracked project · **Use cases:** UC-25 · UC-07 main flow, A1 · UC-10 step 3 · UC-22 A3, A12 · **Phase:** 1

**Purpose.** Lets the author choose who reviews, and lets the reviewer answer, without leaving GitLab. For everyone else it answers one question: whose move is it?

The panel is a card of 320 px, docked at the bottom right of the MR page, above the page and beside GitLab's content. It collapses to a pill.

```text
Author, ticket without a review plan
┌────────────────────────────────┐
│ ◖ Balto                 –   ↗  │
├────────────────────────────────┤
│ You hold it · Draft            │
│ No clock while it is a draft   │
│                                │
│ Who reviews PAY-123?           │
│ (•) Sparring                   │
│     ┌────────────────────────┐ │
│     │ Ana                  ▾ │ │
│     └────────────────────────┘ │
│     Your general sparring      │
│     partner                    │
│ ( ) Pool                       │
│ ( ) Anyone                     │
│ ┌────────────────────────────┐ │
│ │     Save review plan       │ │
│ └────────────────────────────┘ │
│ Then click GitLab's "Mark as   │
│ ready". Balto starts the       │
│ review.                        │
└────────────────────────────────┘

Author, after "Mark as ready"
┌────────────────────────────────┐
│ ◖ Balto                 –   ↗  │
├────────────────────────────────┤
│ (A) Ana holds it               │
│ ◔ 4 h left                     │
│ Ana is reviewing. She is your  │
│ sparring partner on PAY-123.   │
│                                │
│ GitLab shows no reviewer.      │
│ ┌────────────────────────────┐ │
│ │ Set Ana as reviewer in     │ │
│ │ GitLab                     │ │
│ └────────────────────────────┘ │
│                                │
│ Plan: Sparring · Ana    Change │
│ Seen just now                  │
└────────────────────────────────┘

Reviewer
┌────────────────────────────────┐
│ ◖ Balto                 –   ↗  │
├────────────────────────────────┤
│ Waiting on you                 │
│ ◔ 2 h left                     │
│ You are Sam's sparring partner │
│ on PAY-123.                    │
│                                │
│ I'll review                    │
│ ┌────────┬─────────┬─────────┐ │
│ │ Within │ By end  │Tomorrow │ │
│ │ 1 hour │ of day  │ morning │ │
│ └────────┴─────────┴─────────┘ │
│ ┌────────────────────────────┐ │
│ │       Can't review         │ │
│ └────────────────────────────┘ │
│ Seen just now                  │
└────────────────────────────────┘

Anyone else                        Collapsed
┌────────────────────────────────┐  ┌──────────────────────┐
│ ◖ Balto                 –   ↗  │  │ ◖ Ana · ◔ 4 h left   │
├────────────────────────────────┤  └──────────────────────┘
│ (A) Ana holds it               │
│ since 10:02 · ◔ 2 h left       │
│ Plan: Sparring · Ana           │
│ Seen 4 min ago                 │
└────────────────────────────────┘
```

**Content**

- **Header.** The Balto mark, a collapse control, and "Open in Balto", which opens the MR card (`/mr/{id}`) in a new tab.
- **First line: the holder chip.** Whose move it is: a person, "You", "Pipeline" or "Nobody" ([foundations](foundations.md), section 7.4).
- **Second line: the clock chip,** with the state and words the API returned (section 7.3). A draft has no clock and says so.
- **The reason line** wherever Balto picked a person: "You are next", "Ana is your sparring partner on PAY-123", "Ben: 0 reviews today, 3 this week" (section 7 catalogue, UC-05 step 5).
- **The review plan,** as one line with its mode and people, and "Change" for the author or lead.
- **The last-seen stamp** at the foot (section 7.5). On this page it is usually "Seen just now", since opening the page is an observation (UC-24 A1).
- **AI findings** appear for everyone as counts in the first line's detail, for example "AI: 4 answered, 0 open". For the author with open findings the holder line reads "You hold it · Answer 3 AI findings" (UC-16 step 3).
- **The collapsed pill** shows the holder and the clock chip, and expands on a click or with Enter.

**The panel by viewer**

| Viewer | The panel shows | Flow |
|---|---|---|
| The author or lead, ticket without a review plan | The question "Who reviews PAY-123?" with Sparring, Pool and Anyone. Sparring is selected and prefilled with the author's general sparring partner when they have one; otherwise Anyone is selected. | UC-25 step 2, UC-22 A12 |
| The author or lead, ticket with a plan | The plan as one line, and "Change", which opens the same choice for this MR only | UC-25 A1, UC-22 A3 |
| The author, after the MR is ready | "Ana is reviewing, 4 h left", and "Set Ana as reviewer in GitLab" when GitLab's reviewer field shows someone else or nobody | UC-25 steps 6 and 7 |
| The author, when it is their move | The holder line with the next action: "Answer 3 AI findings", "Fix the pipeline", "3 open threads". With changes pushed: "Hand back to Ana". | UC-16 step 3, UC-10 step 3 |
| The reviewer | "Waiting on you, 2 h left", the three commitments and "Can't review" | UC-25 A4, UC-07 |
| Anyone else, including a member who is neither author nor lead | Who holds the MR and since when, and the plan. Nothing can be changed. | UC-25 A5, E6 |

**Actions**

| Action | Result | Flow |
|---|---|---|
| Choose Sparring, Pool or Anyone, then Save review plan | The extension sends the plan with the people chosen, the MR's link, and the Jira key and link. The panel shows the plan as one line. Pool opens a list of the project's members with at least two to tick. | UC-25 steps 2 and 3, UC-22 |
| GitLab's own "Mark as ready" | Not a panel control. The extension notices the click, waits until GitLab shows the MR as ready, and reports it. The panel then shows the pipeline or the reviewer as holder. Balto does not wait its usual five minutes, because the author has just chosen. | UC-25 steps 4 to 6, UC-24 A2 |
| Set Ana as reviewer in GitLab | The extension sets the reviewer field in the page, as the author. It then reads the page again, and the line disappears when GitLab shows Ana. | UC-25 step 7 |
| Change | Opens the choice again for this MR. It overrides the ticket's plan for this MR only. | UC-25 A1, UC-22 A3 |
| Within 1 hour, By end of day, Tomorrow morning | Records the commitment. The clock chip becomes "You: by 15:00" and the author is told. One commitment per round. | UC-07 A1 |
| Can't review | The panel's content is replaced by the reason (no capacity, wrong person, away; optional) and the proposed next reviewer with "Hand off to Ben" and "Pick someone else". After confirming: "Handed off to Ben. Ben and Sam were told." | UC-07 main flow, A3 |
| Hand back to Ana | Starts a new round with the same reviewer | UC-10 step 3 |
| Open in Balto | The MR card in the app, in a new tab | — |
| Collapse, expand, move to the other side | Changes only how the panel is shown in this browser | — |

Reviewing, approving and merging are done with GitLab's own controls on the same page. When the reviewer submits a review or approves, the extension reports what GitLab shows afterwards, and the panel changes to the new holder (UC-24 A2).

**States**

| State | What the panel shows | Flow |
|---|---|---|
| Draft | "You hold it · Draft" and "No clock while it is a draft". The review plan can already be chosen. | UC-25 main flow, A3 |
| Back to draft | "Draft · the clocks are stopped. Ana keeps the review." | UC-25 A3 |
| Opened as ready | The same as after "Mark as ready". The first observation starts the flow. | UC-25 A2 |
| Automated checks running | "Pipeline holds it · Checks running". No clock. | UC-25 step 5, UC-16 |
| "Mark as ready" did not take effect | The panel keeps the draft state. Nothing is reported as ready. | UC-25 E1 |
| Not connected | Only: "Connect to Balto to see who holds this MR", with "Connect to Balto" | UC-25 E2 |
| A chosen person is not a member, or not allocated to the project | Under the choice, the API's reason: "Mia is not allocated to payments-api." The plan is not saved. | UC-25 E3 |
| The author names themselves | The same, with "You cannot review your own MR." | UC-22 E4 |
| No Jira key on the MR | The question reads "Who reviews this MR?" with the line "No Jira ticket. This plan is for this MR only." and a link "Give the work a title to use it for more MRs". | UC-25 E4, UC-22 A5 |
| Setting the reviewer in GitLab failed | "Could not set the reviewer in GitLab. Ana is still the reviewer in Balto and was already told." with "Try again" | UC-25 E5 |
| GitLab shows a different reviewer than Balto named | The panel follows the API, which follows GitLab: "Ben holds it". | UC-05 E2 |
| Nobody is eligible | "Nobody holds it · Needs reviewer", with the API's reason, for example "Ana is back Mon" | UC-05 E1 |
| Nobody else can take a hand-off | The hand-off is refused with the reason, and the panel offers the commitments again | UC-07 E1 |
| The MR changed while a choice was open | The API refuses, and the panel shows the new state: "Approved a moment ago. Nothing was changed." | [Foundations](foundations.md), section 9 |
| The reader is out of date | "Balto cannot read this page on GitLab 18.6. Showing what it knew at 09:40." Actions that do not depend on the page still work. | UC-24 E2 |
| Balto cannot be reached | The last known holder and clock with their age, and "Balto cannot be reached". Actions are disabled. | UC-24 E3 |
| Loading | A skeleton of two lines, shown only after 300 ms | [Foundations](foundations.md), section 7.1 |
| The project is not tracked, or the page is not an MR page | No panel at all | UC-24 A6, E5 |
| A narrow window, under 900 px | The panel starts collapsed | — |
| Merged or closed | "Merged at 11:20" or "Closed", with no actions. The panel starts collapsed. | UC-11 step 3 |

**Never**

- An approve, merge or comment control. The panel's one change to GitLab is setting the reviewer field, after a click (constitution article 4).
- AI findings as anything but counts, and never a notice about them to a reviewer (constitution article 20).
- Diff, file, comment or description text. The panel shows only what the API returned, and the API has no such field (constitution article 12).
- Another person's response times. "Since 10:02" is this MR's own timeline, which every member can read on the MR card (constitution article 5).
- A click treated as a result. After "Mark as ready" or "Set as reviewer", the panel shows what GitLab shows, not what the click meant to do (AGENTS.md rule 19).

---

## What the extension surfaces never do

| Never | Why | Source |
|---|---|---|
| Approve, merge or comment in GitLab | GitLab holds the one approval record | Constitution article 4; C3 extension rule 5 |
| Change GitLab without a click, or in any way other than the reviewer field | The same | Constitution article 4; C3 extension rule 5 |
| Work out a holder, a clock or an eligible reviewer | Rules live in the backend only | Constitution article 13; C3 extension rule 1 |
| Show or send diffs, file contents, comment text or description text | Balto handles metadata only | Constitution article 12; C3 extension rule 4 |
| Show a guess when a page cannot be read | Silent is better than wrong | Constitution article 10; C3 extension rule 2 |
| Report a click as a change | Only what GitLab shows afterwards counts | C3 extension rule 3 |
| Show, log or expose the API token, or place it in a web page | A token acts as its member | Constitution article 15; C3 extension rule 6 |
| Suggest or contain a GitLab or Jira address | Both are the team's own data | C3 extension rule 7; UC-01 rules |
| Ask Chrome for access without a click, or to more than the team's addresses | Least privilege | Constitution article 15; C3 extension rule 7 |
| Expand AI findings, or tell a reviewer about one | AI output goes to the author first | Constitution article 20 |
| Show another person's speed numbers, or the reason for anyone's time off | Individual numbers are private | Constitution article 5 |
| Interrupt: a sound, a pop-up over GitLab, a number on the icon | Attention is a fixed budget | Constitution articles 2 and 3 |

## Open point

UC-01 A6 says what happens when a changed address is the same installation: the projects and their history are kept. It does not say what happens when the admin answers that it is a different installation. The Sheet in X2 cannot be finished until the use case does.
