---
title: "Running the organisation with an AI agent"
sidebar:
  order: 2
---

**Where:** in your own AI agent (Claude, Claude Code, Codex …), connected to the Academy, with the skills of your roles installed

Administrators, HR and accounting can let their own AI agent do their work in the Academy with them: invite a list of people, set up teams, check sign-in, keep the knowledge sources in order, look after required trainings or the plan. The agent acts with your rights, and everything it does is in the activity log under your name.

## Before you start

1. Connect your agent ([Connecting your own AI agent](/en/learn/assistants/)). Administrator rights through an agent need two-step sign-in, like in the portal.
2. Install the skills from My AI agents → **Skills for your assistant** ([Skills for your assistant](/en/learn/assistant-skills/)): **Administration** for administrators, **People development** for HR, **Finances** for accounting; a global administrator gets all three.



## Which skill does what

| Role | Skill | Examples |
|---|---|---|
| Administrator | Administration | “Invite the people in this list as learners.” · “Put these five people into the team *Night shift*.” · “Test our company sign-in.” · “Which knowledge documents have conflicts?” · “Show today's activity log.” |
| HR | People development | “Which teams are behind on fire safety?” · “Require *Data protection* of the sales team every year.” · “Import this training history.” · “Report of all required trainings as CSV.” |
| Accounting | Finances | “What does our plan include and how much is used?” · “What did we sell in November?” · “Which vouchers are still open?” |

## What the agent asks first

The skills tell the agent to show you what will happen and wait for your “yes” before:

- changes to many people at once: bulk invitations run as a dry run first, and the agent shows you who is new, who already exists and what failed;
- changing roles, suspending or erasing people (erasing cannot be undone);
- deleting teams, rules, webhooks, knowledge sources; running retention;
- anything that costs money: plans, add-ons, lab nodes, the course factory.

The Academy also requires a confirmation for steps that can't be undone or cost money, whatever the agent does.

## What stays in the portal

- Keys and secrets of other systems (client secrets of company sign-in, API keys of AI providers, payment providers, HR systems): you enter them in the portal, never through the agent.
- Creating access tokens, SCIM tokens and connector tokens.
- Your own sign-in, two-step sign-in and passkeys.

## Keeping an eye on agents

- Manage → Security & log → AI agents decides for the whole organisation whether agents are allowed, may only read, or are switched off ([AI agents in the organisation](/en/manage/ai-agents/)). Your own agent can read the rule and make it stricter (it asks you first), but never loosen it: with **Read only** it can change nothing, with **Off** it is refused itself. Loosening it is done on that page, signed in.
- The activity log shows every change, also those made through an agent, under the person's name.
- Manage → Integrations → Interfaces → Access tokens lists every access token in your organisation; you can revoke any of them ([Integrations](/en/manage/integrations/)).
- Deactivating or erasing a person stops all their agents.

More in [When your AI agent has problems](/en/learn/assistant-problems/).
