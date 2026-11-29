# Screens: access

**Status:** draft for team review · 22 November 2026 · rewritten on 26 November 2026 for the self-hosted version: people join a team through its link, and a device keeps its teams
**Read with:** [UX overview](README.md), [foundations](foundations.md), [navigation](navigation.md), [notifications](notifications.md)

These are the screens a person sees before Home: the device's teams, creating a team, joining one through its link, opening a team on another device, the first-run setup and connecting the browser extension. They serve UC-02, UC-18, UC-19, UC-23 A1 and UC-27.

All of them are flows in the sense of [navigation](navigation.md), section 3.1: no bottom bar, no sidebar, one column, one primary button per step. In Expanded and Wide every screen here is the same content in a centred column of 480 px on the page background, with the logo above it. The wireframes therefore show Compact only.

```mermaid
flowchart TB
    visit(["Balto's address"])
    joinlink(["Join link<br/>/join/{team}#secret"])
    devicelink(["Device link<br/>/device/{team}#secret"])
    ext(["'Connect to Balto' in the extension"])

    a1["A1 Your teams on this device"]
    a2["A2 Create a team"]
    a3["A3 Join a team"]
    a4["A4 Open on this device"]
    a6["A6 First-run setup"]
    a7["A7 Connect the extension"]
    s5["S5 Team setup"]
    home["Home"]

    visit -- "no team on this device,<br/>or several" --> a1
    visit -- "one team, or the tab's team" --> home
    a1 -- "a team" --> home
    a1 -- "Create a team" --> a2
    a1 -- "Paste a team link" --> a3
    a1 -- "Paste a device link" --> a4
    joinlink --> a3
    devicelink --> a4
    a2 -- "the team is created" --> a6
    a3 -- "joined" --> a6
    a3 -. "the device is already in the team" .-> home
    a4 -- "opened" --> home
    a6 -- "step 3, in the extension" --> a7
    ext --> a7
    a7 --> a6
    a6 -- "creator of the team" --> s5
    a6 --> home
```

**How a person gets in.** Balto has no accounts, no passwords and sends no mail. A person is a member of a team because they created it (UC-18) or opened its join link (UC-02). Balto then gives the device a member token, which the device keeps in its device list with the team's name, the member's name and picture, and the join link. Every call of the web app carries the token of the team the tab shows. Another device of the same member gets its own token through a device link (UC-27 A1).

The screen IDs keep their numbers from the earlier version, so A6 and A7 are unchanged. A5, "Waiting for approval", no longer exists: there is no approval (UC-02).

---

## A1 Your teams on this device

**Route:** `/start` · **Use cases:** UC-27 main flow, A3, E2, E3 · UC-18 step 1 · UC-23 A6 · **Phase:** 0

**Purpose.** The start page. It lists the teams this device has created or joined, and offers to create a team or to open a link. It is where a device without a team lands, and where "All my teams" in the team switcher leads.

