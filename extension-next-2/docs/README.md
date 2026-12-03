# Balto extension-next: documentation

**Status:** as built on 1 December 2026 · built beside the server product, which is unchanged · not yet tried on a real GitLab

Balto extension-next is Balto as an extension and nothing else: one for Chrome and one for VS Code, from one source, with GitLab as the only backend: GitLab.com or the company's self-hosted GitLab. This folder is its own documentation: what it does, how it is built, the rules it holds, and how far the code and the specification agree.

**These documents describe the code.** Where something was designed and is not built, or is built differently from what a person was shown, they say so. AI coding agents start at [AGENTS.md](../AGENTS.md).

## Read in this order

| # | Document | What it answers |
|---|---|---|
| 1 | [Product](product.md) | What extension-next is, why, what it costs, where every kind of data lives, and what happened to each use case of the server product |
| 2 | [Glossary](glossary.md) | The words to use, in code and on screen |
| 3 | [Rules](rules.md) | What must never be broken, and the test that fails when it is |
| 4 | [Use cases](use-cases.md) | What people do and how Balto behaves: every flow, with acceptance criteria that name their tests and say whether each is proven |
| 5 | [UX specification](ux.md) | The surfaces and screens as built, in Chrome and in VS Code |
| 6 | [Architecture](architecture/README.md) | The C4 model and the decisions |
| | [C1 System context](architecture/c1-system-context.md) | Who uses it, and which systems it talks to |
| | [C2 Containers](architecture/c2-containers.md) | What runs where, how the parts talk, the runtime flows, deployment, failure behaviour |
| | [C3 Components](architecture/c3-components.md) | What is inside each container, the seams, the dependency rules and what holds them |
| | [C4 Code](architecture/c4-code.md) | The types, the rules, the stored data, the requests to GitLab, the folder layout |
| 7 | [Development guide](development.md) | Commands, tests, how a change is made, the definition of done |
| 8 | [Traceability](traceability.md) | From each use case to its code and tests; code no use case reaches; where code and specification disagree |
| 9 | [Roadmap](roadmap.md) | What is built and not, the decisions for a person, the risks, what comes next |

## Guides

| Guide | For |
|---|---|
| [Install Balto in VS Code](guides/install-vscode.md) | Building, installing, updating and removing it, also in a dev container |
| [Use Claude Code from Chrome](guides/claude-tab.md) | Connecting the Claude tab to Claude Code in your workspace |

## How these documents are kept

- **One fact, one place.** A behaviour is specified in [use-cases.md](use-cases.md); a screen in [ux.md](ux.md); a structure in the C4 documents; a rule in [rules.md](rules.md). The others link to it.
- **Every behaviour has an ID,** and a test is named after the ID it proves. `node extension-next/scripts/spec-coverage.mjs` reports which criteria a test names.
- **They change with the code,** in the same merge request ([development guide, section 4](development.md#4-how-a-change-is-made)).
- **A state is said plainly:** Proven, Untested, Partly, Differs, Not built.
- **Open decisions belong to people.** They are listed once, in the [roadmap](roadmap.md#3-decisions-for-a-person).

## Where the earlier documents are

[docs/extension-next/](../../docs/extension-next/README.md) holds the proposal of 27 November 2026 and the record of each phase: the specification, the UX with the findings and decisions behind each change, the plan, and a clickable prototype. Read them for the reasons. They were written before and during the build, in layers, and do not agree with the code everywhere; [traceability, section 7](traceability.md#7-what-the-earlier-documents-get-wrong) says where.

The server product's documents are in [docs/](../../docs/README.md): the [mission](../../docs/mission.md), the [constitution](../../docs/constitution.md), its [use cases](../../docs/use-cases.md) and its [architecture](../../docs/architecture/README.md).
