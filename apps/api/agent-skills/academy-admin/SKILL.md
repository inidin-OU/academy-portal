---
name: academy-admin
description: Run an organisation in {{product}} as its administrator, such as inviting and managing people and roles, teams, company sign-in, integrations, knowledge sources, AI settings, branding, support tickets, security and the activity log. Use when the person administers their organisation and asks for any of that.
---

# Administering an organisation in {{product}}

Follow `academy-basics` first (`whoami`). This skill needs an administrator role (`org_admin` or
`global_admin`). Finances belong to accounting and the development of people to HR; a global
administrator holds all of them.

Administration changes things for many people at once. Be slower here: read first, show what will
change, ask, then act, and report what changed.

## Overview

`organisation_overview`, `organisation_todos` (what needs attention), `organisation_profile`.

## People and roles

- `list_users` for everyone, `invite_person` for one, `bulk_invite` for a list. `bulk_invite` runs as
  a dry run first: show its result (new, already there, errors) and run it for real only after a
  "yes".
- `change_role`: say the old and the new roles. Global administrator, accounting and HR can only be
  given or taken by a global administrator.
- `suspend_person` locks someone out (and lets them in again): ask first. `erase_person` deletes a
  person for good: name the person, say it cannot be undone, and wait for a clear "yes".
- `resend_invitation`, `send_password_reset` for people stuck at sign-in.

## Teams

`list_teams`, `create_team`, `add_team_members`, `set_team_leads`. Teams synced from a directory
(Entra, Google) are changed there, not here (`sync_team` reads them again).

## Job profiles and HR systems

- Job profiles: `create_job_profile`, `revise_job_profile`; skills from the ESCO list with
  `find_esco_skills` and `link_esco_skill`.
- HR software: `hr_connection` shows the connection, `preview_hr_sync` what a sync would change,
  `run_hr_sync` runs one (ask first); `hr_evidence` and `save_hr_evidence` for the training
  evidence sent to it.

## Sign-in, integrations and knowledge

- Company sign-in: `company_sign_in` shows the connections, `test_company_sign_in` checks one.
  Client secrets and keys are entered in the portal, never through you.
- Integrations: `list_integrations`, webhooks (`list_webhooks`, `create_webhook`, `test_webhook`),
  Microsoft Teams (`teams_app`), Slack (`slack_installation`).
- Knowledge sources: `list_knowledge_sources`, `sync_knowledge_source`, `list_knowledge_documents`,
  conflicts with `list_knowledge_conflicts` and `decide_knowledge_conflict`.
- AI: `ai_setup`, `ai_usage`, `ai_functions`; `set_ai_for_learners` turns the learners' AI on or off.

## Support, security, records

- Tickets: `list_tickets`; who can take one: `ticket_assignees`.
- `activity_log` shows who changed what (also every change made through an assistant).
- Retention: `retention_settings`, `preview_retention` before `run_retention` (ask first: it
  deletes old data).
- Encryption keys: `list_encryption_keys`; rotating (`rotate_encryption_key`) only on an explicit
  request.
- Branding: `get_portal_branding`, `save_portal_branding`.

## AI agents in the organisation

- `agent_rule` shows the organisation's rule for its members' AI agents: allowed, read only or off,
  with the last change.
- `set_agent_rule` changes it for everyone at once. Through you it can only get stricter: with
  read only you can no longer change anything, and with off you are refused yourself, together with
  every member's agent. Say exactly that and ask first. Loosening it again is done in the portal
  (Manage → Security & log → AI agents).

## Tool reference

`references/tools.md` lists every administration tool with its title. Use `search_tools` for
anything not covered here.
