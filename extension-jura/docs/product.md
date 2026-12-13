# Product

What Jura is, what it is not, and how the agent's access is decided.

[Documentation index](README.md)

![System overview](system-overview.svg)

## 1. What it is

A Chrome extension with which you ask Claude Code to work in your self-hosted Jira, and decide exactly what it may do there.

- **The model does not run in the browser.** Claude Code runs headless (`claude -p`) in a dev container. The bridge beside it listens on one loopback port. That port, forwarded to your computer, is the container's only door to the browser.
- **The container cannot reach Jira.** Claude Code gets Jira's tools over MCP from the bridge. Each call travels to the extension, which decides, asks you when it must, makes the request with your own session, and sends the result back.
- **You set the access:** which projects (`ATK` only, or all), which boards (none until you choose), which custom fields, and for every operation whether it is off, asks you each time, or is allowed.
- **You prompt in the side panel,** in an editor made for it: approvals in the conversation, Plan and Act, the open issue as context, kept prompts.

### What it is not

- **Not Balto.** Balto never handles comment or description text and never comments. Jura reads and writes both. It is a package of its own and shares no code with Balto at run time.
- Not a Jira client: no issue screens.
- Not for administering Jira: no users, permissions, schemes, workflows or settings, ever.
- For Jira Data Center and Server (REST API 2, agile 1.0). Not Jira Cloud.

## 2. One turn

1. You type a prompt. The side panel gives it to the service worker.
2. The service worker posts it to the bridge with the **offer**: the tools of the operations that are not off, without changes in Plan.
3. The bridge starts Claude Code for this conversation, with the prompt on its input.
4. Claude Code lists its tools at the bridge's MCP endpoint and calls one.
5. The bridge queues the call. The service worker, pumped by the open side panel, takes it.
6. The gate decides: refuse, ask you, or go.
7. The service worker asks Jira, shapes the answer, writes a log line, and posts the result to the bridge.
8. The bridge answers Claude Code. Claude goes on; its words and calls stream to the side panel.

**A decision may take a while.** Claude Code gives up on a tool call after 5 minutes, so after 4 the bridge tells Claude to call again, and the call goes on waiting for you. You see one card.

**Chrome always dials.** Nothing in the container can open a connection to the browser. **Jira is touched only while a page of the extension is open.** Close every one, and calls that wait end with `browser_away` after 60 seconds.

## 3. The policy

```ts
type Mode = 'off' | 'ask' | 'allow';
type Policy = {
  projects: 'all' | string[];       // project keys: ['ATK'] is ATK-* only
  boards: 'all' | number[];         // board ids; [] at first
  fields: string[];                 // custom fields Claude may read and edit; [] at first
  operations: Record<OperationId, Mode>;
  writesPerTurn: number;            // 20
  approvalMinutes: number;          // 10
};
```

| Preset | Reads | Changes |
|---|---|---|
| **Read only** (the default) | allow | off |
| **Read and comment** | allow | "Add a comment" asks; the rest off |
| **Ask for every change** | allow | every change asks |

### 3.1 The catalogue

| Operation | Tool | Request to Jira |
|---|---|---|
| **Read** | | |
| What am I allowed | `scope` | none: always on |
| Search issues | `search` | `POST /rest/api/2/search` |
| Read an issue | `get_issue` | `GET /rest/api/2/issue/{key}` |
| Read comments | `list_comments` | `GET …/issue/{key}/comment` |
| List possible transitions | `list_transitions` | `GET …/issue/{key}/transitions` |
| Issue types and fields of a project | `project_fields` | `GET …/issue/createmeta/{project}/issuetypes[/{id}]` |
| List boards | `list_boards` | `GET /rest/agile/1.0/board`, only those in scope |
| List sprints of a board | `list_sprints` | `GET …/board/{id}/sprint` |
| Issues of a board, its backlog or a sprint | `board_issues` | `GET …/board/{id}/issue`, `/backlog`, `/sprint/{id}/issue` |
| Who can be assigned | `assignable` | `GET /rest/api/2/user/assignable/search` |
| **Change** | | |
| Add a comment | `add_comment` | `POST …/issue/{key}/comment` |
| Edit a comment | `edit_comment` | `PUT …/issue/{key}/comment/{id}` |
| Edit an issue's fields | `edit_issue` | `PUT …/issue/{key}` |
| Move an issue through its workflow | `transition` | `POST …/issue/{key}/transitions` |
| Assign an issue | `assign` | `PUT …/issue/{key}/assignee` |
| Create an issue | `create_issue` | `POST /rest/api/2/issue` |
| Link two issues | `link` | `POST /rest/api/2/issueLink` |
| Log work | `add_worklog` | `POST …/issue/{key}/worklog` |
| Move issues to a sprint or the backlog | `move_to_sprint` | `POST /rest/agile/1.0/sprint/{id}/issue`, `/backlog/issue` |
| Rank issues | `rank` | `PUT /rest/agile/1.0/issue/rank` |
| **Ask only** | | |
| Delete a comment | `delete_comment` | `DELETE …/issue/{key}/comment/{id}` |
| Delete a link | `delete_link` | `DELETE /rest/api/2/issueLink/{id}` |
| Delete an issue | `delete_issue` | `DELETE …/issue/{key}` |
| Any other request | `request` | any method under the two roots, but administration |

- **An issue is answered with** summary, description, type, status, resolution, priority, labels, components, fix versions, assignee, reporter, parent, links, subtasks, created, updated, due date, and the custom fields of the policy.
- **Editing** accepts summary, description, labels, components, fix versions, priority, due date and the policy's custom fields.
- Not in the catalogue: attachments, watchers, votes, history, bulk operations, filters, dashboards. `request` reaches them, one approval at a time.

### 3.2 Scope

- A project is named by its key. An issue by its key only.
- **The check is made on what Jira answers.** Before a change, or a read of an issue, the gate reads the issue's project from Jira. After a read of many, every issue out of scope is dropped.
- **Search** is sent as `project in (…) AND (<query>)`. Jira's total is not passed on.
- **Boards** need their id in the policy. A sprint is in scope when its board is.
- **A link** needs both issues in scope; **creating** needs its project in scope; **moving to a sprint** needs every issue and the sprint's board.
- **Plan** refuses every change, whatever the policy says.

## 4. The gate

Every call passes these, in this order. The first that refuses ends it, and nothing is asked of Jira after it.

| Step | Checks | Refusal Claude gets |
|---|---|---|
| 1. Catalogue | The tool exists; its arguments fit its closed schema | `unknown_tool`, `bad_arguments` |
| 2. Policy | The operation is not off; a change is not in Plan | `off`, `plan_mode` |
| 3. Scope | Section 3.2 | `out_of_scope` |
| 4. Approval | It asks, or the turn has made `writesPerTurn` changes: wait for your click | `denied`, `expired` |
| 5. Guard | The request is one of the shapes, to your Jira, under the two roots | `refused_by_guard` |
| 6. Jira | Jira's answer | `jira_refused`, `not_signed_in`, `unreachable`, `no_jira_tab` |

A refusal is an answer. Claude reads it and goes on. `scope` tells it the bounds from the start.