```text
Compact
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                Balto                 │
│                                      │
│ Your teams on this device            │
│ ┌──────────────────────────────────┐ │
│ │ (TA) Payments                  › │ │
│ │      as Teo Admin                │ │
│ ├──────────────────────────────────┤ │
│ │ (TA) Platform                  › │ │
│ │      as Teo Admin                │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │          Create a team           │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Have a link from a teammate?         │
│ ┌──────────────────────────────────┐ │
│ │ Paste a team link                │ │
│ └──────────────────────────────────┘ │
│              Open link               │
│                                      │
│ ──────────────────────────────────── │
│ Download the Balto extension for     │
│ Chrome                               │
└──────────────────────────────────────┘

Compact, no team on this device: the welcome page
┌──────────────────────────────────────┐
│ ◖ Balto                              │
│                                      │
│ CODE REVIEW FOR GITLAB TEAMS         │
│ Never wonder whose move it is        │
│ Balto names one person for every     │
│ merge request: the reviewer while it │
│ waits for a review, the author when  │
│ it is back with them. …              │
│ ┌──────────────┐                     │
│ │ Create a team│ Runs on your own    │
│ └──────────────┘ server. No sign-up. │
│ Got a link from a teammate? Just     │
│ open it: it takes you straight into  │
│ the team. Paste a team link          │
│                                      │
│ How it works                         │
│ ┌ 1 Create your team ──────────────┐ │
│ ┌ 2 Share its link ────────────────┐ │
│ ┌ 3 Add the extension ─────────────┐ │
│                                      │
│ CHROME EXTENSION                     │
│ Balto in GitLab, with the Chrome     │
│ extension                            │
│ ✓ See whose move it is on the MR     │
│ ✓ Take a review, or answer one       │
│ ✓ Set the reviewer with one click    │
│ ✓ Reads metadata only                │
│ ┌──────────────────────────────────┐ │
│ │ ✓ Works with your own Balto: in  │ │
│ │ its popup, type this server's    │ │
│ │ address, https://balto.company…  │ │
│ └──────────────────────────────────┘ │
│ [the install guide: Download, steps] │
│                                      │
│ Balto keeps its data on this server. │
│ Create your team                     │
└──────────────────────────────────────┘
```

**Content**

- **The list.** One row per team in the device list, most recently opened first: the member's picture or initials, the team's name, and "as" the member's first and last name. The list is read from the browser, never from the server (UC-27 rules).
- **"Create a team"**, the one filled button. With teams on the device it comes after the list, as "Create another team".
- **"Paste a team link".** Opening a team link is enough to join, so the field is not shown at first: a text button "Paste a team link" (with `aria-expanded`) opens one Field for a join link or a device link, and the button "Open the link". In the installed app the field is open from the start, because a link opened from chat lands in the browser there ([notifications](notifications.md), section 3.4). It accepts a paste with spaces around it.
- **Without a team, the welcome page.** A page wider than the access column: what Balto does, "Create a team", the paste button, "How it works" in three steps (create, share the link, add the extension), and the extension told as a reason to install it: what it adds in GitLab, that it reads metadata only, and that it works with the team's own Balto, whose address (this page's origin) it shows to type in the extension's popup. The install guide follows (UC-23 A6).
- **The extension.** "Download the Balto extension for Chrome" downloads `balto-extension.zip` from Balto's own address, with its version, and the steps to load it (UC-23 A6). With teams on the device it stands under the column.

**Actions**

| Action | Result | Flow |
|---|---|---|
| A team | Balto checks the member token and opens Home for that team in this tab. The team moves to the top of the list. | UC-27 steps 2 and 3 |
| Create a team | Opens A2 | UC-18 step 1 |
| Open link, with a join link | Opens A3 for that link | UC-27 A3, UC-02 |
| Open link, with a device link | Opens A4 for that link | UC-27 A3, A1 |
| Download the Balto extension for Chrome | Downloads the archive and shows the steps: unzip, open `chrome://extensions`, switch on Developer mode, "Load unpacked", choose the folder, then connect with a token | UC-23 A6 |

**States**

| State | What the screen shows |
|---|---|
| One team on the device, opened at `/` | Not shown: Home opens for that team (UC-27 step 1). `/start` itself always shows the page. |
| A team's member token no longer works | Opening it answers 401. The row is removed and a toast says "You are no longer in Payments. It was removed from this device." The page stays (UC-27 E2, UC-02 E6). |
| The pasted text is not a Balto link | Under the field: "This is not a team link. A team link looks like https://balto.company.com/join/…". |
| The pasted link belongs to another Balto address | Under the field: "This link is for the Balto at balto.other.com. Open it in the browser instead." Nothing is sent to either. |
| The link was pasted without the part after `#` | Under the field: "This link is not complete. Copy the whole link, including the part after #." |
| The browser keeps nothing | A line above the list: "This browser does not keep Balto's data, for example in a private window. A team you open here is forgotten when the window closes." Creating and joining still work for this window (UC-27 E3). |
| Offline | The list stays. Opening a team shows the team's last data with "Offline" ([navigation](navigation.md), section 11). Create and Open link are disabled with "You are offline". |

