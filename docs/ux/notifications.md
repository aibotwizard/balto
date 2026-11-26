# Notifications

**Status:** draft for team review · 22 November 2026
**Read with:** [UX overview](README.md), [foundations](foundations.md), the [notification ladder](../use-cases.md#5-notification-ladder)

Balto's value on a phone is answering a notification in seconds. This document describes how that works in a web application: which browsers can push, how a member installs Balto and turns push on, what each notification says, the screen a notification opens, the inbox, and what happens when push is not available.

The rules about when a notification is sent (working hours, the daily cap, freshness, review windows) live in the backend's dispatcher and are not repeated here. This document covers what the member sees.

## 1. What a browser can do

Checked against the browser makers' documentation in November 2026. The sources are at the end.

| Where | Push | Needs installing | Buttons on the notification | Badge on the icon |
|---|---|---|---|---|
| Chrome and Edge on a computer | Yes | No | Two at most | Yes, when installed |
| Firefox on a computer | Yes | No | Two at most | No |
| Safari on a Mac | Yes | No | None | Yes, when added to the Dock |
| Chrome on Android | Yes | No, but recommended | Two at most | A dot, set by Android |
| iPhone and iPad | Yes | **Yes: "Add to Home Screen"** | None | Yes |

Three consequences shape the design:

1. **Buttons are a shortcut, never the only way.** Every notification opens the action screen (section 5), where all of its actions are. Where the browser shows buttons, they lead to the same actions faster.
2. **Installing is part of setup on an iPhone.** A browser tab on iOS cannot receive push at all, and may ask for permission only after a tap.
3. **A member may have no push.** The inbox (section 6) and, from Phase 2, chat cover that case. The app says clearly when push is off.

## 2. Channels

| Channel | Carries | From |
|---|---|---|
| **Browser push** | Every row of the ladder marked "push" in section 4 | Phase 1 |
| **Inbox** in the app | Everything that was pushed, and the items marked "inbox only" | Phase 1 |
| **Chat** direct message and one announcement per MR | The same notifications as push, for members who chose chat | Phase 2 |

Balto sends no mail of any kind: no invitations, no links and no notifications (use cases, section 5).

A member chooses push, chat or both in Settings (S2). With neither, the member is "unreachable": they see a warning on Home, and admins see them under Attention (UC-02 E5).

## 3. Installing Balto and turning push on (N3)

**Route:** `/settings/notifications`, and step 2 of first-run setup (A6) · **Use cases:** UC-02 step 5, A2, E4, E5 · **Phase:** 1

The screen looks at the browser it runs in and shows one of six states for **this device**.

| State | When | What the screen shows |
|---|---|---|
| **Ready to ask** | Push is supported and permission was never asked | What Balto sends, and "Turn on notifications" |
| **Needs installing** | An iPhone or iPad, in a Safari tab | The three steps of section 3.2 |
| **On** | Permission granted and the device is registered | "Push is on for this device", "Send a test", and the device list |
| **Blocked** | The member, or the browser, refused | "Push is off", and how to allow it in this browser's settings |
| **Not supported** | The browser has no Web Push, or it is switched off by policy | "This browser cannot receive push. Balto uses the inbox and chat." |
| **Lost** | The browser dropped the registration | Balto registers again by itself when the app is next opened. Nothing is shown unless that fails. |

### 3.1 Asking for permission

```text
┌──────────────────────────────────────┐
│ ‹  Notifications                     │
│                                      │
│ Get told when it is your move        │
│                                      │
│ Balto sends you a notification when: │
│  • a review is assigned to you       │
│  • an MR of yours is past target     │
│  • someone asks you to be a          │
│    sparring partner                  │
│                                      │
│ At most 3 a day, only in your        │
│ working hours. Urgent MRs are the    │
│ exception.                           │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │      Turn on notifications       │ │
│ └──────────────────────────────────┘ │
│           Not on this device         │
└──────────────────────────────────────┘
```

- **The browser's question appears only after the member taps "Turn on notifications".** Never on page load, never on a timer. A refusal in the browser's dialog is usually permanent, so Balto explains first.
- The numbers on the screen ("3 a day") come from the team's working agreement.
- "Not on this device" is a real choice. It is remembered on the device, and the app does not ask again. Settings keeps the option.
- After permission is granted, Balto sends one test notification at once: "Push works on this device".

### 3.2 On an iPhone or iPad

```text
┌──────────────────────────────────────┐
│ ‹  Notifications                     │
│                                      │
│ Add Balto to your Home Screen        │
│ On an iPhone, notifications work     │
│ only for apps on the Home Screen.    │
│                                      │
│  1  Tap the Share button  ⬆︎          │
│     at the bottom of Safari          │
│                                      │
│  2  Choose "Add to Home Screen"      │
│                                      │
│  3  Open Balto from the Home Screen  │
│     and paste your device link there │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │      Copy a device link          │ │
│ └──────────────────────────────────┘ │
│ The installed app keeps its own      │
│ data, so it needs this link once.    │
│                                      │
│          Continue without push       │
└──────────────────────────────────────┘
```

- The steps are illustrated with the real Safari icons, and name the browser the member is in. In another browser on iOS, the first step is "Open this page in Safari".
- When Balto is opened from the Home Screen, the screen moves on to "Turn on notifications" (section 3.1) by itself.
- The installed app on iOS does not share the browser's storage, so it does not know the member's teams. "Copy a device link" makes a device link (UC-27 A1) and copies it; the member pastes it on the installed app's start page (A1), which opens the team there as the same member (UC-02 A5). This costs one paste on an iPhone only.

### 3.3 On Android and on a computer

Push works in a browser tab. Installing is offered, not required, because an installed app has its own window, its own icon with a badge, and opens Balto's links directly.

- On Chrome, Edge and Android, Home shows a quiet "Install Balto" entry in the avatar menu once the browser allows installing. It is never a pop-up.
- On Safari on a Mac the entry explains "File, Add to Dock".
- The entry disappears when Balto is installed or dismissed.

### 3.4 Team links, device links and the installed app

A join link or a device link opened from chat opens in the device's browser. On Android and on a computer with Balto installed, that is the app. On an iPhone it is Safari, which is not the installed app. So in the installed app on an iPhone the member pastes the link on the start page (A1, "Paste a team link"), or scans a device link's QR code with the camera and pastes it there. Pasting into an installed iPhone app has not been tested on a device yet.

### 3.5 Devices

```text
 This device
 ● iPhone, Balto on the Home Screen       Push on      [Send a test]

 Other devices
 ● Chrome on macOS · last used today      Push on      [Remove]
 ● Safari on iPad · last used 3 Nov       Push blocked [Remove]

```

Each browser where the member opened the team is a device (UC-02 A2). The list shows the kind of browser, when it was last used and its push state. "Remove" stops push to that device. To make Balto forget the team on this device, the member uses "Forget this device" in Settings (S1, UC-02 A4). For a lost or stolen device, an admin removes the member, which stops every token of theirs, and the member joins again (use cases, section 7).

## 4. The notifications

### 4.1 Anatomy

```text
 ┌───────────────────────────────────────────────┐
 │ ◖ Balto                                  now  │
 │ Review: Retry failed webhooks                 │  title: what it is, then the MR
 │ Sam · 96 lines · pipeline passed · 4 h left.  │  body: who, size, state, clock,
 │ You are next.                                 │        and the reason
 │ [ Review in GitLab ]      [ Can't review ]    │  buttons, where the browser has them
 └───────────────────────────────────────────────┘
```

| Part | Rule |
|---|---|
| Title | The kind of notification, a colon, the MR title. At most 50 characters; the MR title is cut, never the kind. |
| Body | Facts only, in the order: who, size, pipeline, clock, reason. At most 110 characters. |
| Icon | The Balto mark. No avatars. |
| Buttons | At most two. Defined per kind in section 4.2. |
| Tap | Always opens the action screen for this notification (section 5). |
| Identity | One notification per MR and person. A later notification for the same MR **replaces** the earlier one in place. |
| Sound and vibration | The device's default. Balto sets none. |
| Stays on screen | Only an Urgent notification asks to stay until dismissed, where the browser supports that. |

**Private notifications.** When the team hides MR titles in push (constitution article 12), the title is the kind alone and the body carries the reference: "A review is waiting on you" / "!131 · 96 lines · 4 h left". The action screen shows the full detail after it opens.

### 4.2 What each one says

"Direct" means the button completes the action in the background and the notification closes. Other buttons open the action screen at that action. If a direct action fails (offline, the member token stopped working, the MR changed), the action screen opens instead and explains.

| Moment (from the ladder) | To | Title and body | Button 1 | Button 2 |
|---|---|---|---|---|
| Reviewer assigned | Reviewer | **Review: {title}** · "{author} · {size} · {pipeline} · {time} left. {reason}" | Review in GitLab | Can't review |
| Handed back, new round | Reviewer | **Round {n}: {title}** · "{author} handed back. {time} left." | Review in GitLab | Can't review |
| Target missed, holder is the reviewer | Reviewer | **Past target: {title}** · "{author} has waited {time} of working time." | Commit: by end of day (direct) | Can't review |
| Target missed, holder is the author | Author | **Your move: {title}** · "{next action}. Waiting {time} of working time." | Open in GitLab | — |
| Target plus buffer | Author | **Still waiting: {title}** · "{reviewer} has not responded. {candidate} is available now." | Reassign to {candidate} (direct) | — |
| Commitment missed | Reviewer | **You committed to {time}: {title}** · "{author} is still waiting." | Review in GitLab | Can't review |
| Commitment missed | Author | As "Target plus buffer" | Reassign to {candidate} (direct) | — |
| Urgent MR | Reviewer | **Urgent: {title}** · "{author}: {reason}. {size} · {pipeline}." | Review in GitLab | Can't review |
| Automated checks leave something open | Author | **{next action}: {title}** · for example "Answer 3 AI findings" | Open in GitLab | — |
| Ready to merge (Phase 2) | Author | **Ready to merge: {title}** · "Approved by {reviewer}." | Merge in GitLab | — |
| Something blocks the merge (Phase 2) | Author | **Blocked: {title}** · "{gate}: {holder}" | Open in GitLab | — |
| Reassigned or taken over | Previous reviewer | **No longer yours: {title}** · "{who} reassigned it to {new reviewer}." | — | — |
| Low-lane MR merged (Phase 3) | Verifier | **Verify: {title}** · "Merged without a reviewer. {time} left." | Open in GitLab | Can't verify |
| Asked to be a sparring partner | The proposed partner | **{lead} asks you to spar on {key}** · "{ticket summary} · {project}" | Accept (direct) | Decline (direct) |
| First MR of a ticket with no review plan | The lead | **Who reviews {key}?** · "No answer means Anyone." | Anyone (direct) | Choose |
| A ticket's only sparring partner is off for more than three working days | The lead | **{partner} is off until {date}** · "Name a stand-in for {key}?" | Choose | — |
| Balto suggests a sparring partner (UC-05 A9) | The lead | **Name a sparring partner for {key}?** · "{reason: large MR, or third open MR}" | Choose | Not now (direct) |
| Last working day of the week | Each holder | **Before the weekend** · "{n} MRs wait on you." | — | — |
| A member proposes the GitLab or Jira address (UC-01 A3) | Admins | **Confirm the GitLab address** · "{member} proposes {address}" | Confirm (direct) | Open |
| The extension's reader is out of date | Admins | **The extension cannot read GitLab {version}** · "Some MR data is old." | — | — |

Inbox only, never pushed:

| Moment | To | Text |
|---|---|---|
| Reviewer assigned | Author | "{reviewer} is reviewing {title}" |
| A partner accepted or declined | The lead | "{partner} accepted as sparring partner on {key}" |
| A stand-in took an MR | The lead | "{member} is standing in for {partner} on {title}" |
| A developer joined | Admins | "{name} joined {team}" |
| The working agreement was published | Everyone | "The working agreement changed: {summary}" |
| An API token expires in seven days | The member | "{token name} expires on {date}" |
| The daily digest | Everyone | "{n} MRs are past target", opening the digest list |

The daily digest is the one item addressed to the whole team. In this design it is an inbox item, and from Phase 2 a chat post. It is not pushed, so it does not use up a member's daily cap. This is a proposal: see the [questions](README.md#6-questions-for-the-team).

## 5. The action screen (N1)

**Route:** `/act/{notification}` · **Use cases:** UC-06, UC-07, UC-08, UC-17, UC-22, the ladder · **Phase:** 1

The screen a notification opens. It shows the MR as it is **now**, not as it was when the notification was sent, and the actions that belong to this notification. It is built for one thumb.

```text
Compact
┌──────────────────────────────────────┐
│ ✕                                    │
│                                      │
│ Waiting on you                       │
│ !131 Retry failed webhooks           │
│ Sam · payments-api · PAY-123         │
│ 96 lines · ✓ pipeline · AI: 4 answered│
│                                      │
│ ◕ 1 h 15 min past target             │
│ Seen 3 min ago                       │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │       Review in GitLab  ↗        │ │
│ └──────────────────────────────────┘ │
│                                      │
│ I'll review                          │
│ ┌──────────┬────────────┬──────────┐ │
│ │ Within   │ By end     │ Tomorrow │ │
│ │ 1 hour   │ of day     │ morning  │ │
│ └──────────┴────────────┴──────────┘ │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │          Can't review            │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Open the MR card                     │
└──────────────────────────────────────┘
```

In Expanded and Wide the same content is a dialog over Home, with the MR selected behind it.

**What it shows, per kind of notification**

| Kind | Heading | Actions, in order |
|---|---|---|
| Review assigned, past target, urgent, new round | "Waiting on you" | Review in GitLab · Commit to a time (three choices) · Can't review |
| Still waiting (author) | "Waiting on {reviewer}" | Reassign to {candidate} · Pick someone else · Nudge · Mark urgent |
| Your move (author) | "Your move" | The next action in GitLab · Hand back |
| Ready to merge | "Ready to merge" | Merge in GitLab |
| Verify | "To verify" | Open in GitLab · Verified · Concern · Can't verify |
| Sparring request | "{lead} asks you to spar on {key}" | Accept · Decline. The ticket's open MRs are listed under it. |
| Who reviews? | "Who reviews {key}?" | Sparring · Pool · Anyone, as in the plan editor (R7) |
| Stand-in needed | "{partner} is off until {date}" | Choose a stand-in · Leave it to the next developer |
| Join request | "{name} asks to join" | Approve · Reject |
| Address proposal | "Confirm the GitLab address" | Confirm · Reject |

**Behaviour**

- "Can't review" continues on the same screen: the reason (optional), then the proposed next reviewer with "Hand off to Ben" (UC-07). It does not open a second screen.
- After an action, the screen confirms in one line ("Committed: by end of day. Sam was told.") and offers "Next: !124, about 40 lines" when something else waits (UC-06 step 6), or "Done".
- Which actions appear, and which are disabled with a reason, comes from the API, as everywhere.

**States**

| State | What the screen shows |
|---|---|
| Already handled | "You committed to 15:00 from another device." The MR's current state, and "Open the MR card". No action is repeated. |
| The MR moved on | "Merged 5 minutes ago. Nothing to do." or "Now with Ben." |
| The data is old | The last-seen stamp, "Check now", and the actions as usual. Balto does not hide an action because the data is old; the API refuses it if the MR changed. |
| The notification's team is not on this device | The start page (A1), then back here once the team is open. The notification's own text stays visible above it. |
| The notification belongs to another team on this device | The tab switches to that team ([navigation](navigation.md), section 2.1), then shows the screen. |
| Offline | The notification's own text, "You are offline", and Retry. |
| The team's member on this device is someone else | "This notification was for another member." |
| The notification is unknown or older than 30 days | "This notification is no longer available", and a link to Home. |

## 6. The inbox (N2)

**Route:** `/inbox` · **Use cases:** UC-02 A1, E4, the ladder · **Phase:** 1

The list of what Balto told this member. It is the fallback when push is off, and the record of what push delivered.

```text
Compact
┌──────────────────────────────────────┐
│ Inbox                    [Unread ▾]  │
├──────────────────────────────────────┤
│ Today                                │
│ ● Past target: Retry failed webhooks │
│   Sam has waited 4 h. · 10:02        │
│   [Review in GitLab] [Can't review]  │
│ ──────────────────────────────────── │
│ ● Sam asks you to spar on PAY-150    │
│   Payout reconciliation · 9:41       │
│   [Accept] [Decline]                 │
│ ──────────────────────────────────── │
│ ○ Ana is reviewing Split the ledger  │
│   writer · 9:15                      │
│                                      │
│ Yesterday                            │
│ ○ Ready to merge: Fix rounding ✓ done│
│ ○ Daily digest: 2 MRs past target    │
└──────────────────────────────────────┘
```

- **Order:** newest first, grouped by day. Items that still need an answer stay on top of their day.
- **An item** has the same title, body and actions as its push notification. Tapping the item opens the action screen.
- **Handled items** show the outcome ("committed to 15:00", "handed off to Ben", "merged") instead of actions. An item is never offered again once its MR moved on.
- **Unread** is cleared by opening the item or acting on it, on any device. There is no "mark all as read" for items that still need an answer.
- **Held notifications.** After time off, the held notifications arrive as one summary item (UC-12 E5): "While you were away: 4 updates", which expands.
- **Empty:** "Nothing new. Balto tells you here when it is your move."
- In Expanded and Wide the inbox is a 400 px panel that opens from the sidebar, over the content.

The inbox keeps 30 days.

## 7. Badges and counts

One number is used everywhere: **how many MRs wait on me**. It is the count of "Waiting on me" on Home.

| Place | Shows |
|---|---|
| The app icon, where the platform has a badge | The number waiting on me. Cleared at zero. |
| The browser tab title | "(3) Balto" |
| Home in the sidebar | The same number |
| Inbox in the bottom bar and sidebar | Unread inbox items. A different number, with its own dot style, so the two are not confused. |

No other count is shown as a badge (foundations, principle P3).

## 8. Handled on one device, cleared on the others

A web application cannot silently remove a notification from a device where it is not running. The design accepts this:

- **Where Balto is open,** in a tab or as an installed app, the notification closes within seconds of being handled elsewhere, and the badge updates.
- **Where Balto is not running,** the notification stays in the notification centre until the next notification for the same MR replaces it, or the member dismisses it.
- **Tapping an old notification** opens the action screen in its "Already handled" or "The MR moved on" state. Nothing can be done twice.
- **Editing in place** works everywhere: a later notification for the same MR replaces the earlier one instead of adding a second.

This narrows one rule of the ladder ("a notification handled on one device clears on all of them"). The proposed wording is in the [amendments](README.md#5-amendments-to-other-documents).

## 9. When Balto stays quiet

The member should be able to see why nothing arrived. These states are shown in the app; none of them is a push.

| Situation | Where it shows | Text |
|---|---|---|
| A reminder is held because the MR's data is old (UC-09 E2) | Clock chip on the row, MR card | "Reminder held: last seen 2 h ago" |
| The holder reached the daily cap (UC-08 E1) | The author's Nudge sheet | "Ana has had 3 reminders today. Your nudge arrives tomorrow at 9:00." |
| The holder is in a review session (UC-09 A3) | The author's MR card | "Ana is in a review session. Reminders wait until it ends." |
| Review windows (UC-12 A4) | S2, and the reason line on the author's MR card | "Ana gets notifications at 9:30, 13:30 and 16:30." |
| Outside working hours | The author's MR card | "Paused: Ana is back Mon" |
| Delivery failed on every channel (UC-09 E1) | The author's MR card | "Couldn't reach Ana", with the reassign offer |
| This member has no working channel (UC-02 E5) | A warning card on Home, S2 | "Balto cannot reach you. Turn on push or connect chat." |

## 10. Settings for notifications (S2)

**Route:** `/settings/notifications` · **Use cases:** UC-02, UC-12 A4 · **Phase:** 1

```text
Expanded
┌──────────────────────────────────────────────────────────────────────┐
│ Notifications                                                        │
│                                                                      │
│ How Balto reaches you                                                │
│  ☑ Push on my devices          2 devices on                          │
│  ☐ Chat direct message         Not connected          [Connect]      │
│                                                                      │
│ This device                                                          │
│  ● Chrome on macOS             Push on                [Send a test]  │
│                                                                      │
│ Other devices                                                        │
│  ● iPhone, Home Screen app     Push on · used today   [Remove]       │
│                                                                      │
│ When                                                                 │
│  Review windows   09:30 · 13:30 · 16:30               [Change]       │
│  Non-urgent notifications arrive at the next window.                 │
│                                                                      │
│ Set by your team                                                     │
│  At most 3 reminders a day · MR titles are hidden in push            │
│                                                                      │
│ [ Sign out everywhere ]                                              │
└──────────────────────────────────────────────────────────────────────┘
```

- The top of the screen is the state machine of section 3 for this device.
- Review windows are edited in the calendar (T1) and linked from here.
- The team's settings are shown read-only, so a member knows why notifications look the way they do.
- There is no per-kind switch. The ladder is the team's agreement, not a personal preference.

## 11. What this asks of the backend

An earlier version of the architecture described native push. A web application changes the adapter, not the dispatcher.

| Topic | Change |
|---|---|
| Push adapter | Sends Web Push to each device's registration, using the standard protocol and Balto's own key pair. No vendor push SDK and no app-store account. |
| Device | A device is a browser registration: an endpoint and keys, stored with the member and removed when the browser reports it gone. |
| Payload | Encrypted end to end between Balto and the browser. The title-hiding setting still applies, because the text is shown on a lock screen. |
| Format | The notification is described as data (title, body, link, badge count), so Safari can show it without running code. Browsers without that feature show it through the service worker. |
| Direct actions | A button calls the app API from the service worker with the member token of the notification's team. No separate credential is stored for it. A service worker cannot read `localStorage`, so the device list must be readable there too, for example from IndexedDB; this is settled with T1.11. |
| A test notification | One new endpoint: send a test to this device. |
| Action screen | One read endpoint: the notification, the MR's current state, and the allowed actions. |

These are listed with the other proposed changes in the [amendments](README.md#5-amendments-to-other-documents).

## Sources

- [Sending web push notifications in web apps and browsers](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers), Apple
- [Web Push for Web Apps on iOS and iPadOS](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/), WebKit
- [Meet Declarative Web Push](https://webkit.org/?p=16535), WebKit
- [Badging for Home Screen Web Apps](https://webkit.org/blog/14112/badging-for-home-screen-web-apps/), WebKit
- [Notification: maxActions](https://caniuse.com/mdn-api_notification_maxactions_static), Can I Use
- [Display a badge on the app icon](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Display_badge_on_app_icon), MDN
- [Badging API](https://developer.chrome.com/docs/capabilities/web-apis/badging-api), Chrome for Developers
