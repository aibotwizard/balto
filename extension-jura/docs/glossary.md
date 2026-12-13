# Glossary

The words of Jura, in the interface, the code and these documents. No synonyms.

[Documentation index](README.md)

| Word | Meaning |
|---|---|
| **Jura** | This product: the extension and the bridge |
| **Agent** | What acts in Jira for you: Claude Code, through Jura. In the interface, the tab where you talk to it |
| **Claude** | Who writes in the conversation |
| **Bridge** | The small program in the dev container that starts Claude Code and serves it Jira's tools |
| **Connection code** | `http://127.0.0.1:<port>#<secret>`: what the bridge prints and the extension takes |
| **Conversation** | One Claude Code session started from Jura. It has turns |
| **Turn** | One prompt and everything Claude does until it ends |
| **Operation** | One thing the agent can ask of Jira, such as "Add a comment". One tool, one line on Access, one request shape |
| **Catalogue** | The closed list of operations |
| **Tool** | An operation as Claude sees it: `mcp__jira__add_comment` |
| **Call** | One use of a tool by Claude |
| **Read**, **change** | An operation that only reads; one that changes Jira. Never "write" |
| **Ask only** | A change that can be off or ask, never allow: deleting, any other request |
| **Off**, **ask**, **allow** | The mode of an operation |
| **Policy** | What you set on Access: projects, boards, custom fields, the mode of each operation, the limits |
| **Scope** | The projects and boards of the policy |
| **Preset** | A set of modes for every operation, chosen in one click |
| **Gate** | The function of the service worker every call passes |
| **Approval** | A call that waits for your click; its card in the conversation |
| **Plan**, **Act** | A conversation's mode. In Plan, every change is refused |
| **Offer** | The tools Claude is given in a turn |
| **Log** | What was done, line by line, without text. Shown on Activity |
| **Chip** | An issue or board attached to a prompt |
| **Suggestion** | A board or project that the open tab shows and the agent may not use, offered above the prompt. Never added without your click |
| **Kept prompt** | A prompt stored under a name, to use again |
| **Project**, **board**, **issue**, **sprint** | Jira's own. Never "ticket" |