**Never**

- A team that is not in this device's list. The server is never asked which teams exist.
- A member token, on screen or in an address (UC-27 rules).

---

## A2 Create a team

**Route:** `/create-team` · **Use cases:** UC-18 · UC-19 step 1 · **Phase:** 0

**Purpose.** A developer creates a team and becomes its first admin. The flow has two steps and ends with the team's join link, ready to share.

| Step | Title | Flow |
|---|---|---|
| 1 | Create a team: the team's name, your name, your picture | UC-18 steps 2 and 3 |
| 2 | Share the team link | UC-18 steps 4 and 5, UC-19 step 1 |

```text
Compact, step 1
┌──────────────────────────────────────┐
│ ‹  Create a team         Step 1 of 2 │
│                                      │
│ Team name                            │
│ ┌──────────────────────────────────┐ │
│ │ Payments                         │ │
│ └──────────────────────────────────┘ │
│ Your teammates see it when they open │
│ the team link.                       │
│                                      │
│ About you                            │
│ First name                           │
│ ┌──────────────────────────────────┐ │
│ │ Teo                              │ │
│ └──────────────────────────────────┘ │
│ Last name                            │
│ ┌──────────────────────────────────┐ │
│ │ Admin                            │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Picture (optional)                   │
│  (TA)   Add a picture                │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │           Create team            │ │
│ └──────────────────────────────────┘ │
│ Balto has no passwords. This device  │
│ keeps your place in the team.        │
└──────────────────────────────────────┘

Compact, step 2
┌──────────────────────────────────────┐
│ Create a team            Step 2 of 2 │
│                                      │
│ ✓ Payments is ready                  │
│ You are its admin.                   │
│                                      │
│ Share the team link                  │
│ ┌──────────────────────────────────┐ │
│ │ https://balto.company.com/join/… │ │
│ └──────────────────────────────────┘ │
│ Whoever opens this link joins        │
│ Payments. Share it only in your      │
│ team's chat.                         │
│ ┌────────────────┐ ┌───────────────┐ │
│ │   Copy link    │ │     Share     │ │
│ └────────────────┘ └───────────────┘ │
│                                      │
│ Next: tell Balto where your GitLab   │
│ is. Type the address in team setup,  │
│ or take it from a GitLab page with   │
│ the extension in Chrome.             │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │             Continue             │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

**Content**

- **The step indicator** is text, "Step 1 of 2", with the step's title as the page heading. Step 2 has no Back, because the team exists.
- **Step 1.** Three Fields: "Team name" (`autocomplete="organization"`), "First name" (`autocomplete="given-name"`) and "Last name" (`autocomplete="family-name"`). Then the picture field, below. The line under the button says why there is no password.
- **The picture field.** The member's initials in a circle, and the text button "Add a picture", which opens the device's file chooser for PNG, JPEG or WebP. The browser crops the picture to a centred square and resizes it to 128 by 128 before anything is sent. The circle then shows it, with "Change" and "Remove". The same field is used in A3 and in Settings (S1). Without a picture, Balto shows the initials everywhere.
- **Step 2.** The join link in a read-only field, the line that says who it lets in, then what comes next. "Share" uses the device's share sheet and is shown where the browser has one. Otherwise only "Copy link" is shown, at full width.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Add a picture, Change, Remove | Edits the picture before it is sent. Nothing is sent yet. | UC-18 step 2 |
| Create team | Balto creates the team, makes the person its admin, and answers with a member token and the join link. The device adds the team to its device list. Nothing exists before this button. | UC-18 step 3 |
| Copy link, Share | Copies the join link, or hands it to the share sheet. A toast confirms "Link copied". | UC-18 step 4, UC-19 step 1 |
| Continue, step 2 | Opens A6. For the creator, A6 ends on team setup (S5) for the GitLab and Jira addresses. They can be typed there on any device; "Take from current page" needs the extension in Chrome on a computer. | UC-18 step 5, UC-01 |

**States**

| State | What the screen shows |
|---|---|
| A name is empty or longer than 100 characters | Under that field: "Enter a team name." or "Enter your first name.", and "Use at most 100 characters." Spaces at either end do not count (UC-18 E1). |
| The picture is refused | Under the picture: "This picture cannot be used. Choose a PNG, JPEG or WebP image." The rest of the form stays, and "Create team" still works without a picture (UC-18 E2). |
| The browser cannot read the chosen file | The same line as above. Nothing is sent. |
| This Balto allows no more teams | Under the button: "This Balto does not allow new teams. Ask its operator." Nothing is created (UC-18 E3). |
| Too many tries from this network | Under the button: "Too many tries. Try again at 10:45.", with the time from the answer. The button is disabled until then (UC-18 E4). |
| The person leaves before "Create team" | Nothing is created and nothing is kept on the server (UC-18 E5). The typed values stay in this tab for a reload. |
| Leaving step 2 without copying the link | Nothing is lost. The same link is in Settings, "Team link" (S1), on this device. |
| Offline at "Create team" | The button is disabled with "You are offline". The typed values stay. |

**Never**

- A hint that a team of the same name exists. Two teams may have the same name, and Balto does not reveal other teams.
- A GitLab or Jira address. Both are set in team setup or in the extension (UC-01), and never come prefilled (AGENTS rule 21).
- The member token. The device keeps it; no screen shows it.

---

## A3 Join a team

**Route:** `/join/{team}#{secret}` · **Use cases:** UC-02 steps 1 to 4, A3, A7, E1, E2, E3, E7, E9 · UC-19 step 3 · **Phase:** 0

