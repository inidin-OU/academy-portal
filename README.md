<h1 align="center">Academy portal</h1>

Developed by **inidin OÜ**. [About inidin](https://www.i3-innovation.com/en) · [Academy project](https://www.inidin.academy) · [Source repositories](https://github.com/inidin-OU).

These links identify the project and its creators. Each self-hosted installation uses its own operator details, domains, infrastructure, provider accounts and credentials. Starting prices and budgets are zero; configure your own values before publishing offers.

<p align="center">
  <strong>The open learning platform for organisations and independent learners.</strong><br>
  Courses, live sessions, required trainings and AI on your own account, in one platform you can run yourself.
</p>

<p align="center">
  <a href="LICENSE"><img alt="Licence: AGPL-3.0-only" src="https://img.shields.io/badge/licence-AGPL--3.0--only-1a3865"></a>
  <img alt="Status: public beta" src="https://img.shields.io/badge/status-public%20beta-0f8f8f">
  <a href="docs/README.md"><img alt="Documentation" src="https://img.shields.io/badge/docs-handbooks-1a3865"></a>
</p>

<p align="center">
  <a href="https://www.i3-innovation.com/en">Website</a> ·
  <a href="docs/README.md">Handbooks</a> ·
  <a href="docs/features.md">Features</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="CONTRIBUTING.md">Contributing</a> ·
  <a href="SECURITY.md">Security</a>
</p>

---

Academy is an open-source learning platform developed by **inidin OÜ** for companies, schools
and training providers that need to deliver learning and track its outcomes. It also serves people who learn on their own.
Self-paced courses, live classes, mandatory trainings and their records all live in one system.
AI works throughout, on the organisation's own vendor account.

This repository is the **portal**: the web app people use, the API behind it, the background
services and the database schema. It also holds the docs site with the handbooks. The admin
console and the learning app are [separate projects](#the-academy-projects).

Every installation sets its own product name in the admin console (Operations → Operator).
The portal, its emails, documents and integrations use that identity; the default name is
"Academy". Operators supply their own infrastructure, provider accounts and settings.
No hosted installation settings are supplied with this distribution.

> [!NOTE]
> The portal is in **public beta**. Interfaces can change before the first stable release.
> Read [future features and known limits](docs/future-features.md) when evaluating it.
> The companion app is a separate project whose application code is not yet publicly released.

## Why Academy

**Open, with no enterprise edition.** The whole platform is AGPL-3.0. The hosted service runs the
same code that you can run yourself. You never meet a feature locked behind a separate licence.

**Your AI, your account.** Each organisation connects its own vendors: Anthropic, OpenAI, Google
Gemini, Mistral or any OpenAI-compatible server. It picks a model per task and pays the vendor
directly. AI answers cite their sources. AI-made media carry Content Credentials (C2PA).

**Training records and operational oversight.** Required trainings run once or recurring. Records hold
date and result, with reminders and escalations to managers. Reports run on a schedule, and policies
are acknowledged. Retention is confirmed, and an audit trail records every change.

**Privacy by design.** PostgreSQL row-level security separates every organisation's data, and
sensitive fields are encrypted with per-organisation keys. In the learning companion, what a person
writes belongs to that person alone. Operators configure the policies and retention settings for their installation.

**Standards, not lock-in.** SCORM 1.2, cmi5, xAPI, H5P and LTI 1.3 in both directions. SCIM 2.0,
OpenID Connect and SAML 2.0 for directories and sign-in. Open Badges 3.0 for certificates.

## What's inside

| Area | Highlights |
|---|---|
| **Courses** | Modules, readings, video with transcripts and chapters, exams and question banks, graded submissions, versions, programmes, certificates |
| **Adaptive learning** | Skill graph, mastery per skill, spaced review, placement checks, an adaptive path, offline study |
| **Live sessions** | Self-hosted media server, breakout rooms with whiteboards, polls, Q&A, recording into a course, live captions, an AI avatar that presents |
| **Required trainings** | Teams from directories or HR systems (Personio, Workday, SAP SuccessFactors), recurring rounds, evidence, escalations, scheduled reports |
| **AI** | A mentor that cites its sources, a learning companion for every learner, slide and canvas assistants, and a course factory that builds courses from checked sources |
| **Creative Space** | Endless canvases per class, group and person, a community board, and a code lab with six languages in gVisor containers |
| **Selling** | A public catalogue, paid courses, bundles and subscriptions through Stripe, vouchers, an optional marketplace between organisations |
| **Integrations** | Webhooks, a versioned automation API, an n8n node, Microsoft Teams and Slack apps, Outlook calendars, and an MCP server with which assistants act exactly within a person's rights |

Every area with the decisions behind it: [**What Academy does**](docs/features.md).

## Getting started

| You want to… | Start here |
|---|---|
| **use it** | obtain the address of an installation from its operator |
| **run your own server** | [Installing the portal](docs/install.md). One installer sets the portal up natively on AlmaLinux, Rocky, RHEL, Debian or Ubuntu; its Docker installation builds locally and is meant for tests. Self-hosting is free, without limits. Tested with Node 26.14.0 (`versions.json`). |
| **work on the code** | [Local development](docs/development.md): the setup, demo data and the checks a pull request must pass |
| **connect your systems** | [Develop and integrate](docs/developers/quickstart.md): the automation API, webhooks, MCP and connectors |

## How it fits together

```mermaid
flowchart LR
  subgraph people[People]
    B[Browser]
    A[Learning app]
    X[Assistants via MCP]
  end
  subgraph portal[portal]
    W[Web app<br/>Next.js]
    API[API<br/>Fastify]
    J[Workers and<br/>connectors]
    D[Docs site<br/>Starlight]
  end
  subgraph data[Data]
    PG[(PostgreSQL 18<br/>row-level security)]
    R[(Redis Streams)]
  end
  C[admin<br/>admin console]
  B --> W --> API
  A --> API
  X --> API
  API --> PG
  API --> R --> J
  C -->|own schema,<br/>platform jobs| PG
```

The portal and the admin console share **only the database**: no code, no API calls. The console
works in a schema of its own, with database roles of its own, and hands tasks to the portal as
[platform jobs](docs/platform-jobs.md). Inside the portal the API is a modular monolith: one
process with a module per area and zod contracts shared with the web app. Events pass through a
transactional outbox. Read more in [Architecture](docs/architecture.md) and in more than 400
architecture decision records.

**Built with** TypeScript, Fastify 5, Next.js 16 and React 19, Tailwind, PostgreSQL 18 with
pgvector, Redis, LiveKit, Starlight and pnpm workspaces.

## Documentation

| Handbook | For | |
|---|---|---|
| **Learn** | learners | [Learner handbook](apps/docs/src/content/docs/en/learn/index.md) |
| **Teach** | trainers and authors | [Teaching handbook](apps/docs/src/content/docs/en/teach/index.md) |
| **Manage an organisation** | organisation administrators | [Organisation handbook](apps/docs/src/content/docs/en/manage/index.md) |
| **Run a server** | operators | [Operator guides](docs/README.md#run-a-server) |
| **Develop and integrate** | developers | [Developer quickstart](docs/developers/quickstart.md) |

The guides for servers and developers are the Markdown files in [`docs/`](docs/README.md). The docs
site publishes them as they are. Inside the platform, **Help** shows each person only the handbooks
for their roles.

## The Academy projects

| Repository | Purpose |
|---|---|
| **portal** (this one) | The learning platform, its API and the docs site |
| [admin](https://github.com/inidin-OU/academy-admin) | The admin console a platform team uses to run an installation |
| [learning-companion](https://github.com/inidin-OU/academy-learning-companion) | The companion project for local learning and on-device AI; application code not yet public |
| [lab-node](https://github.com/inidin-OU/academy-lab-node) | A lab node: runs learners' code in containers under gVisor, without network |

How they work together, how versions relate and how releases are made:
[the open-source projects](docs/open-source.md).

## Contributing

Bug reports, fixes, translations and documentation are the most welcome help during the beta. For
anything larger, open an issue first so we can agree on the approach. Contributions are accepted
under the project's licence, signed off with the Developer Certificate of Origin. There is no CLA.
See [CONTRIBUTING.md](CONTRIBUTING.md).

Please report vulnerabilities privately, as [SECURITY.md](SECURITY.md) describes.

## Licence

[GNU Affero General Public License v3.0](LICENSE), `AGPL-3.0-only`. The n8n node in
[`integrations/n8n-nodes-academy`](integrations/n8n-nodes-academy) is MIT. If you run a modified
version for others, you offer them its source. The footer's **Source code** link and
`GET /v1/source` point to it (ADR 0178).

Academy is a self-hosted learning platform. Each installation is operated independently.
