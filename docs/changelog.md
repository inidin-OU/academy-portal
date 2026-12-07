# Changelog of the interfaces

Every change to what other systems rely on, newest first: the automation API (`/v1/integration-api/…`), webhook events and payloads, OAuth and scopes, the MCP tools marked ★, SCIM, LTI and the other standards' endpoints. Each entry has its date and says what you may have to do. Deprecations name the date from which the old way stops; the [version 1 promise](developers/api-conventions.md#versions-and-deprecation) gives at least 12 months.

Changes inside the portal that no other system sees are not listed here; they are in the repository's history and its decision records.

Kinds of entries:

- **Added:** new routes, fields, scopes, error codes, events or tools. Nothing to do; code that ignores what it doesn't know keeps working.
- **Changed:** a behaviour within the promise, for example a new limit or a stricter check.
- **Deprecated:** something that will stop, with the date and what replaces it.
- **Removed:** only in a new major version, never within v1.

## 2026-12-03: Corrective commission invoices for sales reported late

A sale whose payment is reported only after the commission invoice of its month was issued gets a corrective invoice for that month (ADR 0552). A month can be invoiced from its end in UTC, no longer a day later.

- **Added:** `corrects` in the commission invoices of `GET /v1/admin/marketplace/commission-invoices`: on a corrective invoice, the number of the month's invoice it corrects (with `number` null until the run issues it). `GET /v1/admin/marketplace/commission-invoices/{month}/{number}`: an issued invoice by its number, the month's own or a correction; MCP tool `marketplace_commission_invoice_by_number`.
- **Changed:** `issuableFrom` of an open month is the first day of the next month (it was the second). The platform issues a finished month's invoice by itself within six hours of the month's end; until now only on the first request.

## 2026-12-03: The company's documents in its time zone

Invoices, commission invoices, payout statements, the sellers' report and the DSA figures count in the company's time zone, UTC. See [time zones](time-zones.md#the-companys-documents-stage-3).

- **Added:** `issuable` and `issuableFrom` in the commission invoices of `GET /v1/admin/marketplace/commission-invoices`: whether a month's invoice can be issued now, and from which day (a day after the month's end in UTC). `currentYear` in `GET /v1/admin/marketplace/seller-report`.
- **Changed:** an invoice's date and the year of its number come from the same moment in its zone; documents print their date with the zone named. Documents issued before keep their date. A commission month, the sellers' report's quarters and years and the DSA's months are cut at midnight in UTC. Without `year`, the sellers' report is for the company's year before this one.

## 2026-12-03: Certificates and study plans in the learner's own time zone

- **Added:** `timeZone` in a training certificate (`GET /v1/certificates/{id}`): the learner's zone when they completed the round. The certificate names the day of completion and of validity in it.
- **Changed:** Pro's calendar file of study blocks (`GET /v1/pro/planner.ics`) gives each event in the zone the block was planned in (`DTSTART;TZID=…`, with a VTIMEZONE), no longer as a floating time.

## 2026-12-02: A learner's deadlines in their own time zone

A deadline given as a date ends at 24:00 of that day in each learner's own time zone. See [time zones](time-zones.md).

- **Added:** `dueOn` (a date) in `POST /v1/courses/{id}/assign`, instead of `dueAt` (not both). The class keeps the date; each learner's `dueAt` in the views is the end of that day in their zone, and `dueOn` names the date. `dueAt` as an instant works as before.
- **Changed:** a required training's round is due at the end of the learner's Nth day, and stays valid until the end of the day the recurrence months later, both in their zone; `training.due_soon` and `training.overdue` follow these moments. Imported external evidence completes at the start of its day and is valid until the end of its last day, in the learner's zone, no longer in UTC.

## 2026-12-02: An organisation's own time zone

Organisations count their own periods in their own time zone (`tenants.time_zone`, set under Organisation → Profile → General; organisations from before the change are on Europe/Paris). See [time zones](time-zones.md).

- **Changed:** `team.training_overview` goes out once per ISO week of the organisation, in its zone; `week` and the event's de-duplication key are that week. Before, the week was cut in the platform's zone.
- **Changed:** scheduled training reports and saved reports reach each recipient on Mondays or the first of the month at 08:00 in the recipient's own zone, no longer at 08:00 UTC. A saved report with recipients in several zones goes out in steps, the earliest first.
- **Changed:** the organisation's plan month, its daily AI budget (the `budget_exhausted` error comes when its own day's budget is used) and its knowledge files read per day count in its zone.

## 2026-11-23: Beta

The baseline: everything described in this handbook on this date.

- **Automation API v1** with machine clients and 21 scopes ([automation API](integrations/api-v1.md), [reference](integrations/openapi-v1.json)).
- **Webhooks v1** with the events in [webhooks](webhooks.md), signed after Standard Webhooks, and REST hooks for automation tools.
- **MCP** with OAuth 2.1 for agents and personal access tokens; the stable tools are in [mcp-stable-v1.json](integrations/mcp-stable-v1.json) ([MCP](mcp.md)).
- **SCIM 2.0**, company sign-in with OpenID Connect and SAML 2.0 ([SSO and SCIM](developers/sso-scim.md)).
- **LTI 1.3** as tool and platform, **SCORM 1.2**, **cmi5**, **xAPI** and **H5P** ([learning standards](learning-standards.md)).

Nothing is deprecated.