**Purpose.** A developer opens the team's join link and becomes a member. The team's name is the first thing they see, so they know the link is the right one.

```text
Compact
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                                      │
│ Join Payments                        │
│ 6 members                            │
│                                      │
│ First name                           │
│ ┌──────────────────────────────────┐ │
│ │ Mia                              │ │
│ └──────────────────────────────────┘ │
│ Last name                            │
│ ┌──────────────────────────────────┐ │
│ │ Novak                            │ │
│ └──────────────────────────────────┘ │
│ Your teammates see this name.        │
│                                      │
│ Picture (optional)                   │
│  (MN)   Add a picture                │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │          Join Payments           │ │
│ └──────────────────────────────────┘ │
│ Balto has no passwords. This device  │
│ keeps your place in the team.        │
└──────────────────────────────────────┘

Compact, the link does not work
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                                      │
│ This link does not work any more     │
│                                      │
│ Ask a teammate for the current one.  │
│                                      │
│ Your teams on this device            │
└──────────────────────────────────────┘
```

**Content**

- **Opening the link.** The web app reads the team and the secret from the address; the secret is after the `#` and never reaches a server or a log. It sends both to Balto in the body of the preview request, and shows "Opening the link…" until the answer comes.
- **The heading** is the team's name and its number of members, from the preview: "Join Payments", "6 members" (UC-02 step 2). Nothing else about the team is shown before joining.
- **Two Fields,** first name and last name, with the same `autocomplete` as in A2, and the picture field of A2.
- **After joining,** A6 opens with the line "You review in payments-api and payments-web", naming the projects the new member was allocated to: all of the team's projects (UC-02 step 4).
- **On a phone** the link opens in the phone's browser, and the whole flow works there. Installing Balto on the Home Screen is offered in A6, step 2.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Add a picture, Change, Remove | As in A2 | UC-02 step 3 |
| Join Payments | Balto adds the member, allocates them to all of the team's projects, and answers with a member token. The device adds the team, with the join link, to its device list. A6 opens. | UC-02 step 4 |
| Your teams on this device, after a link that does not work | Opens A1 | — |

**States**

