# Balto: contributing

How a change is made and handed in. It applies to people and to AI coding agents alike. The rules behind it are in the [constitution](constitution.md), Part 3, and the rules an agent must never break are in [AGENTS.md](../AGENTS.md#rules-you-must-not-break).

## How to work

- **Start from a use case.** Every change names the use-case IDs it implements. If the behaviour you were asked for has no use case, propose the use-case text first and wait for a person to accept it.
- **Write the test first, named after the ID.** For example a test titled `UC-09 E2: reminders pause when GitLab data is stale`. Each main flow, alternative flow and error needs at least one.
- **Change the documents with the behaviour.** Behaviour changes update [use-cases.md](use-cases.md) in the same MR. Structural changes update the C4 documents and, when a decision changes, the decisions table in [architecture/README.md](architecture/README.md).
- **Use the vocabulary** of [use-cases.md, section 2](use-cases.md#2-core-concepts). Do not invent synonyms in code, tests or UI text. A team is what you create, share and join; a project is a GitLab project.
- **Keep MRs small.** One use-case flow or one component at a time.
- **Follow the dependency rules** in [C4, section 6](architecture/c4-code.md#6-folder-layout). `internal/archtest` checks them in `go test ./...`.
- **Names follow the port.** Go files in `internal/app` and `internal/domain/core` keep the names of the legacy modules they came from (git history before the commit that deleted `legacy/`), so a rule can be traced to its origin.
- **Ask before** adding a dependency (a Go module or an npm package), a new container or process, a new collection that is not in the C4 document, a migration that changes the `docs` table, or a new outside write.
- **Do not weaken a check to get green.** Do not delete tests, loosen assertions or change CI configuration to make a pipeline pass. If a test is wrong, say so in the MR and let a person decide.
- **Open decisions belong to people.** [plan.md, section 7](plan.md#7-assumptions-and-open-decisions) lists them. Do not settle one by implementing an assumption; ask.
- **Finish with `npm run verify` green.** See the [development guide](development.md).

## Merge requests

Every MR description contains this block:

```text
Purpose:            one or two sentences
Use cases:          UC-05, UC-05 A3
Accountable human:  the person who directed this work
Tests run:          the commands and their result
Proof it works:     output, screenshot or recording
Decisions made:     anything you chose that the task did not specify
Docs updated:       yes, or why not needed
```

- The MR title starts with the main use-case ID, for example `UC-05: assign a reviewer after the grace period`.
- An agent's approval never counts as a person's approval.
- Every MR has one named reviewer. Do not ask for review by posting a link in chat.
