# Screens: access

**Status:** draft for team review · 22 November 2026 · sign-in revised on 25 November 2026 (Firebase Authentication, with Google or an emailed sign-in link, in place of the six-digit code)
**Read with:** [UX overview](README.md), [foundations](foundations.md), [navigation](navigation.md), [notifications](notifications.md)

These are the screens a person sees before Home: signing in, creating a team, joining one, the first-run setup and connecting the browser extension. They serve UC-02, UC-18, UC-19 and UC-23 A1.

All of them are flows in the sense of [navigation](navigation.md), section 3.1: no bottom bar, no sidebar, one column, one primary button per step. In Expanded and Wide every screen here is the same content in a centred column of 480 px on the page background, with the logo above it. The wireframes therefore show Compact only.

```mermaid
flowchart TB
    visit(["Visitor without a session"])
    invite(["Invite link"])
    ext(["'Connect to Balto' in the extension"])

    a1["A1 Sign in"]
    a2["A2 Check your inbox"]
    ok{{"Address verified<br/>by Google, or by opening<br/>the emailed link"}}
    a3["A3 Create a team"]
    a4["A4 Join a team"]
    a5["A5 Waiting for approval"]
    a6["A6 First-run setup"]
    a7["A7 Connect the extension"]
    s5["S5 Team setup"]
    home["Home"]

    visit --> a1
    a1 -- "Continue with Google" --> ok
    a1 -- "Email me a sign-in link" --> a2
    a1 -- "Create a team" --> a3
    a3 -- "step 1, with Google" --> ok
    a3 -- "step 1, by link" --> a2
    invite --> a4
    a4 -- "step 1, with Google" --> ok
    a4 -- "step 1, by link" --> a2
    a2 -- "the link is opened" --> ok
    ok -- "new team: name, domain, invite link" --> a3
    ok -- "joining: name and surname" --> a4
    ok -- "member, set up before" --> home
    ok -- "member, first time" --> a6
    ok -. "the address is in no team" .-> a1
    a4 -- "team has an allowed domain" --> a6
    a4 -- "no allowed domain" --> a5
    a5 -. "approved, told by email" .-> a1
    a3 --> a6
    a6 -- "step 3, in the extension" --> a7
    ext --> a7
    a7 --> a6
    a6 -- "creator of the team" --> s5
    a6 --> home
```

**How a person shows who they are.** Balto has no passwords. Since 26 November 2026 two more ways exist beside the two below, each shown only where the installation has it set up: "Continue with Microsoft", under the Google button, which opens Microsoft's window for the company's own work accounts (UC-02 A7), and "Email me a code", under the link button, which leads to A2b (UC-02 A8). Since 25 November 2026 Balto uses Firebase Authentication, with two ways: "Continue with Google", which opens Google's window, and "Email me a sign-in link", for which Firebase emails a link that works once. Either way Firebase hands the web app a proof, Balto's API checks it, and Balto starts its own session. With Google there is no A2: the person goes straight on.

---

## A1 Sign in

**Route:** `/signin` · **Use cases:** UC-02 main flow step 1, E1, E6 · **Phase:** 0

**Purpose.** A member shows who they are, with Google or with a sign-in link sent to their email. It is also where a signed-out visitor lands, so it says how to join and how to create a team.

```text
Compact
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                Balto                 │
│                                      │
│ Sign in                              │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │       Continue with Google       │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Or get a sign-in link by email:      │
│                                      │
│ Corporate email                      │
│ ┌──────────────────────────────────┐ │
│ │ teo@company.com                  │ │
│ └──────────────────────────────────┘ │
│ We email you a link that signs you   │
│ in. Balto has no passwords.          │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │     Email me a sign-in link      │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ──────────────────────────────────── │
│ New to Balto?                        │
│ To join a team, open the invite link │
│ your team's admin shared with you.   │
│                                      │
│ Create a team                        │
└──────────────────────────────────────┘
```

**Content**

- The button "Continue with Google", first, because it needs no email and no second screen.
- The line "Or get a sign-in link by email:", then one Field: "Corporate email", with `type="email"`, `autocomplete="email"`. The last address used on this device is prefilled.
- The help line under the field. It tells a first-time visitor what will happen and that there is nothing to remember.
- The button "Email me a sign-in link".
- Where Microsoft sign-in is set up: the button "Continue with Microsoft", second, under "Continue with Google".
- Where Balto can send mail: the button "Email me a code", under "Email me a sign-in link", and the line above the field reads "Or get a sign-in link or a code by email:".
- The block under the divider. Joining needs an invite link (UC-02 E1), so the screen says so instead of offering a "Join" button that could not work.
- When the visitor was sent here from another route, a line above the title names it: "Sign in to open !131".