| State | What the screen shows |
|---|---|
| The link does not work | The second wireframe. The team does not exist, the secret is wrong, or the link was rotated: one screen and one sentence for all three. No team name, no form (UC-02 E1). |
| The link is not complete | The part after `#` is missing, for example because a chat tool cut it. "This link is not complete. Copy the whole link from the chat, including the part after #." Nothing is sent. |
| The device is already in this team | The device list holds the team: Home opens for it, with the toast "You are already in Payments on this device." Nothing is sent (UC-02 A3). |
| The name is taken | Under the last name: "Payments already has a Mia Novak. Add something that tells you apart, for example a middle initial." The values stay (UC-02 E2). |
| A name is empty or longer than 100 characters | Under that field, as in A2 (UC-02 E7). |
| The picture is refused | Under the picture, as in A2. "Join Payments" still works without it (UC-02 E3). |
| Too many tries from this network | "Too many tries. Try again at 10:45.", with the time from the answer. The form is disabled until then (UC-02 E9). |
| Offline | "Join Payments" is disabled with "You are offline". The typed values stay. |

**Never**

- Anything about the team when the link does not work: not its name, not whether it ever existed, and no difference between a wrong secret and an unknown team, in words or in timing (UC-02 E1).
- A list of members or projects before the person has joined.
- The secret in a request's address, a log line or a `Referer` header. It travels only in a request body.

---

## A4 Open on this device

**Route:** `/device/{team}#{secret}` · **Use cases:** UC-27 A1, A3, E1, E4 · UC-02 A2, A5 · **Phase:** 0

**Purpose.** A member opens a team on another device as themselves, with the device link they made in Settings on the first device. Nothing is typed.

```text
Compact
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                                      │
│ Opening Balto on this device…        │
│                                      │
└──────────────────────────────────────┘

Compact, the link does not work
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                                      │
│ This device link does not work       │
│ any more                             │
│                                      │
│ A device link works once, for 15     │
│ minutes. Make a new one in Settings  │
│ on your other device, under "Use on  │
│ another device".                     │
│                                      │
│ Your teams on this device            │
└──────────────────────────────────────┘
```

**Content**

- **Opening the link.** As in A3, the secret is read from after the `#` and sent in a request body. Balto answers with a new member token for the same member. There is no form and no button, because the member already said who they are on the other device.
- **After opening,** Home opens for the team with the toast "Payments is open on this device, as Teo Admin." The device adds the team to its device list without a join link (UC-19 A1). First-run setup is not shown again.

**States**

| State | What the screen shows |
|---|---|
| The link does not work | The second wireframe. The link is wrong, was used, or is older than 15 minutes; one screen for all (UC-27 E1). |
| The link is not complete | As in A3. |
| The device is already in this team | Home opens for the team with the toast "Payments is already on this device." The link is not used, so it still works on another device for its 15 minutes. |
| Too many tries from this network | "Too many tries. Try again at 10:45." (UC-27 E4) |
| An iPhone with Balto on the Home Screen | The installed app keeps its own storage, so the member opens the device link in it, by scanning its QR code with the camera or pasting it on A1 (UC-02 A5). |

**Never**

- A form to choose who to be. A device link is one member's, and nobody else's.

---

## A6 First-run setup

**Route:** `/welcome` · **Use cases:** UC-02 steps 5 to 7, A1, E4, E5 · UC-12 main flow step 2 · UC-19 E4 · UC-23 main flow, A1 · **Phase:** 0 for step 3, 1 for steps 1 and 2

**Purpose.** The first time a member opens a team, after creating or joining it, three short steps make Balto useful: when they work, how Balto reaches them, and their browser. Each step can be skipped, and each says what skipping costs.

| Step | Title | Flow | If skipped |
|---|---|---|---|
| 1 | When do you work? | UC-02 step 5, UC-12 | The prefilled values stand. They can be changed in the calendar (T1). |
| 2 | Get told when it is your move | UC-02 step 6 | No push on this device. With no chat either, Balto cannot reach the member (UC-02 E5). |
| 3 | Connect your browser | UC-02 step 7, UC-23 | Balto relies on teammates' browsers. Without a GitLab username the member gets no reviews (UC-19 E4). |

In Phase 0 only step 3 exists and the step indicator is not shown.

