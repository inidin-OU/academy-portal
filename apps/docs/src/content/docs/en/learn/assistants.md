---
title: "Connecting your own AI agent (MCP)"
sidebar:
  order: 1
---

**Where:** Your picture, top right → My AI agents



With the Model Context Protocol (MCP), your own AI agent such as Claude, Codex or ChatGPT can use the Academy on your behalf: read courses and notes, help you plan, write messages, or as a trainer create courses. The agent runs with you or in your account with its provider, not in the Academy. It can do exactly what your role allows, and everything is in the activity log.

The page **My AI agents** has three parts:

- **Connect your own AI agent:** the Academy's address and how to connect, and the list **Connected agents**.
- **Skills for your assistant:** packages that teach Claude or Codex how to work here for your roles ([Skills for your assistant](/en/learn/assistant-skills/)).
- **Access tokens for AI assistants:** keys for agents that can't sign in by themselves.

## Who does what

| Step | Where | Who |
|---|---|---|
| Connect an agent | My AI agents, and the agent's own settings | You, for yourself |
| Install the skills (recommended) | My AI agents → Skills for your assistant, and the agent | You |
| Pay for the agent | Its provider (Anthropic, OpenAI, …) | You or your employer, under your plan with them |

## How to

1. Under “Connect your own AI agent”, open “How to connect an agent” (with the line “Claude, ChatGPT, Claude Code, Codex”; it is open while no agent is connected) and copy the Academy's address.
2. Add it to your agent as a connector or MCP server; the steps for each agent follow below.
3. Your agent opens the Academy: sign in, check what it asks to do, and click “Allow”. An agent or app may ask for less than everything, e.g. only reading your learning or only your messages; it then can't do more. Under “Connected agents” you see what each one was allowed and disconnect it any time.
4. If your agent can't sign in by itself, click “Create token” under “Access tokens for AI assistants”. In the window, give it a name and an expiry, confirm that it's you (password, code or passkey) and click “Create token”. Copy the token straight away and enter it in your agent: it isn't shown again. “How to connect” below the tokens opens numbered steps with the server address, the Claude Code command, the Codex settings and how other MCP clients send the token.
5. Install the skills for your assistant ([Skills for your assistant](/en/learn/assistant-skills/)). Without them the agent still works, but it has to find its way through hundreds of tools by itself.

The steps for the agents follow their providers' documentation as of November 2026; their menus change from time to time.

### Claude (claude.ai and the desktop app)

1. In Claude, open **Customize → Connectors → + Add → Add custom connector**.
2. Enter a name (e.g. “Academy”) and the Academy's address, then **Continue**.
3. Claude opens the Academy: sign in and click **Allow**.

On the Free plan, Claude allows one custom connector. If your organisation uses Claude Team or Enterprise, an owner there can add the Academy for everyone; each person still signs in with their own account.

### Claude Code

Run the command shown under “How to connect an agent” in a terminal (`claude mcp add --transport http academy <address>`). Then start Claude Code, type `/mcp`, choose `academy` and sign in in the browser. With the plugin from [Skills for your assistant](/en/learn/assistant-skills/) you don't need the command: the plugin brings the address along.

### Codex (CLI, IDE extension and app)

Run the two commands shown under “How to connect an agent”:

1. `codex mcp add academy --url <address>` adds the Academy.
2. `codex mcp login academy` opens the Academy in your browser: sign in and click **Allow**.

With a token instead: “How to connect” under the tokens shows the lines for `~/.codex/config.toml`. Codex then reads the token from the environment variable `ACADEMY_TOKEN`, so the token is never written into the file.

### ChatGPT

Settings → Connectors, switch on developer mode, **Create**, paste the address and choose the sign-in “OAuth”. Then sign in to the Academy and click **Allow**.

### Other MCP clients

Add a Streamable HTTP server with the Academy's address. If the client can't sign in with OAuth, create an access token and send it as the header `Authorization: Bearer …`.

## When your organisation limits agents

Your organisation's administrators decide whether AI agents are allowed in the organisation, only for reading, or not at all. When it lets agents only read, they get the reading tools only and every change is refused; when it has switched agents off, they are refused there, and you can't connect a new one or create a new access token (the button **Create token** is locked). A notice at the top of My AI agents tells you so, with your organisation's name; while agents are switched off, “How to connect an agent” isn't shown, and while they may only read, the dialog for a new token says that every token reads only anyway. Your tokens and connected agents stay: they work again as soon as the administrators allow agents. Agents in your own platform account, without an organisation, are not affected, nor is the learning app.

## Fields and buttons

- **Name:** In the token window. So you recognise the token later.
- **Expires:** In 30 days, 90 days, a year, or never. Shorter is safer.
- **Read only:** The agent only gets reading tools and can't change anything.
- **Revoke:** The token stops working at once.
- **Disconnect:** In “Connected agents”. The agent loses access straight away, after the question “Disconnect “…”? It loses access straight away.”

:::tip
- Treat a token like a password: whoever has it can act as you.
- What the agent reads in the Academy goes to its provider (for example Anthropic or OpenAI) under your agreement with them.
- An agent sends files up to about 4 MB in its messages. Claude Code and the Codex CLI upload larger ones (videos, packages) with a one-time link: see [Large files with an AI agent](/en/teach/large-files-agent/).
:::

## Connecting an agent

When an AI agent (e.g. **Claude, Codex, ChatGPT, Claude Code**) asks to connect, the Academy shows **Connect an AI agent?** with what **The agent can** do, e.g. **Allowed: everything you may do**; allow it, or **Deny**.

## What the agent can and can't do

- **Can:** everything you can do in the Academy with your roles: as a learner your courses, plan, notes, flashcards, labs, certificates, mentoring and messages; as a trainer courses, classes and live sessions; as an administrator, HR or accounting the parts of the organisation you look after. See [Learning with your own AI agent](/en/learn/assistant-learning/), and for trainers “Building courses with Claude or Codex” in the trainers' handbook.
- **Asks you first:** before anything that costs money or AI budget, can't be undone, or changes many people at once, a well-behaved agent shows what will happen and waits for your “yes”. The Academy makes it pass a confirmation for those steps. The skills tell it to ask.
- **Can't:** sign in for you, change your password, second step, passkeys or tokens, enter keys of other systems, join live audio or video, or talk to the Academy's own AI companion (it can read your conversations with it). Files go through the agent's messages up to about 4 MB; larger ones need a one-time upload link (Claude Code, Codex) or the portal.

When something doesn't work, see [When your AI agent has problems](/en/learn/assistant-problems/).