**Actions**

| Action | Result | Flow |
|---|---|---|
| Continue with Google | Opens Google's window. When the person has chosen an account, Balto checks the proof and signs them in on this device. There is no A2. What follows is in A2, "After the address is verified". | UC-02 steps 1 to 3 |
| Email me a sign-in link | Firebase Authentication emails a link to the address. The link works once. Opens A2. | UC-02 steps 1 and 2 |
| Continue with Microsoft | Opens Microsoft's window, for the company's work accounts only. Then as with Google. | UC-02 A7 |
| Email me a code | Balto mails a six-digit code to the address. Opens A2b. | UC-02 A8 |
| Create a team | Opens A3 | UC-18 step 1 |

**States**

| State | What the screen shows |
|---|---|
| Any well-formed address, by link | A2 with "Check your inbox". The screen answers the same way whether the address belongs to a team or not, and the link is sent either way. |
| The address is verified and belongs to no team | "{address} belongs to no team. To join one, open the invite link your team's admin shared with you. Or create a team." No session starts. After Google it is shown here, under the buttons; after the link, on the link page. Only the owner of the address can get this far, so nobody can test which addresses are registered (UC-02 E1). |
| Malformed address | Under the field: "Enter an email address, for example name@company.com". Nothing is sent anywhere. |
| Google's window was closed | "Google's window was closed before you finished. Try again." The same for Microsoft's window, with its name. |
| The address already signs in another way | "This address already signs in another way here, not with Microsoft. Use that way." |
| The code could not be mailed | "We could not send the email. Try again in a few minutes, or sign in another way." (UC-02 E3) |
| A code was sent less than a minute ago, or five in the hour | "We just sent a code. Wait a minute before asking for a new one." or "Too many codes for this address for now. Try again in an hour, or sign in another way." (UC-02 E3) |
| The browser blocked Google's window | "Your browser blocked Google's window. Allow pop-ups for Balto, then try again." |
| Firebase Authentication cannot be reached | "The sign-in service cannot be reached. Check your connection and try again." The address stays in the field. People who are already signed in are not affected. |
| Too many requests | "Too many tries for now. Wait a few minutes, or continue with Google." The limit is Firebase's own; Balto keeps none for sign-in emails. |
| The day's sign-in emails are used up | "No more sign-in emails can be sent today. Continue with Google, or try again tomorrow." |
| Offline | The buttons are disabled with "You are offline". |
| A local run | The link and the code are offered, and no email is sent: see A2 and A2b. |
| Already signed in | The route redirects to Home. |
| The member was removed from the team | Not shown before the address is verified. See A2, "Removed member" (UC-02 E6). |

**Never**

- A message that tells a known address from an unknown one before the address is verified, in words, in timing or in which screen follows (constitution article 15).
- A password field, a code field, or a "Forgot password" link. Balto stores no passwords and no sign-in codes.
- The name of any team.

---

## A2b Enter your code

**Route:** `/signin/code` · **Use cases:** UC-02 A8, E1, E3, E8 · UC-18 · UC-19 · **Phase:** 0 · added on 26 November 2026

**Purpose.** The person asked for a code and types it here, on the device they want to sign in on. Typing it shows the address is theirs. It exists for people whose mail filter blocks or rewrites the sign-in link, and for a phone, where the code can be read on another device.

```text
┌──────────────────────────────────────┐
│ Enter your code                      │
│                                      │
│ We sent a 6-digit code to            │
│ teo@company.com. It works once,      │
│ for 10 minutes.                      │
│                                      │
│ Code                                 │
│ ┌──────────────────────────────────┐ │
│ │                                  │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │             Continue             │ │
│ └──────────────────────────────────┘ │
│                                      │
│ No email? Look in spam.              │
│ Send a new code in 0:60              │
│ Use a different address              │
└──────────────────────────────────────┘
```

**Content**

- One Code input (foundations, section 7): `inputmode="numeric"`, `autocomplete="one-time-code"`. It keeps digits only, so a paste with spaces works, and sends six digits without a button, once.
- "Continue", for a person who prefers a button.
- "Send a new code" after 60 seconds, and "Use a different address", which goes back to where the person came from.