```text
Compact, step 1
┌──────────────────────────────────────┐
│ Welcome to Payments      Step 1 of 3 │
│ You review in payments-api and       │
│ payments-web.                        │
│                                      │
│ When do you work?                    │
│ Balto counts only these hours, and   │
│ never assigns you a review outside   │
│ them.                                │
│                                      │
│ Days                                 │
│ [Mon][Tue][Wed][Thu][Fri] Sat  Sun   │
│                                      │
│ Hours                                │
│ ┌────────────┐      ┌────────────┐   │
│ │ 09:00      │  to  │ 17:00      │   │
│ └────────────┘      └────────────┘   │
│ All times are Bern time.             │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │           Looks right            │ │
│ └──────────────────────────────────┘ │
│              Skip for now            │
└──────────────────────────────────────┘

Compact, step 3, in Chrome on a computer
┌──────────────────────────────────────┐
│ ‹  Welcome to Payments   Step 3 of 3 │
│                                      │
│ Connect your browser                 │
│ Balto learns about merge requests    │
│ from an extension in Chrome. It      │
│ reads titles, states and people from │
│ your team's GitLab pages. Never code │
│ and never comments.                  │
│                                      │
│  1  Install the Balto extension      │
│     ┌──────────────────────────┐     │
│     │   Install the extension  │     │
│     └──────────────────────────┘     │
│  2  Click its icon, enter this       │
│     address and choose "Connect to   │
│     Balto":                          │
│     https://balto.company.com        │
│                                      │
│ ○ Waiting for the extension…         │
│                                      │
│ Create a token by hand instead       │
│              Skip for now            │
└──────────────────────────────────────┘

Compact, step 3, on a phone or in another browser
┌──────────────────────────────────────┐
│ ‹  Welcome to Payments   Step 3 of 3 │
│                                      │
│ Connect your browser                 │
│ The Balto extension runs in Chrome   │
│ on a computer. Open Balto there to   │
│ connect it.                          │
│                                      │
│ Until then, tell Balto who you are   │
│ in GitLab, so you can be given       │
│ reviews.                             │
│                                      │
│ GitLab username                      │
│ ┌──────────────────────────────────┐ │
│ │ @teo                             │ │
│ └──────────────────────────────────┘ │
│ Balto cannot check this name. Your   │
│ extension corrects it when it        │
│ connects.                            │
│                                      │
│ Balto shows what your teammates'     │
│ browsers report until yours is       │
│ connected.                           │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │              Finish              │ │
│ └──────────────────────────────────┘ │
│              Skip for now            │
└──────────────────────────────────────┘
```

**Content**

- **Step 1.** The working days as seven toggle buttons and one pair of time fields, prefilled with Monday to Friday, 09:00 to 17:00. A line below says that all times are Bern time; there is no time-zone field. The sentence above them says why Balto asks (constitution article 7). Time off, review windows and anything finer are in the calendar (T1), not here.
- **Step 2.** The step embeds the notification screen N3 from [notifications](notifications.md), section 3, as its body. It is the same component with the same six states for this device: on most devices "Ready to ask" with "Turn on notifications", on an iPhone in a Safari tab the three steps of "Needs installing". The step adds only its heading, the step indicator, and "Skip for now" in place of "Not on this device". From Phase 2 a second row offers "Chat direct message" with "Connect".
- **Step 3, on a computer in Chrome.** Two numbered instructions, the Balto address to type in the extension (the address this page is open on, with a copy button), and a status line. The status line is live: "Waiting for the extension…", then "✓ Connected as Teo · GitLab user @teo". The step does not connect anything itself. The member starts the connection in the extension, which opens A7.
- **Step 3, elsewhere.** A phone has no extension, and other browsers have none yet. The step explains this, takes the GitLab username, and says plainly what Balto can and cannot know without the member's own browser.
- **The last step ends the flow.** Its button is "Finish", and it opens Home. For the creator of a team, it opens team setup (S5) instead.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Looks right | Saves the working days and hours. Step 2. | UC-02 step 5, UC-12 step 2 |
| Turn on notifications | The browser's permission question, then the device is registered and one test notification arrives. Step 3. | UC-02 step 6, A6 |
| The install steps on an iPhone | As in N3. The installed app keeps its own storage, so the member opens a device link in it (A4, UC-02 A5), and lands on step 2 again in its "Ready to ask" state. | UC-02 step 6, A5 |
| Install the extension | Downloads the extension and shows how to load it (UC-23 A6) | UC-02 step 7 |
| "Connect to Balto", in the extension | Opens A7. When A7 is confirmed, this step shows "Connected" and the button becomes "Finish". | UC-23 A1, UC-02 step 7 |
| Create a token by hand instead | Opens API tokens (S3). The member types Balto's address and pastes the token in the extension. | UC-23 main flow |
| Finish, with a GitLab username typed | Saves the username with the member | UC-19 E4, UC-20 A4 |
| Skip for now | The next step, or Home after step 3 | UC-02 A1 for step 2 |

