---
title: "Skills for your assistant"
sidebar:
  order: 2
---

**Where:** Your picture, top right → My AI agents → Skills for your assistant



Skills teach Claude or Codex how to work in the Academy: which tools to use for a task and in which order, what to ask you before it acts, what costs money, and what it can't do here. You get the skills of your roles, packed for your assistant. Install them once; download them again when your roles change.

The package holds the Academy's address and the skills' texts. It holds **no password, token or key**: your assistant signs in with your own account the first time it uses the Academy.

## Which skills you get

| Skill | For | What it covers |
|---|---|---|
| **Basics** | everyone | how to work in the Academy safely: who you are, finding tools, asking before costs and deletions |
| **Learning** | learners, also without an organisation | courses, plan, practice, labs, certificates and messages |
| **Teaching** | trainers | build courses from your material, classes, live sessions, grading |
| **Mentoring** | mentors | mentoring plans, slots, packages and shared material |
| **Administration** | administrators | people, roles, teams, sign-in, integrations, knowledge and security |
| **People development** | HR | required trainings, records, employment, skills and automation |
| **Finances** | accounting | plan, add-ons, sales, vouchers and payouts |

A global administrator gets administration, people development and finances. An administrator without another role gets no learning skill.

## Fields and buttons

- **Your skills:** the skills of your roles, each with what it covers.
- **Download for Claude:** the file `academy-claude.zip`, a plugin for claude.ai, the Claude desktop app and Claude Code.
- **Download for Codex:** the file `academy-codex.zip`, for the Codex CLI, the IDE extension and the Codex app.
- **Version …:** changes when the skills change: new roles, new functions of the Academy or another address. If this browser downloaded an older version, the page says “Your skills changed since your last download (new roles or a newer Academy). Download them again and replace the old ones.”
- **How to install:** the steps below, folded.

## How to install

The steps follow the providers' documentation as of November 2026.

### Claude (claude.ai and the desktop app)

1. Click **Download for Claude**.
2. In Claude: **Customize → Plugins → Add → Upload plugin**, and choose `academy-claude.zip` as it is (don't unpack it).
3. Open the plugin's tab **Connectors** and connect **academy**. Sign in to the Academy and click **Allow**.

If your Claude plan offers no plugins: add the Academy as a connector ([Connecting your own AI agent](/en/learn/assistants/)), unpack the zip and upload each folder in `academy/skills/` under **Customize → Skills → Upload a skill**, zipped on its own (the folder itself inside the zip, e.g. `academy-trainer/SKILL.md`). Skills need “Code execution and file creation” switched on in Claude.

### Claude Code

1. Click **Download for Claude** and unpack the file into the folder `.claude/skills` in your home folder (on Windows `%USERPROFILE%\.claude\skills`), so that `.claude/skills/academy/.claude-plugin/plugin.json` exists.
2. Start Claude Code, type `/mcp`, choose **academy** and sign in to the Academy in your browser.

To try it for one session only: `claude --plugin-dir <unpacked academy folder>`.

### Codex CLI and IDE extension

1. Click **Download for Codex** and unpack `academy-codex.zip`.
2. Copy the folders in `academy-codex/plugins/academy/skills` into the folder `.agents/skills` in your home folder (on Windows `%USERPROFILE%\.agents\skills`).
3. Add the Academy and sign in, with the two commands shown on the page: `codex mcp add academy --url <address>` and `codex mcp login academy`.

### Codex app

1. Unpack `academy-codex.zip`.
2. Add the folder as a plugin marketplace: `codex plugin marketplace add <unpacked academy-codex folder>`.
3. Restart the app, open **Plugins** and install **academy**; sign in to the Academy when asked.

## Updates and removal

- **New roles or a newer Academy:** download again and replace the old folder or plugin. The skills name the tools of your roles at the time of the download.
- **Removing:** delete the plugin or the skill folders in your assistant, and disconnect it under “Connected agents”. Removing the skills alone doesn't cut the assistant off.

## When something doesn't work

| What you see | Why | What to do |
|---|---|---|
| Claude: the upload is refused, the manifest is missing | The zip was unpacked and packed again with another folder level | Upload the downloaded `academy-claude.zip` as it is |
| The assistant doesn't use the skills | They are in the wrong folder, or the assistant was running when you copied them | Check the folder (`.claude/skills/academy`, `.agents/skills/academy-…`) and restart the assistant |
| The assistant says it can't reach the Academy | It isn't signed in yet | Claude Code: `/mcp` → academy; Codex: `codex mcp login academy`; claude.ai: the plugin's Connectors tab |
| The assistant tries something your role doesn't allow | Skills of an earlier role, or it guessed | Download the skills again; the Academy refuses the step anyway |