**States**

| State | What the screen shows |
|---|---|
| Wrong, used or too old code | Under the field: "This code is wrong or no longer works. Check it, or ask for a new one." The field stays, to type it again. After five wrong tries only a new code helps (UC-02 E8). |
| Fewer than six digits and "Continue" | Under the field: "Enter the 6 digits from the email." Nothing is sent. |
| The address belongs to no team | The same sentence as on A1, under the field, once the code was right (UC-02 E1). |
| A new code was sent | "We sent a new code." The field is emptied. |
| A local run | Under the button: "This is a local run, so no email was sent. Your code is 123456". |
| No code was asked for in this browser | The person is sent to A1. |

---

## A2 Check your inbox

**Route:** `/signin/sent`, and `/signin/link?p=…&i=…` for the emailed link · **Use cases:** UC-02 steps 2 and 3, A2, A3, E1, E2, E3, E6 · UC-18 steps 2 and 3, A3, E1, E2 · UC-19 steps 3 and 4, A4, E3, E5 · **Phase:** 0

**Purpose.** The person asked for a sign-in link and is told where to look for it. Opening the link proves the address is theirs. Sign-in, creating a team and joining all pass through this one screen when the person chose the link. With Google it is not shown.

```text
Compact
┌──────────────────────────────────────┐
│ ‹                                    │
│                                      │
│ Check your inbox                     │
│                                      │
│ We sent a sign-in link to            │
│ teo@company.com. Open it on this     │
│ device, in this browser. It works    │
│ once.                                │
│                                      │
│ You can close this page: the link    │
│ opens Balto where you left off.      │
│                                      │
│ ──────────────────────────────────── │
│ No email? Look in spam for           │
│ noreply@….firebaseapp.com.           │
│ Send a new link in 0:59              │
│                                      │
│ Use a different address              │
└──────────────────────────────────────┘

Compact, the link opened in another browser
┌──────────────────────────────────────┐
│                                      │
│ Confirm your address                 │
│                                      │
│ Corporate email                      │
│ ┌──────────────────────────────────┐ │
│ │ teo@company.com                  │ │
│ └──────────────────────────────────┘ │
│ The address this link was sent to.   │
│ We ask because you opened it in      │
│ another browser.                     │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │             Continue             │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

**Content**

- The address, so a typing mistake is seen at once.
- Where to open the link: on this device, in this browser. Then the link page needs to ask nothing.
- The line that the page can be closed. The link carries what the person was doing (signing in, creating a team, or joining through which invite), so it continues there in a new tab.
- The sender address to look for (UC-02 E3). It is Firebase's own, `noreply@<project>.firebaseapp.com`, and comes from the installation's settings.
- The resend line, with a visible countdown from 0:59. After 60 seconds it becomes the button "Send a new link".
- There is nothing to type on this screen.
- After signing in, one line on the next screen's toast: "Signed in on this device. You stay signed in for 30 days of use." (UC-02 step 3)

**The email.** Firebase Authentication writes and sends it, from its own address. Balto does not write it and Balto's mail relay is not involved. It carries one sign-in link, which works once and points at `/signin/link` on Balto's address. It names Balto, and no team and no MR.

**The link page**, `/signin/link`. It shows "Signing you in" and then does the same as "Continue with Google" would have, in the browser that opened the link. When that is another browser than the one that asked, it first shows "Confirm your address", as drawn, because only the asking browser remembers the address.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Open the link in the email | `/signin/link` shows "Signing you in", Balto checks the proof and signs the person in, in the browser that opened the link. What follows is under "After the address is verified". | UC-02 step 3, A3 |
| Send a new link | Offered 60 seconds after the last one. Under it: "We sent a new link." | UC-02 E3, UC-18 E1, UC-19 E5 |
| Use a different address | Back to the screen that asked for the address | — |
| Continue, on "Confirm your address" | Goes on as "Open the link" above, with the typed address | UC-02 A3 |

**States**

| State | What the screen shows |
|---|---|
| Waiting to send again | "Send a new link in 0:42", counting down. It is text, not a disabled button, and is announced once, not every second. |
| Too many sign-in emails | Firebase refuses, and the screen shows its answer in Balto's words: "Too many tries for now. Wait a few minutes, or continue with Google." (UC-02 E3) |
| Opened without having asked for a link | The route redirects to A1. |
| A local run | Under the text: "This is a local run, so no email was sent. Open the sign-in link". The link opens the link page directly. |
| The link was already used, or has expired | On `/signin/link`: the title "This link did not work", then "This link has expired or was already used. Ask for a new one." with "Ask for a new link", which opens the screen that asked: A1, A3 step 1 or A4 step 1. |
| The link is not complete | On `/signin/link`: "This link is not complete. Ask for a new one." with "Back to sign in". |
| A different address is typed on "Confirm your address" | "This is not the address the link was sent to. Check it, or ask for a new link." |
| The proof is too old or is not confirmed | "That sign-in did not work or took too long. Try again." Balto refuses a proof when the person signed in with the provider more than 10 minutes ago, or when the provider does not confirm it. |
| The provider has not verified the address | "This address is not verified yet. Sign in another way." No session starts. |
| The link was opened in this browser, in another tab | That tab is signed in and goes on. This page can be closed, as it says. |
| The link was opened in a different browser | That browser asks for the address, then is signed in. This screen stays as it is. |
| An iPhone with Balto on the Home Screen | The emailed link opens in Safari, not in the installed app, and there is no code to type. The member uses "Continue with Google" in the installed app. See [notifications](notifications.md), section 3.4. Google's window inside an installed iPhone app has not been tested on a device yet. |

**After the address is verified**, by Google or by the link:

| State | What happens |
|---|---|
| A member who has set up their profile | Home, or the route they first asked for (UC-02 step 3). |
| A member signing in for the first time | A6. |
| Inside A3 and A4 | The flow continues with its next step (UC-18 step 3, UC-19 step 4). |
| Second device | Signing in adds the device. Nothing extra is asked (UC-02 A2). |
| The address belongs to no team, on sign-in | The refusal in A1. No session starts (UC-02 E1). |
| Removed member | "You are no longer a member of Payments. Contact Mia Novak, the team's admin." No session starts (UC-02 E6). It is shown only after the address is verified, so that it cannot be used to test addresses. |
| Creating a team, and the address already belongs to a team | The person is signed in to that team and lands on Home with "You are already in Payments. Signed in." (UC-18 A3) |
| Joining, and already a member of this team | The same: signed in, Home, "You are already a member of Payments." (UC-19 A4) |
| Joining, and the address belongs to another team | "This address already belongs to another team. One address can be in one team." No session for the new team starts (UC-19 E3). |
| Joining, and the address is not from the allowed domain | "This team accepts only @company.com addresses." No session starts (UC-19 E1). |
| Waiting for approval | A5 (UC-19 A1). |

**Never**

- A different screen, sentence or delay for an unknown address before it is verified (constitution article 15).
- A code to type, a password, a puzzle or a second factor to remember ([foundations](foundations.md), section 11).
- The proof, or the one-time part of the link, stored by Balto or kept in the browser. Firebase keeps no session in the browser either: Balto's own session is the only one.

---

## A3 Create a team

**Route:** `/create-team` · **Use cases:** UC-18 · **Phase:** 0

**Purpose.** A developer creates a team and becomes its first admin. The flow has four steps and ends with the invite link.

| Step | Title | Flow |
|---|---|---|
| 1 | About you: name, surname, then Google or the sign-in link (A2) | UC-18 steps 1 to 3 |
| 2 | Name your team | UC-18 step 4 |
| 3 | Who can join | UC-18 step 5, A1, A2 |
| 4 | Invite your developers | UC-18 steps 6 and 7 |

```text
Compact, step 1
┌──────────────────────────────────────┐
│ ‹  Create a team         Step 1 of 4 │
│                                      │
│ About you                            │
│                                      │
│ Name                                 │
│ ┌──────────────────────────────────┐ │
│ │ Teo                              │ │
│ └──────────────────────────────────┘ │
│ Surname                              │
│ ┌──────────────────────────────────┐ │
│ │                                  │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │       Continue with Google       │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Or get a sign-in link by email:      │
│                                      │
│ Corporate email                      │
│ ┌──────────────────────────────────┐ │
│ │ teo@company.com                  │ │
│ └──────────────────────────────────┘ │
│ We email you a link, to check that   │
│ the address is yours.                │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │     Email me a sign-in link      │ │
│ └──────────────────────────────────┘ │
│ Already in a team? Sign in           │
└──────────────────────────────────────┘

