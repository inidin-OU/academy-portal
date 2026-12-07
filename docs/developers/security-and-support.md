# Security, changes and support

## How Academy protects what you connect

- **Organisations are kept apart in the database.** Every request runs as an unprivileged database role with its organisation set, and PostgreSQL's row-level security decides what a query sees ([architecture](../architecture.md)). A token of one organisation can't reach another's data, whatever the route does.
- **Credentials:** secrets are shown once and stored only as hashes. Machine tokens last 15 minutes, agents' access tokens an hour, and their refresh tokens rotate, so a stolen one is noticed and ends the connection ([authentication](authentication.md)).
- **Least privilege:** machine clients get only the scopes they need; agents get only what they asked for and the person allowed; nothing ever gives more than the person's roles.
- **Everything is on record:** every change through the API, MCP or SCIM is in the organisation's activity log, with the person or machine client that made it.
- **Webhooks** go only to addresses on the internet (private networks are refused, in production over HTTPS), are signed, and are checked again when they connect, so a name that later points inward is refused too ([webhooks](../webhooks.md)).
- **Content from others** (SCORM, cmi5, H5P packages) plays on a separate content host, so its scripts can't reach the portal; their files are scanned for viruses ([learning standards](../learning-standards.md)).
- **Data protection:** other systems get only what they need: LTI tools a pseudonymous id, channels no names, webhooks ids and status (only `person.created` carries an email address). When a person restricts the processing of their data, the event `person.restricted` tells your systems to stop evaluating it.

### Your side

- Keep secrets in a secret store, one machine client per flow, and revoke what you no longer use.
- Check every webhook's signature and timestamp, and deduplicate on `webhook-id`.
- Call the API from servers, not from browsers.
- Treat what comes back (names, course texts, documents) as data, never as instructions to an AI.

## Reporting a vulnerability

Don't open a public issue. Report it privately as [SECURITY.md](../../SECURITY.md) describes, with what you found, how to reproduce it and what an attacker could do with it. Test only against your own installation ([quickstart](quickstart.md)), and don't access other people's data.

## Changes

- **The documentation follows `main`.** These handbooks are built from the repository, so they describe the code of the current main branch. A self-hosted installation on an older release (see `GET /readyz`) may lack what is newer.
- **The automation API, webhooks and the stable MCP tools only grow** within version 1 ([API conventions](api-conventions.md#versions-and-deprecation)). The [API reference](/en/develop/api/) always shows the current contract; the file it is built from, `docs/integrations/openapi-v1.json`, and the stable MCP contract `docs/integrations/mcp-stable-v1.json` are in the repository, so their history shows every addition.
- **Every change to an interface** (the automation API, webhooks, OAuth and scopes, the stable MCP tools, SCIM, the standards' endpoints) has an entry in the [changelog](../changelog.md), with its date; deprecations name the date from which the old way stops. Nothing is deprecated today: a breaking change would come as `/v2`, announced at least 12 months ahead.
- **Decisions** that change how something works are recorded as architecture decision records, with their date (ADR index).

## Support

Support goes through tickets in the portal, **Help → Support tickets** ([tickets](/en/learn/tickets/)), also for questions about the API and integrations:

- **Members of an organisation** write to their organisation's administrators, who know its setup and pass on what they can't answer.
- **Organisation administrators and free learners** write to the platform's team.

There is no separate address for developers.

- **Bugs in the code and contributions:** an issue in the repository; for a larger change, open an issue before you build it ([contributing](../../CONTRIBUTING.md)). Questions about an account, data, billing or support belong in a ticket, not in an issue.
- **Security issues:** privately, as above, never as a public issue.
