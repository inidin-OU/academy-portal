---
title: "When your AI agent has problems"
sidebar:
  order: 4
---

**Where:** your AI agent's messages, and My AI agents in the Academy

The Academy answers every refused step with a short message. Your agent usually shows it to you as it is. Find it here.

## Connecting

| What you see | Why | What to do |
|---|---|---|
| “sign in with OAuth, or use a personal access token (My account → AI agents) as a Bearer token” | The agent sent no token, or one that was revoked, has expired or belongs to a deactivated person | Connect again by sign-in, or create a new token |
| “Unknown client or redirect URI. Remove the connection in your AI agent and add it again.” | The Academy no longer knows the agent's registration | Remove the connector in the agent and add it again |
| The agent opens the Academy, but nothing happens after **Allow** | The browser blocked the way back to the agent (Claude Code, Codex: a local address) | Try again; keep the terminal open while you sign in |
| “You have too many access tokens. Revoke one you no longer use first.” | A person can have at most 20 active tokens | Revoke an old token under Access tokens for AI assistants |
| “Two-step sign-in is required for administrators: …” | An administrator's agent can't use administrator rights without two-step sign-in | Set up two-step sign-in under My account |

## Working

| What you see | Why | What to do |
|---|---|---|
| “This access token may only read; this tool changes data.” | The token was made with **Read only** | Create a token without it, or connect by sign-in |
| “This connection wasn't allowed “…”, which this tool needs. Connect the agent again and allow it.” | You allowed the agent only some parts when you connected it | Disconnect it, connect again and allow more |
| “this connection was not allowed …; connect the agent again and allow it” | The same, for a step behind the tool | As above |
| The agent says a tool doesn't exist or isn't allowed | Your roles don't include it (e.g. teaching without the trainer role) | Ask your administrator for the role, or do it in the portal |
| “About 4 MB through an assistant; larger: create_upload_link (agents with a shell), else the portal.” | Files go through the agent's messages only up to about 4 MB | Claude Code or Codex: let the agent upload with a one-time link ([Large files with an AI agent](/en/teach/large-files-agent/)); otherwise upload the file in the portal |
| The agent waits and then reports “too_many_attempts” | More than 600 requests in a minute | Wait a minute; ask the agent to do less at once |
| “Invalid arguments: …” | The agent sent a value in the wrong form | Usually the agent corrects itself; otherwise tell it the date or value again |

## The agent does something you didn't want

- Everything it changed is in the Academy under your name. Undo it in the portal, or ask the agent to.
- Disconnect it at once under My AI agents → **Disconnect**, or revoke its token.
- Install the skills ([Skills for your assistant](/en/learn/assistant-skills/)): they tell it to ask you before costs, deletions and changes to many people.