Compact, step 3
┌──────────────────────────────────────┐
│ ‹  Create a team         Step 3 of 4 │
│                                      │
│ Who can join Payments?               │
│                                      │
│ (•) Only people with these email     │
│     domains                          │
│     ┌────────────────────────────┐   │
│     │ company.com              ✕ │   │
│     └────────────────────────────┘   │
│     + Add another domain             │
│                                      │
│ ( ) Anyone with the invite link.     │
│     An admin approves each request.  │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │           Create team            │ │
│ └──────────────────────────────────┘ │
│ You can change this later in team    │
│ setup.                               │
└──────────────────────────────────────┘

Compact, step 4
┌──────────────────────────────────────┐
│ Create a team            Step 4 of 4 │
│                                      │
│ ✓ Payments is ready                  │
│ You are its admin.                   │
│                                      │
│ Invite your developers               │
│ ┌──────────────────────────────────┐ │
│ │ https://balto.web.app/join/7Qm…  │ │
│ └──────────────────────────────────┘ │
│ Works for 14 days · company.com only │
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

- **The step indicator** is text, "Step 3 of 4", with the step's title as the page heading. Back goes one step. Step 4 has no Back, because the team exists.
- **Step 1.** Two Fields, name (`autocomplete="given-name"`) and surname (`autocomplete="family-name"`), then the same two ways as on A1: "Continue with Google", or the corporate email and "Email me a sign-in link". With the link, A2 is shown and the flow continues at step 2 when the link is opened. With Google it continues at once.
- **Step 2.** One Field, "Team name", with the help line "Your developers see this name on the invite link." When the link was opened in another browser than the one that asked, this step also asks for name and surname, because that browser does not have them.
- **Step 3.** Two choices. The first is selected and prefilled with the domain of the creator's own address (UC-18 step 5). Several domains can be listed (A2). The second choice says in its label what it costs: an approval per request (A1).
- **Step 4.** The invite link in a read-only field, its expiry and the domain rule in one line, then what comes next. "Share" uses the device's share sheet and is shown where the browser has one. Otherwise only "Copy link" is shown, at full width.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Continue with Google, step 1 | Google's window, then step 2 | UC-18 steps 1 to 3 |
| Email me a sign-in link, step 1 | Firebase Authentication emails a link. A2 is shown. Opening the link leads to step 2. | UC-18 steps 1 to 3 |
| Continue, step 2 | Step 3 | UC-18 step 4 |
| Add another domain, remove a domain | Edits the list | UC-18 A2 |
| Create team | Balto creates the team, makes the person its admin and creates the invite link. Nothing exists before this button. | UC-18 step 6 |
| Copy link, Share | Copies the invite link, or hands it to the share sheet. A toast confirms "Link copied". | UC-19 step 1 |
| Continue, step 4 | Opens A6. For the creator, A6 ends on team setup (S5) for the GitLab and Jira addresses. They can be typed there on any device; "Take from current page" needs the extension in Chrome on a computer. | UC-18 step 7, UC-01 |