**States**

| State | What the screen shows |
|---|---|
| No working day selected, or the end is before the start | Under the fields: "Choose at least one day." or "The end must be after the start." |
| Push refused in the browser's question | Step 2 shows the "Blocked" state of N3 and a "Continue" button. Home later shows "Push is off" (UC-02 E4). |
| Push not supported | Step 2 shows the "Not supported" state of N3 and "Continue". |
| Step 2 skipped and no chat connected | Before step 3, one Sheet: "Balto cannot reach you. Reminders to you would go nowhere, and your admin sees you as unreachable." with "Turn on notifications" and "Continue anyway" (UC-02 E5). |
| The extension is already connected | Step 3 opens in its "Connected" state. |
| Step 3 skipped with no GitLab username | The consequence is stated on the skip: "Without your GitLab username you get no reviews. You can add it in your profile." The member is listed as "GitLab user unknown" (UC-19 E4). |
| The member leaves in the middle | Saved steps stay saved. The next time the member opens the team on this device, the first step not yet done opens. Once all three were seen, `/welcome` redirects to Home. |
| A second device | First-run setup is not shown again. Push for that device is turned on in Settings (S2). |

**Never**

- The browser's permission question without a tap on "Turn on notifications" ([notifications](notifications.md), section 3.1).
- A field for a GitLab or Jira address. Those belong to the team, not to the member.
- A token value. An API token is shown once, on the API tokens screen only; a member token never.

---

## A7 Connect the extension

**Route:** `/connect` · **Use cases:** UC-23 A1, E4, E6 · UC-02 step 7 · **Phase:** 0

**Purpose.** The extension asks to act as the member. This screen is where the member agrees. It is opened by "Connect to Balto" in the extension, which already knows Balto's address (UC-23 step 3), never by a link the member could be sent.

```text
Compact
┌──────────────────────────────────────┐
│ ◖ Balto                              │
│                                      │
│ Connect this browser?                │
│                                      │
│ The Balto extension in Chrome on     │
│ macOS asks to act as you, Teo, in    │
│ Payments.                            │
│                                      │
│ It will be able to                   │
│ ✓ Sync: send MR observations, add    │
│   projects, create and change review │
│   plans                              │
│ ✓ Read: read your queue, your MRs    │
│   and the state of the team's MRs    │
│                                      │
│ Token name                           │
│ ┌──────────────────────────────────┐ │
│ │ Chrome on macOS                  │ │
│ └──────────────────────────────────┘ │
│ Expires                              │
│ ┌──────────────────────────────────┐ │
│ │ In 90 days                     ▾ │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │             Connect              │ │
│ └──────────────────────────────────┘ │
│                Cancel                │
│                                      │
│ You can revoke this in Settings,     │
│ API tokens, at any time.             │
└──────────────────────────────────────┘
```

**Content**

