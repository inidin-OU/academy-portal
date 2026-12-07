---
title: "Developing and integrating"
sidebar:
  order: 0
  label: "Overview"
---

For developers who connect other systems to Academy, and for those who work on Academy itself. New here? Start with the [quickstart](/en/develop/quickstart/): a local Academy, your first API calls and a webhook in about fifteen minutes.

## The projects

- [The open-source projects](/en/develop/open-source/): the portal, the admin console and the learning app, how they meet, how releases are made, and the licence.
- [Security policy](/en/develop/security/): how to report a vulnerability privately, and which versions get fixes.

## What do you want to do?

| Goal | Use | Start here |
|---|---|---|
| Automate onboarding, offboarding or reporting for an organisation | the automation API, with a machine client | [Automation API](/en/develop/automation-api/), [flows](/en/develop/automation-flows/), [reference](/en/develop/api/) |
| React when something happens (a person joins, a training is overdue, a certificate is issued) | webhooks, or REST hooks from n8n, Zapier, Make | [Webhooks](/en/develop/webhooks/) |
| Build a workflow in n8n | the n8n node | [n8n node](/en/develop/n8n/) |
| Let an AI assistant act for one person | MCP, signed in with OAuth or a token | [MCP](/en/develop/mcp/), [MCP tools](/en/develop/mcp-tools/) |
| Launch Academy courses from Moodle, Canvas and others, or other tools from Academy | LTI 1.3, SCORM, cmi5, xAPI, H5P | [Learning standards](/en/develop/learning-standards/) |
| Sign people in with their company account, provision them from the directory | OpenID Connect, SAML 2.0, SCIM 2.0 | [SSO and SCIM](/en/develop/sso-scim/) |
| Connect the HR system, Microsoft Teams, Slack or calendars | the built-in connections | [HR, Teams, Slack, calendars](/en/develop/workplace/) |
| Bring documents in, search them, take data out | connectors, the knowledge search, exports | [Knowledge and data export](/en/develop/knowledge-and-data/), [building a connector](/en/develop/connector-sdk/) |
| Build on the learning app's interface | the routes and stable MCP tools it may use | [Learning app](/en/develop/learning-app/) |
| Run Academy on your own servers | `install.sh` and `deploy/update.sh` | [Self-hosting](/en/develop/self-hosting/) and the handbook [Run a server](/en/operate/) |
| Work on Academy's code | the repository | [Architecture](/en/develop/architecture/), [local development](/en/develop/development/), [contributing](/en/develop/contributing/) |

## The basics

- **Addresses:** every installation has its own API host, for example `https://api.academy.example.com`. Routes start with `/v1/`.
- **Credentials:** machine clients for automations, OAuth or personal access tokens for assistants, SCIM and connector tokens for those protocols: [authentication and scopes](/en/develop/authentication/).
- **Rules for every call:** errors, rate limits, pages, `Idempotency-Key` and the version 1 promise: [API conventions](/en/develop/api-conventions/).
- **Security, changes and support:** [security and support](/en/develop/security-and-support/).

## About these pages

These pages are the repository's own documents and describe the code of its main branch. Each page links its source under "Edit page". The architecture decision records stay in the repository; [Architecture](/en/develop/architecture/) links their index. The admin console's contracts, [platform jobs](/en/develop/platform-jobs/) and [database consumers](/en/develop/database-consumers/), are for those who work on the console.