**States**

| State | What the screen shows |
|---|---|
| The address already belongs to a team | Once the address is verified, the person is signed in to that team instead (A2 above, UC-18 A3). Steps 2 to 4 are not shown. |
| The installation limits who may create teams | Step 1, under the email field: "Only @company.com addresses can create a team here. Contact admin@company.com." (UC-18 E5) |
| Public mail provider as a domain | Step 3, under the domain: "gmail.com is a public mail provider. Anyone could join." The button stays disabled (UC-18 E3). |
| The domains do not include the creator's own | "Your own address, teo@company.com, would not be allowed. Add company.com." (UC-18 E4) |
| No domain listed while the first choice is selected | "Add a domain, or choose the second option." |
| The email does not arrive, or the link does not work | As in A2 (UC-18 E1, E2) |
| The person leaves before "Create team" | Nothing is created. Returning within 24 hours continues at step 2 without verifying the address again. After that the flow starts again (UC-18 E6). |
| Leaving step 4 without copying the link | Nothing is lost. The same link is in team setup (S5) and in Members (T3). |
| Offline at "Create team" | The button is disabled with "You are offline". The typed values stay. |

**Never**

- A team name or domain that already exists is not hinted at. Balto does not reveal other teams.
- No GitLab or Jira address is asked for here. Both are set in team setup or in the extension (UC-01), and never come prefilled (constitution, AGENTS rule 21).