- **Who asks, and as whom.** The browser and system the request came from, the member's name and the team. The team is the one this tab has open. With several teams on the device, the team switcher above the screen changes it before connecting: one extension talks to one team with one token at a time (UC-23 rules).
- **The two rights**, with the wording of UC-23. The extension needs both, so they are shown as facts, not as choices.
- **The token's name**, prefilled with the browser and system, and its expiry: 90 days by default, one year at most (UC-23 step 2).
- **How to undo it.** One line naming the API tokens screen (S3).

**Actions**

| Action | Result | Flow |
|---|---|---|
| Connect | Balto creates an API token and hands it to the extension. The screen then reads "✓ Connected. You can close this tab." and the extension shows "Connected as Teo". The extension tells Balto which GitLab user is signed in to GitLab, and Balto stores that username with the member. | UC-23 A1, UC-02 step 7 |
| Cancel | Nothing is created. "Nothing was connected. You can close this tab." | — |

**States**

| State | What the screen shows |
|---|---|
| No team on this device | "Open your team in this browser first." with a link to A1. The request stays, and the screen comes back once a team is open. |
| Opened without a request from the extension | "Nothing asked to connect. Open the Balto extension and choose Connect to Balto." No Connect button. |
| The request has expired, or was already used | "This request has expired. Start again from the extension." |
| Ten active tokens | "You have ten active tokens. Revoke one before connecting." with a link to API tokens (S3). No Connect button (UC-23 E6). |
| The member was removed from the team | The member token answers 401: the device removes the team and shows A1 (UC-02 E6). No token is created (UC-23 E4). |
| Opened on a phone | "The extension runs in Chrome on a computer." This cannot happen by itself, since only the extension opens the route. |
| Offline | Connect is disabled with "You are offline". |

**Never**

- The token's value. It goes from Balto to the extension and is not shown, not placed in this page and not in its address (AGENTS rule 20).
- Rights the member does not have. A token can never do more than its member (UC-23 rules).
- A pre-ticked "connect" on arrival. The token is created only by the button.

---

## Rules that hold on all of these screens

| Rule | What it means here | Source |
|---|---|---|
| **One answer for every link that does not work** | A wrong team, a wrong secret, a rotated join link, a used or expired device link: the same screen, the same sentence, the same timing. Nobody can learn from a link whether a team exists. | UC-02 E1, UC-27 E1 |
| **Nothing about a team before the link works** | No name, no member count, no form until the preview has answered. | UC-02 E1 |
| **The secret stays out of addresses** | The secret of a join link or a device link is after the `#`. The web app sends it only in a request body, never in a request's address, so no server, proxy or log sees it. | UC-02 step 1 |
| **Nothing is created early** | A team exists only after "Create team", a member only after "Join", an API token only after "Connect". Leaving before that leaves nothing behind. | UC-18 E5 |
| **The member token is never shown** | The device keeps it in its device list and sends it in the `Authorization` header to Balto's own address only. No screen, address or copy button holds it. | UC-27 rules, AGENTS rule 20 |
| **Fields are filled by the browser** | `autocomplete` is set on every field: `organization`, `given-name`, `family-name`. There is no password field, so a password manager offers nothing to save. A paste is always accepted. | [Foundations](foundations.md), section 7.1 and 11 |
| **One primary button per step** | Each step has one filled button. Skip, Cancel and Back are text buttons. | [Foundations](foundations.md), principle P2 |
| **Errors sit under their field** | An error names the field's problem and the fix, is tied to the field for screen readers, and takes focus to the first field in error on submit. Values already typed are never cleared. | [Foundations](foundations.md), sections 7.1 and 8 |
| **Limits come from the API** | "Try again at 10:45" shows the wait the API returned in `Retry-After`. The app counts no attempts. | UC-02 E9, constitution article 13 |
| **Each step survives a reload** | The step and the typed values are restored. A finished flow replaces its history entry, so Back does not return to a filled form. | [Navigation](navigation.md), section 10 |
| **Phone and computer are the same flow** | Every screen here works at 320 px. The differences are step 3 of A6, where a phone has no extension, and an iPhone with Balto on the Home Screen, which keeps its own storage and is opened with a device link (A4). | UC-02 A5, plan section 4 |
