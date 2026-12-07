---
title: "AI agents in the organisation"
sidebar:
  order: 13.5
---

**Where:** Menu → Manage → Security & log → AI agents

People in your organisation can connect their own AI agent (Claude, ChatGPT, Codex and others) to the Academy, with a sign-in or a personal access token. An agent always acts as its person, with that person's roles and rights, and everything it does is in the log. On this page you decide whether that is allowed in your organisation, only for reading, or not at all.

## Fields and buttons

- **Rule for AI agents:** three choices.
  - **Allowed:** agents may do what their person may do. This is the default; nothing changes for anyone.
  - **Read only:** agents only read. They get the reading tools only, as with a read-only access token: every tool that changes something is hidden, and when an agent tries one anyway it is refused. An agent connected while this holds is only allowed to read too, whatever it asked for.
  - **Off:** agents are refused. The Academy answers every agent of your members that the organisation has switched off AI agents, and the page where people connect a new agent shows this instead of **Allow**. Members can't create new access tokens for AI assistants either: the button **Create token** is locked, with a note why. Git tokens for the lab's Git area are no agents and can still be made.
- **Save rule:** saves your choice. It holds at once, for every member and every agent, without anyone signing in again. **Off** asks once more before it is saved, because it also stops your own agents.
- **Last changed on … by …:** below the choices, the last change and who made it.

Switching back is all it takes: tokens and connected agents are never revoked by the rule, so with **Allowed** again they work as before. To stop one person's agent for good, revoke the token under Manage → Integrations → Interfaces → Access tokens; each person disconnects their own agents under My account → My AI agents.

## What the rule covers

| | Covered by the rule |
|---|---|
| Personal access tokens of your members (My account → My AI agents → Access tokens for AI assistants) | Yes |
| Agents your members connected with a sign-in (Claude, ChatGPT, …) | Yes |
| The learning app on your members' phones and computers | No: it is the platform's own app, not an agent |
| Your organisation's integration interface: machine clients, webhooks, SCIM and the HR connection | No: these are your organisation's own connections, under Manage → Integrations |
| Learners with a platform account and no organisation | No: they don't belong to your organisation |

The rule only limits. It never gives an agent more than its person may do, and a person's own roles still decide everything else.

## Who may change it

Administrators and global administrators of the organisation, like everything under Security & log. A global administrator needs two-step sign-in for it, as for every administrative task. Each change goes into the log as **Changed the rule for AI agents**, with the old and the new rule.

An administrator's own agent can read the rule and make it stricter, never looser: with **Read only** it may not change anything, and with **Off** it is refused itself. Loosening the rule again is done here, signed in.

## What your members see

Under My account → My AI agents, members see a notice when your organisation lets agents only read or has switched them off, naming your organisation. With **Off**, **Create token** is locked there and says why. When they connect a new agent, the page where they would click **Allow** says the same.

## When something goes wrong

**An agent reports "The organisation … has switched off AI agents".** The rule is **Off**. Choose **Allowed** or **Read only** and click **Save rule**; the agent works again at once.

**A member can't create an access token: the button is locked.** The rule is **Off**. With **Allowed** or **Read only** they can create tokens again; with **Read only** a new token only reads.

**An agent reports "This connection may only read".** The rule is **Read only**, or the person made a read-only token. The notice under My account → My AI agents tells which.