---

## A4 Join a team

**Route:** `/join/{invite}` · **Use cases:** UC-19 main flow steps 2 to 5, A1, A2, A4, A5, E1, E2, E3, E5, E6 · **Phase:** 0

**Purpose.** A developer opens the invite link and becomes a member. The team's name is the first thing they see, so they know the link is the right one.

| Step | Title | Flow |
|---|---|---|
| 1 | Join Payments: Google or the sign-in link (A2) | UC-19 steps 2 to 4 |
| 2 | Your name | UC-19 steps 4 and 5 |

```text
Compact, step 1
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                                      │
│ Join Payments on Balto               │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │       Continue with Google       │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Or get a sign-in link by email:      │
│                                      │
│ Corporate email                      │
│ ┌──────────────────────────────────┐ │
│ │ mia@company.com                  │ │
│ └──────────────────────────────────┘ │
│ This team accepts only @company.com  │
│ addresses. We email you a link.      │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │     Email me a sign-in link      │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Already a member? Continue the same  │
│ way and this link signs you in.      │
└──────────────────────────────────────┘

Compact, step 2
┌──────────────────────────────────────┐
│ Join Payments            Step 2 of 2 │
│                                      │
│ ✓ mia@company.com is verified        │
│                                      │
│ Your name                            │
│ ┌──────────────────────────────────┐ │
│ │ Mia                              │ │
│ └──────────────────────────────────┘ │
│ Surname                              │
│ ┌──────────────────────────────────┐ │
│ │ Novak                            │ │
│ └──────────────────────────────────┘ │
│ Your teammates see this name.        │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │          Join Payments           │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘

Compact, link not valid
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                                      │
│ This invite link no longer works     │
│                                      │
│ Ask your team's admin for a new one. │
│                                      │
│ Sign in                              │
└──────────────────────────────────────┘
```

**Content**

- **Step 1.** The team's name in the heading, then the same two ways as on A1: "Continue with Google", or one Field for the address and "Email me a sign-in link". The domain rule is help text under the field before anything is typed. The rule is shown only when the team has an allowed domain.
- **Step 2.** The verified address, then name and surname. After joining, A6 opens with the line "You review in payments-api and payments-web", naming the projects the invite link allocated (UC-19 step 5).
- **On a phone** the link opens in the phone's browser. The whole flow works there. Installing Balto on the Home Screen is offered in A6, step 2 (UC-19 A5 as proposed in the [overview](README.md#5-amendments-to-other-documents)).

**Actions**

| Action | Result | Flow |
|---|---|---|
| Continue with Google | Google's window. Balto then checks the verified address against the allowed domain and shows step 2. | UC-19 steps 2 to 4 |
| Email me a sign-in link | Firebase Authentication emails a link, and A2 is shown. When the link is opened, Balto checks the verified address against the allowed domain and shows step 2. | UC-19 steps 2 to 4 |
| Join Payments | Balto adds the member and allocates them to the projects the link names. With an allowed domain, A6 opens. Without one, A5 opens. | UC-19 steps 4 and 5, A1 |

**States**

| State | What the screen shows |
|---|---|
| The link has expired or was revoked | The third wireframe. No team name, no domain, no form (UC-19 E2). |
| The address is not from the allowed domain | After the address is verified: "This team accepts only @company.com addresses." After Google it is shown on this step; after the link, on the link page. Nobody becomes a member (UC-19 E1). The help text under the field states the rule beforehand. |
| A personal invitation by email | The address is shown as text with "Not you? Ask your admin for another invitation." in place of the field. The step starts at "Email me a sign-in link" (UC-19 A2). |
| Already a member of this team | After the address is verified: signed in, Home (A2 above, UC-19 A4). Step 2 is not shown. |
| The address belongs to another team | After the address is verified: the refusal in A2 (UC-19 E3). Step 2 is not shown. |
| The email does not arrive, or the link does not work | As in A2 (UC-19 E5) |
| Many attempts from one place | "Too many attempts from here. Try again at 10:45." The form is disabled until then. The admin is alerted by Balto, which the screen does not mention (UC-19 E6). |
| The team has no allowed domain | The help text reads "An admin of Payments approves your request after you verify your address." (UC-19 A1) |
| Signed in as a member of another team | "You are signed in as teo@company.com. Sign out to join with another address." |

**Never**

