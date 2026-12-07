# Managing Academy with AI assistants (MCP)

Academy has a built-in [Model Context Protocol](https://modelcontextprotocol.io) server. With it, an AI assistant such as Claude can manage Academy for you: build courses, set up classes and assignments, invite people, check progress, run live sessions, look at sales, and handle the administrative tasks.

- **Address:** `https://<api>/v1/mcp` on your installation's API host, for example `https://api.academy.example.com/v1/mcp` (Streamable HTTP transport; protocol versions `2025-06-18`, `2025-03-26` and `2024-11-05`)
- **Sign-in:** OAuth 2.1 with PKCE, which assistants that support MCP's authorization do by themselves, or a personal access token sent as `Authorization: Bearer acad_…` ([authentication](developers/authentication.md))
- **What it can do:** what *you* can do in the portal, with your role. Learners get learning tools, trainers get course and class tools, and administrators get administration. The platform's tools are in the admin console's own MCP server (ADR 0264).

## Connect

1. Add the server to your assistant.
   - **With OAuth** (assistants that support MCP's sign-in): add only the address. The assistant registers itself and opens Academy's consent page, where you sign in and allow it. It then appears under **My account → My AI agents**, where you can disconnect it.
   - **With a token:** in Academy, open **My account → My AI agents → Access tokens for AI assistants**. Create a token with a name (e.g. "Claude on my laptop") and an expiry, then copy it; it is shown only once. Then, for example in **Claude Code:**
     ```
     claude mcp add --transport http academy https://api.academy.example.com/v1/mcp --header "Authorization: Bearer acad_…"
     ```
     In **Codex**, put the token into the environment variable `ACADEMY_TOKEN` and add to `~/.codex/config.toml`:
     ```toml
     [mcp_servers.academy]
     url = "https://api.academy.example.com/v1/mcp"
     bearer_token_env_var = "ACADEMY_TOKEN"
     ```
     With OAuth instead: `codex mcp add academy --url https://api.academy.example.com/v1/mcp`, then `codex mcp login academy`.
     Other MCP clients (Cursor, VS Code, Claude Desktop through `mcp-remote`, …): add a Streamable HTTP server with the address and the `Authorization` header.
2. Install the skills for your roles (next section). They are optional, but the assistant then knows the order of the steps and when to ask you.
3. Ask, for example:
   - "Create a course *Fire safety* with two modules and a short quiz, then publish it."
   - "Make a class *Night shift* with these people, assign *Fire safety* due 30 November, and tell me who is behind."
   - "Invite the people in this list as learners." The assistant shows a preview first.
   - "What did we sell this month?"

## Skills for your assistant

Under **My account → My AI agents → Skills for your assistant** every person downloads skills for their roles, packed for their assistant (ADR 0502):

- **Claude:** `academy-claude.zip`, a plugin (`academy/.claude-plugin/plugin.json`, `.mcp.json` with the address, `skills/<skill>/SKILL.md`). Upload it under Customize → Plugins in claude.ai or the desktop app, or unpack it into `~/.claude/skills/` for Claude Code.
- **Codex:** `academy-codex.zip`, a local plugin marketplace (`.agents/plugins/marketplace.json`) with the plugin `academy` (`plugin.json`, `mcp.json`, skills with `agents/openai.yaml` naming the MCP server). The skill folders also work copied into `~/.agents/skills/`.

| Skill | Roles | Covers |
|---|---|---|
| `academy-basics` | everyone | `whoami`, `my_agent_rule`, toolsets, `search_tools`/`call_tool`, asking before costs, deletions and mass changes, limits |
| `academy-learner` | everyone with `learn` (not a plain `org_admin`), free learners | courses, plan, practice, labs, certificates, mentoring, messages, a team lead's view |
| `academy-trainer` | `teach` | building a course from the person's material, revising, translating, classes, live sessions, grading |
| `academy-mentor` | `mentor` | mentoring plans, slots, packages, shared material |
| `academy-admin` | `manageOrg`, `manageKeys` | people, roles, teams, job profiles, HR connections, sign-in, integrations, knowledge, security, the rule for AI agents |
| `academy-hr` | `manageHr` | required trainings, records, employment, skills, automation |
| `academy-finance` | `manageFinance` | plan, add-ons, sales, vouchers, payouts |

- The sources are `apps/api/agent-skills/<skill>/SKILL.md`; `{{product}}`, `{{webUrl}}` and `{{mcpUrl}}` are filled in from the installation. Each package adds `references/tools.md` per skill, generated from the tool list.
- `apps/api/test/agent-skills.test.ts` fails when a skill names a tool that doesn't exist, or that the skill's roles may not use.
- The package holds no credential. Routes: `GET /v1/me/agent-skills` and `GET /v1/me/agent-skills/{claude|codex}`, signed in, not reachable as tools.

## Safety

- **Same rules as the portal:**
  - Every tool calls the same API route the portal uses, as you.
  - Roles, organisation boundaries and validation all apply.
  - Every change is recorded in the activity log under your name.
- **Your current role:** a role change takes effect for the token at once. Tools above your role aren't listed and can't be called.
- **Confirmation:** irreversible tools (erase a person, delete a class or document, destroy encryption keys) only run with `confirm: true`. The server tells the assistant to ask you first. Bulk invitations default to a dry run.
- **Read only:** tick *Read only* when you create a token. The assistant then sees only reading tools, and the API refuses every change made with that token, whatever your role would allow. Tokens of auditors on the platform are always read only (ADR 0175).
- **Scopes for agents signed in with OAuth** (ADR 0341): an agent may ask for less than everything, and the consent page shows what it asked for. The person can allow it or deny it, but cannot widen it. A malformed request (another `response_type`, no S256 PKCE) is shown as an error page, not sent back to the agent's redirect address (ADR 0357).
  - `mcp`: everything the person may do. Agents that ask for nothing else, or only for scopes from other systems such as `openid`, get this, as before.
  - `learn:read`: reading what every learner may do: courses, lessons, progress, notes, classes, appointments, Creative Space, groups, mentoring.
  - `learn:write`: changing those things: progress, notes, quizzes, assignments, registrations, Creative Space, the AI companion, Pro.
  - `messages`: one's conversations with people and with the platform team.
  - `purchase`: prices, checkouts and orders on invoice, vouchers, one's purchases and subscriptions (also cancelling them).
  - `voice`: speaking and listening through the installation's servers. No tool needs it; the learning app uses it on the REST API (ADR 0344), which only the app's own client may call directly.
  - Teaching, a manager's team and reports, people, administration and finances need `mcp`. Each tool's scope is listed in [mcp-tools.md](mcp-tools.md).
  - A scope never gives more than the person's roles allow. The API checks the scope on every request made for the agent, not only in the tool list. Integration routes refuse agents with fewer scopes than `mcp`.
  - A refresh may keep or narrow the scopes (`scope` in the refresh request), never widen them. *My account → My AI agents* shows what each agent was allowed.
- **The organisation's rule** (ADR 0503): an organisation's administrators choose under *Manage → Security & log → AI agents* whether its members' agents are `allowed` (the default), `read_only` or `off`. It covers its members' personal access tokens and the agents they connected with OAuth; the platform's own learning app, the organisation's integration API and platform accounts without an organisation are not affected.
  - `read_only`: as with a read-only token. `tools/list`, `search_tools` and `call_tool` offer reading tools only, and the session made for each call refuses every change.
  - `off`: the endpoint answers `403 agents_off` with the organisation's name, and the consent page offers no *Allow* (`POST /v1/oauth/authorize` with `allow: true` answers the same), and no new personal access token is made (`POST /v1/me/tokens` with scope `api` answers the same; Git tokens are still made).
  - It is read on every request, like the roles: a change holds at once, and tokens are never revoked by it, so switching back restores them. `my_agent_rule` tells an agent its organisation's rule; `agent_rule` and `set_agent_rule` are the administrators' tools (an agent can only make the rule stricter). Each change goes to the organisation's audit log.
- **Without an organisation:** free learners and the platform team create tokens in their account too, or connect their agent with OAuth like people in an organisation (ADR 0342). Their assistant acts as the platform account and sees the tools that work without an organisation.
- **Revoking access:**
  - Revoke a token under *My account* to cut off an assistant at once.
  - *Sign out on all devices* revokes all your tokens. Erasing a person deletes theirs.
  - Only a hash of each token is stored. Tokens expire after 30, 90 or 365 days, or never, as chosen in the portal (the API takes 1 to 366 days). Agents signed in with OAuth get access tokens for an hour, renewed with a rotating refresh token that lasts 60 days.
- **Rate limit:** 600 requests a minute per person; above it `429 too_many_attempts` until the next minute.
- **Browsers:** requests carrying an `Origin` header are accepted only from the web app's own address (`CORS_ORIGINS`).

## Stable tools

Tools marked ★ in [mcp-tools.md](mcp-tools.md) keep the promise of the automation API v1 (ADR 0347):
- Their names, routes, scopes, input and output fields are only ever added to.
- A breaking change comes as a new tool, announced 12 months ahead.

The contract is [integrations/mcp-stable-v1.json](integrations/mcp-stable-v1.json); `apps/api/test/mcp-stable.test.ts` holds the tools to it (`UPDATE_MCP_CONTRACT=1` adds to it). The other tools follow the routes and may change.

## Toolsets

There are far too many tools to list at once, so they come in toolsets, like the portal's menu areas:

| Toolset | What's in it |
|---|---|
| `learn` | my courses, plan, companion, Pro, lab, progress, certificates; also reading courses and my team |
| `teach` | courses, lessons, classes, programmes, exams, presentations, videos, live sessions |
| `creative` | Creative Space: rooms, canvases, boards, projects, submissions, feedback |
| `exchange` | mentoring, community board, messages, groups, support tickets |
| `people` | teams, reporting lines, skills, evidence, mandatory trainings, reports |
| `manage` | organisation, sign-in, integrations, knowledge, AI, branding, retention |
| `finance` | plan and usage, payments, vouchers, learner bookings |

- **What is listed:** the assistant first lists the toolsets of your roles. Everyone gets `learn`, `creative` and `exchange`. Trainers and mentors also get `teach`. Admins also get `people`, `manage` and `finance`. HR gets `people`, accounting gets `finance`.
- **Choosing yourself:** add `?toolsets=learn,teach` or `?toolsets=all` to the server address.
- **Everything else:** two tools are always there. `search_tools` finds any tool you may use, also in toolsets that aren't listed, and `call_tool` runs it by name. So the assistant reaches everything your roles allow, without carrying every tool around.

## Coverage

Every route of the API has a tool, or deliberately none for a stated reason (ADR 0175). The list of routes still waiting for a tool has been empty since step M9.

A test keeps it that way, so new features can't stay out of reach of assistants. Deliberately never through MCP:
- signing in;
- your own tokens, second factor, passkeys and account deletion;
- issuing credentials;
- what other systems call with their own credentials (SCIM, webhooks, content runtimes, the automation API);
- public sign-up forms;
- real-time connections.

**The organisation's course factory** (ADR 0530): trainers' agents read the topic kits (blocks, versions with their check list, every unit's review results and second opinions, runs with cost and cap, the estimate, research, sources, translations) and carry out the person's decisions: release or return a run's step, approve or block a version, stop a run (`confirm: true` = the person decided it in the conversation). The kit's audit entries then say `via: agent` with the client. Starting runs that have an estimate (`start_topic_kit_block`, `start_topic_kit_blocks`, `start_topic_kit_translation`) takes `confirmed`: the estimate the person was shown, the cap they confirmed and, for every due block, their number. The server compares it with the estimate it keeps (`estimate_changed`, `estimate_incomplete`, `agent_start_cap`, `agent_start_unconfirmed`) and notes the agent's start in the run's log. Checking a draft, a design, a project path, a source search and retrying a run have no estimate and start only in the course studio. **Continuing a run at its cost cap is never an agent's step:** `POST /v1/admin/kits/jobs/{id}/resume` refuses access tokens on the REST API too (`resume_in_person`), so no agent raises a cap. **Building the kit** (part 3): `create_topic_kit`, `update_topic_kit`, `archive_topic_kit`, `save_topic_kit_competencies`, `save_topic_kit_block`, `create_topic_kit_version`, `update_topic_kit_version`, `delete_topic_kit_version`, `save_topic_kit_module`, `delete_topic_kit_module`, `save_topic_kit_project`, `approve_topic_kit_project`, `compose_topic_kit_course`, `course_from_topic_kit`. Every change but a new topic sends the revision it read as `If-Match` (the topic's, or the draft's; `revision` in the views, `topicRevision` in each answer), compared to the microsecond in the database: missing `kit_revision_required` (428), another one `kit_changed` (409), so a change sent twice lands once. A version an agent writes names its `author` (`agent_author_required`); composing never starts a translation (`agent_compose_translate`); agents create at most 20 topics and 300 versions per organisation a day (`agent_kit_limit`, platform setting `agentKitLimits`). Deleting a topic stays in the course studio.

## Files

- **Uploading:** a tool takes the file as Base64, up to about 4 MB. Examples are handouts, submissions, pictures, the profile photo and packages.
- **Uploading larger files (ADR 0504):** an agent that runs commands on the person's computer (Claude Code, Codex CLI) calls `create_upload_link` with the file tool, that tool's arguments without the file, the file's exact size and its SHA-256. It gets a one-time HTTPS address with its own key, valid 15 minutes, and a ready `curl -T` command. The upload runs that tool's route as the person, with their roles at that moment; `finish_upload` returns the route's answer and closes the link. The link takes only that file, works once, stops when the token is revoked, and is never made for read-only tokens. Making and using a link is recorded in the organisation's audit log, or in the platform's own log for a platform account. At most 5 open links per person and 30 an hour; the size limit is `MAX_UPLOAD_BYTES` and each route's own. Agents without a shell upload larger files in the portal.
- **Downloading:** a file comes back inside the tool's result, up to 4 MB. Text files such as CSV or calendar files come as text, anything else as Base64. Examples are certificates, exports and attachments.

Not available through MCP:
- **Files over 4 MB:** download them in the portal, and upload them there unless the agent can use an upload link (above). Live-session recordings stay with the host's browser.
- **Joining a live session's audio and video**, or starting a mentoring call.
- **Chatting with the built-in AI companion:** the assistant is already an AI. It can read the conversations, though.
- **Secrets of other systems:** API keys, passwords, client secrets. Enter them in the portal.
- **Your own credentials:** tokens, password, second step, passkeys, deleting your account.

## Tools

Every tool, by toolset, with who may use it: [MCP tools](mcp-tools.md) (generated, with the current count).
