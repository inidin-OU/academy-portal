---
title: "Large files with an AI agent"
sidebar:
  order: 42
---

**Where:** In your AI agent (Claude Code, Codex CLI), once it is connected to the Academy (see [Connecting your own AI agent](/en/learn/assistants/))

An AI agent hands a file to the Academy inside its message, and that stops at about 4 MB. Videos, recordings, SCORM and content packages or big handouts are larger. An agent that runs commands on your computer, such as Claude Code or the Codex CLI, uploads them with a one-time upload link instead. Agents in a browser or a chat app (claude.ai, ChatGPT) can't run commands: upload large files there in the portal.

## How it works

1. Ask your agent to upload the file, e.g. “Upload `C:\Videos\Intro.mp4` as the file of the video lesson *Getting started*”.
2. The agent works out the file's size and its SHA-256 checksum and calls `create_upload_link` with the tool the file is for (e.g. `upload_video_source`, `upload_scorm_package`, `upload_course_file`) and that tool's other fields.
3. The Academy answers with an address that works once and for 15 minutes, and a ready `curl` command. The agent runs it on your computer: the file goes straight to the Academy.
4. The agent calls `finish_upload` and tells you what came of it: the new file, or why it was refused.

The upload counts as yours: the same rights, checks (file type, size, malware, AI marking) and storage limits apply as when you upload in the portal, and it is in the activity log under your name: your organisation's, or the platform's own if you learn without an organisation.

## What the link is bound to

- **You and your agent's connection.** If you disconnect the agent, revoke its token, or lose the role the upload needs, the link stops working.
- **One file.** Its exact size and checksum are fixed when the link is made. Another file, even of the same size, is refused.
- **One place.** The tool and its fields (which course, which lesson) are fixed too.
- **Once, for 15 minutes.** After one try, successful or not, the link is used up; the agent asks for a new one.

Agents connected “read only” can't make upload links. At most 5 links can be open at once, and an agent can make 30 an hour.

## When something goes wrong

| What the agent reports | What it means | What to do |
|---|---|---|
| `upload_mismatch` | The file sent is not the one the link was made for: other size or checksum, or the upload was cut off. | Let the agent make a new link and send the file again. |
| `upload_link_invalid` | The link was already used, has expired, or the key is wrong. | Let the agent make a new link. |
| `token_revoked` | The agent's connection was revoked or expired after the link was made. | Connect the agent again (My AI agents). |
| `forbidden` | You no longer have the role the upload needs. | Ask an administrator of your organisation. |
| `too_many_upload_links` | 5 links are open already. | Finish them, or wait 15 minutes until they expire. |
| “Nothing was uploaded yet” | `finish_upload` was called before the `curl` command ran. | Let the agent run the command first. |
| An error of the tool itself (e.g. `too_large`, `already_uploaded`) | The upload arrived, but the place refused it, as it would in the portal. | Fix what the message says, then use a new link. |

:::tip
- The link's key is like a short-lived password for this one file: it is shown to your agent only. Don't paste it into chats.
- In Windows PowerShell the command is `curl.exe`; the agent knows this.
- This server takes files up to the size your platform allows (10 GB by default); each place has its own limit, e.g. SCORM packages or handouts.
:::