- Anything about the team when the link is not valid: not its name, not its domain, not whether it ever existed (UC-19 E2).
- A list of members or projects before the person has joined.
- The refusal for an address in another team, or outside the allowed domain, before the address is verified (constitution article 15).

---

## A5 Waiting for approval

**Route:** `/join/waiting` · **Use cases:** UC-19 A1 · **Phase:** 0

**Purpose.** Tells a developer that their request reached the admins and what happens next. No session has started, so nothing else in Balto is reachable.

```text
Compact
┌──────────────────────────────────────┐
│                                      │
│                  ◖                   │
│                                      │
│ Your request is with the admins of   │
│ Payments                             │
│                                      │
│ Mia Novak · mia@company.com          │
│                                      │
│ What happens next                    │
│  1  An admin approves or rejects     │
│     your request.                    │
│  2  We email you the result.         │
│  3  When approved, sign in with      │
│     your address.                    │
│                                      │
│ You can close this page.             │
│                                      │
│ Sign in                              │
└──────────────────────────────────────┘
```

**Content**

- The name and address the request was made with.
- Three steps in plain words. The result comes by email, because the person has no session and no device registered for push.
- No admin is named. The developer got the link from one and knows whom to ask.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Sign in | Opens A1. While the request is waiting, signing in leads back here. Once approved, it leads to A6. | UC-19 A1, UC-02 |

**States**

| State | What the screen shows |
|---|---|
| Opened without a pending request | "Nothing is waiting here." with a link to A1 |
| The request was rejected | After signing in: "Your request to join Payments was not approved." The email said the same. |
| The request was approved | After signing in: A6 |

**Never**

- Any team data: no members, no projects, no MR titles. A person who is not yet approved sees only this screen ([navigation](navigation.md), section 9).

---

## A6 First-run setup

**Route:** `/welcome` · **Use cases:** UC-02 steps 4 to 6, A1, E4, E5 · UC-12 main flow step 2 · UC-19 steps 6 and 7, E4 · UC-23 main flow, A1 · **Phase:** 0 for step 3, 1 for steps 1 and 2

**Purpose.** The first time a member signs in, three short steps make Balto useful: when they work, how Balto reaches them, and their browser. Each step can be skipped, and each says what skipping costs.

| Step | Title | Flow | If skipped |
|---|---|---|---|
| 1 | When do you work? | UC-02 step 4, UC-12 | The prefilled values stand. They can be changed in the calendar (T1). |
| 2 | Get told when it is your move | UC-02 step 5 | No push on this device. With no chat either, Balto cannot reach the member (UC-02 E5). |
| 3 | Connect your browser | UC-02 step 6, UC-19 step 6, UC-23 | Balto relies on teammates' browsers. Without a GitLab username the member gets no reviews (UC-19 E4). |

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
│  2  Click its icon and choose        │
│     "Connect to Balto"               │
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
- **Step 3, on a computer in Chrome.** Two numbered instructions and a status line. The status line is live: "Waiting for the extension…", then "✓ Connected as Teo · GitLab user @teo". The step does not connect anything itself. The member starts the connection in the extension, which opens A7.
- **Step 3, elsewhere.** A phone has no extension, and other browsers have none yet. The step explains this, takes the GitLab username, and says plainly what Balto can and cannot know without the member's own browser.
- **The last step ends the flow.** Its button is "Finish", and it opens Home. For the creator of a team, it opens team setup (S5) instead.

**Actions**

