# Balto documentation

<img src="balto-logo.svg" width="72" alt="Balto logo: the face of a sled dog">

Balto is a web application for computers and phones that makes sure every merge request always has one named person whose move it is. A browser extension for Chrome reads merge request metadata from GitLab and feeds it to Balto, so Balto's servers connect to neither GitLab nor Jira.

![How Balto works](how-balto-works.svg)

## Read in this order

| # | Document | What it tells you |
|---|---|---|
| 1 | [Mission](mission.md) | Why Balto exists, who it is for, what success looks like |
| 2 | [Constitution](constitution.md) | The rules every decision and every change must follow |
| 3 | [Workflow](workflow.md) | How a review moves from an agent-written change to merged and verified, and why |
| 4 | [Use cases](use-cases.md) | What people do with Balto: 25 use cases with main flows, alternative flows and errors |
| 5 | [UI and UX specification](ux/README.md) | Every screen on a phone and on a computer, with the use cases it serves |
| | [Foundations](ux/foundations.md), [navigation](ux/navigation.md), [notifications](ux/notifications.md) | Principles, tokens, components and wording; routes and the app shell; push, the action screen and the inbox |
| | [Screens](ux/screens-review.md), [extension](ux/extension.md), [prototype](ux/prototype/index.html) | The screens by area, the extension's popup and panel, and a clickable HTML prototype |
| 6 | [Architecture](architecture/README.md) | The C4 model and the architecture decisions |
| | [C1 System context](architecture/c1-system-context.md) | People and external systems |
| | [C2 Containers](architecture/c2-containers.md) | Web app, browser extension, backend service, database, and where they run |
| | [C3 Components](architecture/c3-components.md) | Inside the backend, the client app and the browser extension |
| | [C4 Code](architecture/c4-code.md) | Domain model, the holder rule, the reviewer rule, the public API, tables, folder layout |
| 7 | [Plan](plan.md) | Phases, work packages, risks, open decisions |
| 8 | [Implementation plan](implementation-plan.md) | Tasks with acceptance criteria, the verification loop, and what is built so far. The self-hosting guide is [deployment/deployment.md](deployment/deployment.md) |

## Graphics

| File | For whom | What it shows |
|---|---|---|
| [balto-for-management.svg](balto-for-management.svg) | Management and delivery leads | A one-page cartoon: the problem today, the four steps with Balto, the evidence, and what Balto never does |
| [how-balto-works.svg](how-balto-works.svg) | The team | Who holds a merge request at each moment, the reminder clock, and the three screens, with the evidence for each |
| [balto-logo.svg](balto-logo.svg) | Everyone | The logo |

![Balto for management](balto-for-management.svg)

## Background

- [Evidence from Google and Meta](evidence-google-meta.md): what the two companies have published on code review, before and after AI agents, and what it changes in Balto
- [Research report](../reports/Code%20review%20latency%20in%20agentic%20teams.md): what the research says about slow code reviews and the 2026 practices that address them
- [Original intent](intent.md): the problem statement this work started from

## Status

All documents are drafts for team review. No code has been written. The [plan](plan.md#7-assumptions-and-open-decisions) lists the decisions the team needs to make before Phase 0 starts.

AI coding agents working in this repository start with [AGENTS.md](../AGENTS.md).
