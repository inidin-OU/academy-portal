# Documentation

These files are the source of the **Run a server** and **Develop and integrate** handbooks on the
docs site (`apps/docs`). The site publishes them as they are, so
a fix here is a fix there. The handbooks for learners, trainers and organisations are in
[`apps/docs/src/content/docs/en/`](../apps/docs/src/content/docs/en/). The portal's Help reads
the same files.

## Understand the platform

| Document | What it answers |
|---|---|
| [What the Academy does](features.md) | Every area of the beta, with the decisions behind it |
| [Future features](future-features.md) | What is not built yet, the known limits, and what was decided against |
| [Architecture](architecture.md) | How the portal is built today: modules, tenancy, events, encryption, AI gateway |
| [The open-source projects](open-source.md) | The four projects, public availability, integration, versions and releases |
| Architecture decision records | More than 400 decisions with date, status and what changed them later |
| [High-level design](HLD.md) | The original target design, superseded where the ADRs decided otherwise |

## Run a server

| Guide | |
|---|---|
| [Install](install.md) | One installer: natively on one server or split into roles, with the admin console installed first; Docker installs the portal before its console |
| [Deploy and update](deploy.md) | How updates run, what CI checks, the certificates and the services on the host |
| [Configuration](configuration.md) | Every setting with its default and meaning (generated from the code) |
| [Backups](backups.md) · [Retention](retention.md) | What to back up, how to restore, and what is deleted when |
| [AI time limits](ai-time-limits.md) | How long a model may take before the next model of its task answers |
| [Relay nodes](relay-nodes.md) · [Live logistics](live-logistics.md) | Media and relay servers for live sessions |
| [Company sign-in](org-sign-in.md) · [Portal branding](portal-branding.md) | Per-organisation sign-in, colours, logo and domain |
| [Mascot](mascot.md) · [DSA procedures](dsa-procedures.md) · [Content Credentials](content-credentials-runbook.md) | Operator settings and procedures |

## Develop and integrate

| Guide | |
|---|---|
| [Local development](development.md) | The setup, demo data, help screenshots, the checks, and how releases are built |
| [Quickstart](developers/quickstart.md) · [authentication and scopes](developers/authentication.md) · [API conventions](developers/api-conventions.md) | A local Academy, the first API calls and a webhook; credentials; the rules for every call |
| [Contributing](../CONTRIBUTING.md) | Licence of contributions, code style, tests, generated files |
| [Automation API](integrations/api-v1.md) · [automation flows](integrations/automation.md) | The versioned API for n8n, Zapier, Make, Power Automate and scripts |
| [Webhooks](webhooks.md) | Events sent to your systems, and how to check their signature |
| [MCP](mcp.md) · [MCP tools](mcp-tools.md) | Assistants that act for one person, exactly within that person's rights |
| [Connectors](connectors.md) · [connector SDK](connector-sdk.md) · [connector protocol](connector-api.md) | Knowledge sources and how to build your own |
| [Learning standards](learning-standards.md) · [SSO and SCIM](developers/sso-scim.md) | SCORM, cmi5, xAPI, H5P and LTI 1.3; company sign-in and directories |
| [HR, Teams, Slack, calendars](developers/integrations-workplace.md) · [knowledge and data export](developers/knowledge-and-data.md) | The built-in workplace connections; searching documents and taking data out |
| [Learning app](learning-app.md) | The interface the learning app uses |
| [Platform jobs](platform-jobs.md) · [database consumers](database-consumers.md) | The contracts with the admin console |
| [Self-hosting for developers](developers/self-hosting.md) · [security and support](developers/security-and-support.md) · [changelog](changelog.md) | Running it yourself, how changes are announced, and what integrators must do |
| [Role test scenarios](testing/role-scenarios.md) | What every role and role combination must see and do |
| [Evaluating knowledge answers](testing/knowledge-evaluation.md) | Runs sets of cases against the model that answers from the knowledge: three sets, the route as configured, critical failures apart |
