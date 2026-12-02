# Balto extension-next: architecture

**Status:** as built on 1 December 2026 · not yet tried on a real GitLab ([roadmap](../roadmap.md))

The architecture is described with the [C4 model](https://c4model.com): four levels, each a closer view of the one above.

| Level | Document | Question it answers |
|---|---|---|
| C1 | [System context](c1-system-context.md) | Who uses Balto extension-next, and which other systems does it talk to? |
| C2 | [Containers](c2-containers.md) | Which parts run or store on their own, how do they talk to each other, and where do they run? |
| C3 | [Components](c3-components.md) | What is inside each container, and what may depend on what? |
| C4 | [Code](c4-code.md) | What do the core types, rules, stored data, requests and folders look like? |

## How the levels are drawn

- **One system, two deployment boundaries.** Balto extension-next is one software system. It is delivered as two extensions, for Chrome and for VS Code, built from one source. C2 draws each as a boundary with its own containers.
- **A container is something that runs or stores on its own:** a service worker, a page, a script inside another site's page, an extension host process, a webview, a store. A folder of source is not a container.
- **A component is a group of code behind one interface, inside one container.** The same source folder can be a component of several containers, because one source builds six bundles. [C3, section 1](c3-components.md#1-which-source-is-in-which-container) is the containment table: which folder is compiled into which bundle.
- **A seam is a named interface where one side can be replaced without the other noticing.** Every seam is listed once, in [C3, section 5](c3-components.md#5-seams), with where it is defined, who implements it, who consumes it and what stands in for it in tests.
- **A boundary that matters is held by a test.** Each dependency rule names the test or lint rule that fails when it is broken ([C3, section 6](c3-components.md#6-dependency-rules-and-what-holds-them)).
- The diagrams are Mermaid flowcharts drawn with C4 labels (name, type, technology, purpose), because plain flowcharts render reliably in GitLab.

## Architecture decisions

Each decision follows from the [rules](../rules.md) or from a constraint in the [use cases](../use-cases.md). **Built** means the code does it. **Open** means a person still has to confirm it; those are listed again, with a recommendation, in the [roadmap](../roadmap.md#3-decisions-for-a-person).

| # | Decision | Reason | Status |
|---|---|---|---|
| XD1 | **GitLab is the only backend.** There is no Balto server, no database and no account. Every fact about an MR is read from GitLab when it is needed. | The server, the join link and the token were too heavy to start with. GitLab already knows who the member is and what they may see. | Built. Whether this replaces the server product is open (N1) |
| XD2 | **Derive, do not store.** Holder, clock, queue order and the next developer are computed from GitLab's data and the team's files by a pure core. The local cache is disposable. | The same inputs give the same answer in every member's browser, so nothing has to be coordinated. A rule can change without migrating data. | Built |
| XD3 | **One source, two hosts.** The engine reaches its host only through the port `ChromeApi`; the screens reach theirs only through `ViewHost`. Chrome is one implementation of each, VS Code the other. | Two implementations of the same rule drift apart. The VS Code extension added no rule and no screen. | Built |
| XD4 | **Each host speaks only to its own user.** A reminder for Ana is produced by Ana's Balto. No host sends anything to another person. | Nothing needs a coordinator, and nothing is sent twice by design. The cost: a member who runs two hosts may see a reminder twice. | Built |
| XD5 | **A person clicks before anything changes in GitLab.** No timer reaches a writer. | A background write would make Balto an actor in GitLab. | Built, held by a test |
| XD6 | **The service worker keeps nothing in memory between events.** Every handler starts from storage; handlers run one at a time. | Chrome stops a service worker when it is idle. | Built |
| XD7 | **Reads go through GitLab's REST interface as the member.** In Chrome from the service worker with the session cookie, or with an access token the member pasted. In VS Code from the extension host with no credential. | REST answers change far less between GitLab versions than page markup, and carry GitLab's own times. | Built. Which way Chrome keeps is open (N2), after the spikes on a real GitLab |
| XD8 | **In Chrome a write without a token goes through a GitLab page:** the content script sends it with the page's CSRF token. If no GitLab tab is open, Balto opens one in the background and closes it. | A request from the page is GitLab's own origin; one from the service worker carries the extension's origin, which GitLab's CSRF check may refuse. | Built, untried on a real GitLab (S1) |
| XD9 | **Every request passes a guard in `src/gitlab/`.** A read is a GET under `/api/v4` that names no code path. A write is one of five shapes: the reviewers of an MR, a file of the team space (create or change), the team space project, its branch. | One place that knows what Balto may ask of GitLab, tested against rule 1 and rule 2. | Built |
| XD10 | **The team space is a GitLab project with two branches:** `team.json` on the protected default branch, `members/<username>.json` on the branch `members`. | GitLab itself stops a non-admin from changing the agreement, and Balto's commits stay out of code repositories. | Built. N3 and N4 were taken by recommendation; open for a person |
| XD11 | **One writer per file, closed schemas, optimistic writes.** A member's extension writes only their own file. Unknown fields are refused. A write names the commit it was based on; GitLab refuses a stale one. | Two people never write the same file, no free text can be stored, and a lost update is impossible. | Built |
| XD12 | **Host access is asked at run time, for exactly the address the member allows.** The manifest names no host and no content script; the content script is registered for the allowed address only. | The address differs per company. Chrome grants access to a new address only on a user's click. | Built, held by a test |
| XD13 | **The author sets the reviewer.** Balto suggests the next developer; one click writes GitLab's reviewer field, the only record of who reviews. | A second record in Balto could disagree with GitLab. | Built. N5 taken by recommendation |
| XD14 | **The views are plain TypeScript over the DOM,** not the web app's React screens. They take one `Snapshot` from the engine and send `Message`s back. | Importing the app's screens needed a change to the web app and React in the package. | Built as a recorded deviation. To be decided again with N1 |
| XD15 | **The cache is `chrome.storage.local`** (in VS Code, one JSON file per key). | It holds only open MRs. IndexedDB becomes worth it with a 90-day history, which is not built. | Built |
| XD16 | **Snoozes and dismissals stay on the host,** like the notification log. | They are of no use to anyone else, and the team would otherwise see what a member hides. | Built |
| XD17 | **The core is the TypeScript core from before the Go port,** with its tests unchanged. The engine uses part of it. | A tested rule set existed. The cost: the core carries paths extension-next never takes (review plans, nudges, Balto's own reviewer record), listed in [traceability](../traceability.md#3-code-that-no-use-case-reaches). | Built |
| XD18 | **Reviews assigned are counted from the team's open MRs,** as every browser reads them. | There is no shared history to count from. Every browser counts the same, so the pick stays the same everywhere. The cost: a review whose MR merged this week no longer counts. | Built as a recorded deviation |
| XD19 | **In VS Code, a timer is a time in a file, and one handler runs at a time across windows.** Every window looks every 30 seconds and runs only what is due; a lock folder serialises the handlers. | Each VS Code window is its own process. GitLab must be read once and a reminder shown once. | Built |
| XD20 | **The VS Code view is a page without a network.** Its content security policy allows its own script and stylesheets and no connection. What it may ask of the host is a closed list of message kinds. | The view shows data from GitLab; nothing in it should be able to reach anywhere. | Built, held by a test |
| XD21 | **Only one file of the VS Code shell imports `vscode`.** The rest runs in the tests as it runs in VS Code. | VS Code's API cannot be loaded in a unit test. | Built, held by a test |
| XD22 | **The bridge to Claude Code is a small HTTP listener on the loopback address inside the VS Code extension host,** started by the member's command. It keeps up to eight conversations, each a Claude Code session of its own with one process per turn, as numbered events that Chrome reads by long polling; the same held read tells the tab where Claude is working. | Chrome cannot start a process. A service worker cannot hold a stream for long. VS Code forwards a loopback port from a dev container to the member's computer with no setup. | Built. It adds a listener and a second process to Balto for VS Code: open for a person (N13) |

## Qualities the design must hold

| Quality | Requirement | Where it is addressed |
|---|---|---|
| Correct holder | The holder shown matches GitLab as of the time shown as "Read from GitLab". | C4 holder rule; C2 "A read becomes a reminder" |
| No wrong reminders | A reminder is shown only after a read of that MR at most 60 seconds old, and only while it is still that member's move. | C3 dispatcher; [UC-09](../use-cases.md#uc-09-remind-and-escalate), where the cases that differ are named |
| Same answer everywhere | Two members' hosts with the same data name the same next developer and the same order. | C3 evaluator and queue; C4 reviewer pick |
| Nothing to operate | No server, no database, no account, nothing to back up. | C2 deployment |
| Nothing leaves the company | The only connections are to the team's GitLab and, for the Claude tab, to this computer. | C3 dependency rules: the list of every place a request can leave from |
| Data minimisation | Metadata only. No diff, no file content, no comment or description text is kept. | C4 "What is read from GitLab"; the guard |
| Least privilege | Host access to one address, asked at run time. No fixed host, no secret of Balto's own except the connection code of the Claude tab. | C2 Chrome containers; C4 stored data |
| Survives a GitLab upgrade | Only `src/gitlab/` knows GitLab's answers. An answer the reader cannot use is "reader out of date", never a guess. | C3 GitLab port |
| Replaceable host | A third host implements two interfaces and adds no rule. | C3 seams |