| Action | Result | Flow |
|---|---|---|
| Looks right | Saves the working days and hours. Step 2. | UC-02 step 4, UC-12 step 2 |
| Turn on notifications | The browser's permission question, then the device is registered and one test notification arrives. Step 3. | UC-02 step 5; the test is proposed UC-02 A5 |
| The install steps on an iPhone | As in N3. The member continues in the installed app, signs in there, and lands on step 2 again in its "Ready to ask" state. | UC-02 step 5, proposed in the [overview](README.md#5-amendments-to-other-documents) |
| Install the extension | Opens the extension's installation page in a new tab | UC-02 step 6 |
| "Connect to Balto", in the extension | Opens A7. When A7 is confirmed, this step shows "Connected" and the button becomes "Finish". | UC-23 A1, UC-19 step 6 |
| Create a token by hand instead | Opens API tokens (S3). The member copies the token into the extension. | UC-23 main flow |
| Finish, with a GitLab username typed | Saves the username with the member | UC-19 E4 |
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
| The member leaves in the middle | Saved steps stay saved. The next sign-in opens the first step not yet done. Once all three were seen, `/welcome` redirects to Home. |
| A second device | First-run setup is not shown again. Push for that device is turned on in Settings (S2). |

**Never**

- The browser's permission question without a tap on "Turn on notifications" ([notifications](notifications.md), section 3.1).
- A field for a GitLab or Jira address. Those belong to the team, not to the member.
- A token value. A token is shown once, on the API tokens screen only.

---

## A7 Connect the extension

**Route:** `/connect` · **Use cases:** UC-23 A1, E6 · UC-19 step 6 · **Phase:** 0

**Purpose.** The extension asks to act as the member. This screen is where the member agrees. It is opened by "Connect to Balto" in the extension, never by a link the member could be sent.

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

- **Who asks, and as whom.** The browser and system the request came from, the member's name and the team.
- **The two rights**, with the wording of UC-23. The extension needs both, so they are shown as facts, not as choices.
- **The token's name**, prefilled with the browser and system, and its expiry: 90 days by default, one year at most (UC-23 step 2).
- **How to undo it.** One line naming the API tokens screen (S3).

**Actions**

| Action | Result | Flow |
|---|---|---|
| Connect | Balto creates a token and hands it to the extension. The screen then reads "✓ Connected. You can close this tab." and the extension shows "Connected as Teo". The extension tells Balto which GitLab user is signed in, and Balto stores that username with the member. | UC-23 A1, UC-19 step 6 |
| Cancel | Nothing is created. "Nothing was connected. You can close this tab." | — |

**States**

| State | What the screen shows |
|---|---|
| Not signed in | A1, and A2 when the link is used, then back here with the request intact |
| Opened without a request from the extension | "Nothing asked to connect. Open the Balto extension and choose Connect to Balto." No Connect button. |
| The request has expired, or was already used | "This request has expired. Start again from the extension." |
| Ten active tokens | "You have ten active tokens. Revoke one before connecting." with a link to API tokens (S3). No Connect button (UC-23 E6). |
| Waiting for approval, or removed from the team | The refusal of A5 or A2. No token is created (UC-23 E4). |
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
| **The same answer for a known and an unknown address** | Asking for a link always leads to "Check your inbox". Whatever depends on who the address is (no team, removed member, another team, already a member, not the allowed domain) is shown only after Google or the link has verified the address, so only its owner sees it. Firebase's own protection covers the step that sends the link. | UC-02 E1, constitution article 15 |
| **The link and its limits are visible** | The screen says the link works once and counts down 60 seconds to "Send a new link". Balto keeps no limits of its own on sign-in emails: Firebase applies its limits, and the screen shows its refusal in plain words. There is no code and so no count of wrong tries. | UC-02 E2, E3, UC-18 E1, E2 |
| **Nothing about a team before the link is valid** | An expired or revoked invite link shows no name, no domain and no form. | UC-19 E2 |
| **Nothing is created early** | A team exists only after "Create team", a member only after "Join", a token only after "Connect". Leaving before that leaves nothing behind. | UC-18 E6 |
| **Fields are filled by the browser** | `autocomplete` is set on every field: `email`, `given-name`, `family-name`. There is no password field, so a password manager offers nothing to save. A paste is always accepted. | [Foundations](foundations.md), section 7.1 and 11 |
| **One primary button per step** | Each step has one filled button. Skip, Cancel and Back are text buttons. | [Foundations](foundations.md), principle P2 |
| **Errors sit under their field** | An error names the field's problem and the fix, is tied to the field for screen readers, and takes focus to the first field in error on submit. Values already typed are never cleared. | [Foundations](foundations.md), sections 7.1 and 8 |
| **Limits come from the API or from Firebase** | "Try again at 10:45" shows what the API returned, and a refusal to send a sign-in email is Firebase's. The app counts no attempts. Its only own wait is the 60 seconds before "Send a new link". | Constitution article 13 |
| **Each step survives a reload** | The step and the typed values are restored. A finished flow replaces its history entry, so Back does not return to a filled form. | [Navigation](navigation.md), section 10 |
| **Phone and computer are the same flow** | Every screen here works at 320 px. The differences are the last step of A3 and step 3 of A6, where a phone has no extension, and an iPhone with Balto on the Home Screen, where the emailed link opens in Safari and the member uses "Continue with Google". | UC-19 A5, plan section 4 |
