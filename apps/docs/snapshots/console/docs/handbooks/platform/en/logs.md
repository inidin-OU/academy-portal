---
title: "Logs"
area: watch
order: 10
---

The Logs area keeps what happened, one page per kind. The logs only read: nothing in them can be
changed or removed. Use them to answer "who did this, and when?", for a data protection audit, and to
follow what the console asked the portal to do.

## How the logs fit together

There are three logs of what people did, one of the AI, one of the platform's errors and one of its mail:

| Log | Holds | Pages | Who reads it |
| --- | --- | --- | --- |
| The console's own log | Every sign-in, change, reading of people's data, change to the team and MCP call in this console, with the address it came from | [Console activity](/logs/console), [Changes](/logs/changes), [Data access](/logs/access), [MCP calls](/logs/mcp), [Sign-ins](/logs/sign-ins), [Team and rights](/logs/team) | Global administrators and auditors |
| The platform log | What the platform team did: in this console, to organisations, and in the portal's platform area before the console existed | [Platform log](/logs/platform) | The whole watching team: global administrators, Operations, Support, Auditors |
| The platform jobs | What the console asked the portal to do, and how it ended | [Platform jobs](/logs/jobs) | The whole watching team (each sees the jobs they asked for; global administrators and auditors see all) |
| The AI outages | When every model of a task of the platform failed, which models and why | [AI outages](/logs/ai-outages) | Those who read the AI's usage: global administrators, Operations, AI, Auditors |
| The errors and events | Every error and warning of the platform's parts, grouped by kind, with a sample and its request | [Errors and events](/logs/events) | Global administrators and auditors |
| The mail log | Every message the portal, this console and the website tried to send, with the recipient's domain only | [Mail log](/logs/mail) | Global administrators and auditors |

The console's own log is split by kind: each line is a **Sign-in**, a **Change**, a **Data access**,
a **Team** change or an **MCP** call, and each page of the Logs area shows one kind (or all, under
Console activity). Something done to an organisation also goes into that organisation's own audit
trail, which its administrators see in the portal.

Reading a log is itself in the log, as a line `logs_read` of the kind **Data access**: which page,
whose lines and whether words were searched for, but never the words themselves. So the newest lines
of [Console activity](/logs/console) and [Data access](/logs/access) are often your own reading.

### Reading a page of the console's own log



All six pages of the console's own log work alike. Newest first, each line shows:

- **When**, with the address it came from in small type below.
- **Who**: the team member's name, with "(you)" for your own lines (point at it for the email, click it
  for their page). **—** when the line has no team member.
- **What**: the kind, the action and its details. The details show in one line; click them to see all
  of them, formatted (the hint says **Show the whole detail**), and again to fold them (**Show it in one
  line**).

Above the list:

1. Pick a person under **Everyone** to see only what they did or what was done to them.
2. Type **Words in the action or its details** (an organisation's id, a tool's name, a ticket number).
3. Click **Search**.

A page shows 100 lines; **Older entries** loads the next ones. With nothing to show, the page says
**Nothing logged here yet.**

[Reading logs and events end to end](logs.reading-logs-end-to-end.section.md)

## AI outages

**Where:** Logs → AI outages

Each task of the platform's AI (the companion, the course factory's steps, reading aloud …) has a chain of
models: when the first fails, the next steps in ([AI providers](/ai), tab Tasks). This page shows when that was not enough:
**every** model of a task failed, so the person or the job got no answer. A model that failed while a later one
answered is not here; that is a fallback, on [AI providers](/ai), tab Use. An organisation's own AI is never here: only the
platform's chains report.

The portal counts the same chain failing the same way once a minute, so a storm of failures is one line a
minute with how many **Times**. Newest first, each line shows:

- **When**: the minute it failed in; with more than one failure, *last at …* below.
- **Task**: the task by the name the AI page gives it, and below how it asked: a streamed answer, a structured
  answer, speech recognition, reading aloud or a pronunciation check.
- **Models given up, and why**: each model of the chain in the order they were tried, with its provider and
  the reason, in the same words as the fallbacks on [AI providers](/ai), tab Use:

| Reason | Means | What to do |
| --- | --- | --- |
| the provider answered with HTTP 529, 503, 500 … | The provider answered with an error: 529 and 503 mean overloaded, 5xx its own fault | Wait; if it lasts, add a model of another provider to the task |
| the provider answered with HTTP 401 or 403 | The provider refused the key | Check the provider's key on [AI providers](/ai), tab Providers |
| no credit left at the provider | The provider's account has no money left | Top up the account at the provider |
| rate limit, also after waiting | Too many requests, also after waiting | Raise the account's limits at the provider, or add a second provider |
| no first sign of an answer in time, the answer stopped for too long, the call took too long | The model stayed silent or ran past the platform's time limits | See the time limits on [AI providers](/ai), tab Tasks; a model of your own server may be too slow |
| paused after an earlier failure | Skipped for a while after it failed, tried last | Look at the line before: why it failed first |
| the answer was not usable | The answer couldn't be used (only where another model may try) | Usually passes; if it lasts, the model may not fit the task |
| no connection to the provider | The provider couldn't be reached | Check the provider's status, or your own server |
| another error | Anything else | The server's log has the provider's words |

Above the list:

1. **Period**: **Today** or the last 7, 30 or 90 days, counted in the platform's time.
2. **All tasks**, **All providers**, **All reasons**: pick one to see only its lines. They offer what the
   period holds, and the one you chose also when another period no longer holds it.

The line above the table, **Failed calls in this period: …**, counts the failed calls with the filters. A page shows 100 lines;
**Older entries** loads the next ones. With nothing to show, the page says *No AI chain of the platform failed
altogether in this period.*

The lines hold no person, no organisation and nothing anyone asked: only the models, the connections, the
reasons and when. They are kept as long as the records of the AI's usage (13 months by the retention plan,
[Retention](/privacy/retention)). The MCP tool `platform_ai_outages` reads the same.

**A ticket for each failing chain.** Every five minutes the console looks at this log. When a task's chain fails on
every model, the platform's team gets one ticket under [Tickets](/tickets), category **Server**, priority **High**, by
**AI outage alarm**, with the task, the models and their reasons, the first and the last failure (in UTC and the
platform's time) and how many calls failed; it mails the team like every alarm's ticket. While that ticket is open,
the same chain failing again opens no second ticket: the count goes on, and the ticket gets a note with the failures
since, at most once an hour, and once a note when the chain answers again (a call of the same task asked the same way: a structured answer for a JSON chain, a streamed one for a chat chain). Resolve or close the ticket when it is
dealt with; the next outage of that chain after that opens a new one. Outages older than an hour when the console
first looks raise no ticket. The ticket's link opens this page for its task.

## Errors and events

**Where:** Logs → Errors and events

The platform's errors in one place, so you don't have to look through each server's journal. The portal's API, its
workers and the course factory, and this console report every error the moment it is logged; every server's log
shipper adds the warnings and errors of the other services (nginx, PostgreSQL, Redis, LiveKit, the lab agent, the
kernel's out-of-memory kills) within 20 seconds. The pages in the browser report theirs too: the portal's
(`portal-web`), this console's (`console-web`) and the website's (`site-web`, with its server as `site-server`), and
the learning app its crashes (`companion`) only when the person has agreed to send them (off by default),
each masked before it leaves, with the page as its pattern and the browser's or app's version, never what a person typed. Their stack's first line names the browser or the app. When a
page of this console fails, it shows **This page failed** with **Try again** (shows the page anew) and **To the
overview**; the error itself arrives here as `console-web`, with the page's pattern instead of its address. The same error happening again
and again is **one kind** with a count: the part, its code, the place in the code and the message's wording make the
kind, not the time, the person or the numbers in the message.

Newest first, each kind shows when it was **Last seen** (and first seen), the **Kind** (its last message, its level
**Warning**, **Error** or **Fatal**, its code and the place in the code), the **Part** (for example `portal-api`,
`portal-worker`, `portal-factory`, `console-api`) with the server and how many organisations it touched, its
**State** and how many **Times** it happened.

Above the list:

1. **Period**: today or the last 7, 30 or 90 days.
2. **All parts**, **All servers**, **All levels**, **All states**: pick one to see only its kinds.
3. **Organisation id**, **Job id**, **Request id**: type one and click **Filter**, for example the organisation a
   ticket came from or the course factory job that failed.

A page shows 100 kinds; **Older kinds** loads the next ones. A link from a job's page (**Errors and events of this
job**) opens the list filtered by that job, with **This job** above it; see
[Reading logs and events end to end](/help#reading-logs-and-events-end-to-end). The fold **Alerts** above the list holds
the alerts on new kinds and spikes and their settings (same chapter).

**Look up a request.** Every request to the platform has an id: nginx gives it, the API takes it over and answers with
it in the header `X-Request-Id`, and every line of the journal and every sample here names it. Type it in the field at
the top and click **Open**: the page **One request** shows everything that request left here, across the portal, its workers and this console,
oldest first. Below it, global administrators fetch the request's lines from every server (see below).

**This request on every server.** On a request's page and on a kind's page (for its last occurrence's request),
**Fetch this request's lines from every server** asks every server whose update helper listens for its journal's lines
that name the request, info lines too, from an hour before it was first seen here to a quarter hour after (else the
last day). Each server answers within about a minute; the page shows each one's state and its lines:

| State | Means |
| --- | --- |
| **Waiting for the server** | Its update helper hasn't fetched the order yet (it asks once a minute) |
| **The server is reading** | The helper fetched it and reads the lines |
| **Answered** | The lines are below |
| **Refused** | Its helper is older and doesn't know the order: run the host probe's `install.sh` there again ([Server](/server)) |
| **Failed** | The helper couldn't read the lines; its note says why |
| **Not fetched in time** | The helper didn't fetch the order within half an hour: the server or its helper is away |

The lines are redacted on the servers and stay in the console a day; the fetch is in the console's log (**Data access**), without the request's id.
The MCP tools `fetch_request_logs`, `fetch_server_logs` and `server_log_fetch` do the same.

### A kind of error

Click a kind to open it: its last message, part, code, **Where in the code** (the file and function it came from), how often and since when, its **Stack**, its
**Last occurrences** (the last 20, each with its time, server, request, job and organisation) and the **Organisations
touched** (their ids and how often; global administrators also see their names).

| State | Means |
| --- | --- |
| **New** | Nobody has looked at it yet, or it came back after it was resolved |
| **Known** | Someone works on it |
| **Resolved** | Fixed. If it happens again, it is **New** again |

Global administrators set the state with **Mark known**, **Mark resolved** or **Mark new**; each change is in the
console's log. Auditors only read.

What is kept: no content, no passwords, tokens, cookies, query strings or email addresses: they are cut out before a
line is written, here and in the journal. A kind not seen for 90 days keeps only its counts (the retention plan,
[Retention](/privacy/retention)); the servers' journals keep everything else 30 days. Reading this page is in the
console's log like every log (**Data access**). The MCP tools `platform_error_kinds`, `platform_error_kind`,
`platform_request_events` and `set_platform_error_state` do the same.

## Mail log

**Where:** Logs → Mail log

Every message the platform tried to send in the last 30 days, one line each: the portal's (sign-in links,
invitations, notices …), this console's (tickets, course reviews, the security watch, the test message under
[Mail](/mail)) and the website's (the forms' confirmations and the team's notices). [Mail](/mail) shows only each
sender's last success or failure; this page shows every message. Use it when someone says a mail never came, or when
one domain keeps refusing.

Above the list, the counts per day: how many messages were **Sent**, **Deferred** and **Failed** on each of the
platform's days. Below, newest first, each message shows:

- **When**, with the sender (**Portal**, **Console** or **Website**) below.
- **Kind**: the kind of mail, its template's key (`invite`, `contact_notice`, `ticket_new` …); `other` where the sender
  names none (the test message under Mail).
- **Recipient's domain**: the part after the @, never the address.
- **Organisation**: the organisation the mail is about (global administrators see its name, auditors its id); **—** for
  the platform's own mail.
- **Result**: **Sent**; **Deferred**, a passing failure (no way to send is set up yet, the mail server could not be
  reached or answered with a 4xx code, Microsoft 365 was busy); **Failed**, refused (a 5xx answer, a sign-in the mail
  server refused, Microsoft 365 refused). With the way (**SMTP**, also the local relay, **Microsoft 365**, or **no way
  set up**), the code (`smtp:550`, `m365:403`, `ECONNECTION`, `not_configured` …) and a short reason without any
  address.

Above the list:

1. **Period**: today or the last 7 or 30 days.
2. **All senders**, **All kinds**, **All results**: pick one to see only its messages.
3. **Recipient's domain** (a subdomain counts too) or **Organisation id**: type one and click **Filter**.

A page shows 100 messages; **Older messages** loads the next ones.

Each deferred or failed message is also an event under [Errors and events](/logs/events), part `portal-mail`,
`console-mail` or `site-mail`, grouped by sender, result, kind and code; deferred ones as warnings, failed ones as
errors. A message sent over SMTP has a hash of its Message-ID, which matches the line of the mail server's own log
(SHA-256 of the Message-ID exactly as the header carries it, with its angle brackets). Nothing else of a message is kept: no address, no subject, no text. Lines go
after 30 days (the retention plan, [Retention](/privacy/retention)). Reading this page is in the console's log like
every log (**Data access**). The MCP tools `platform_mail_log` and `platform_mail_days` do the same.

## Console activity

**Where:** Logs → Console activity

Everything that happened in this console, newest first: sign-ins, changes, reading of people's data,
the team's changes and MCP calls. Start here when you don't know which kind you are looking for. See
[Reading a page of the console's own log](/help#reading-a-page-of-the-console-s-own-log) for the columns
and filters.

## Changes

**Where:** Logs → Changes



What the platform team changed in the console: settings, organisations, prices, AI, courses and
everything else, without sign-ins, reading and MCP calls. The action names what was changed (for
example `organisation_ai_budget`, `operator_setting_changed`, `restore_check_setting`); the details
say which organisation or setting and the new value. Secrets are never in the details.

## Data access

**Where:** Logs → Data access



Who in the platform team looked at, searched, listed or exported people's or organisations' data in
the console. Each line keeps the purpose the person gave before they looked (for example "Sign-in help
the person asked for" with a ticket number, or a few words), and whom it touched: for a search, whom
it found, never what was typed. This is the page for a data protection audit and for a person's
request to know who looked at their data.

To answer "who looked at this person's data?":

1. Open **Data access**.
2. Type the person's id or email under **Words in the action or its details** and click **Search**.
3. Each line says who, when, from where and with which purpose.

## MCP calls

**Where:** Logs → MCP calls



Every tool an AI agent called through a team member's MCP token, with how it ended. **Who** is the
token's owner; the details name the **tool**, the token's id and the outcome:

- `ok`: done.
- `refused`: the token may only read and the tool changes data, or the roles don't open it.
- `error`: the console refused or failed the step (with its status, for example 404).
- `invalid`: the call itself was malformed.

A token's name and scope are under [MCP access](/mcp); the token's id links the two.

## Platform jobs

**Where:** Logs → Platform jobs



The newest jobs the console asked the portal for: it does them with its own mail, store and sessions,
and enters what it did in the platform log. A job comes from a click elsewhere in the console, for
example signing a person out under [People](/people), making someone an organisation's owner, putting
a video back in the queue, releasing a payout run. Most pages wait a few seconds for the job and show
its outcome; one that takes longer goes on in the portal.

Each line shows when it was asked for, its kind (a link to the job's page), its state and who asked:

- **Waiting**: the portal has not taken it yet.
- **Running**: the portal is doing it.
- **Done**: finished.
- **Failed**: the portal couldn't do it; the line says why.

Global administrators and auditors see every job; the others see the jobs they asked for. A job is
never changed or deleted by the console.

### A job's page

**Where:** Logs → Platform jobs, then a job's kind



**Platform job**: a job the console asked the portal for, and how it ended. It shows the **Kind**, the
**Status**, who it was **Asked by**, when it was **Asked**, **Started** and **Finished**, the **Error**
for a failed job, and the **Result** as the portal wrote it, folded with its size (**No result yet.**
while it isn't done). For an organisation's erasure the result holds the counts and the accounting
records archived.

| What you see | Why | What to do |
| --- | --- | --- |
| The mail server refused the message. Try again later. | The portal's mail didn't go out | Look at [Mail](/mail), then do the step again |
| The portal stopped while doing this. Look whether it happened, then try again if needed. | The portal restarted mid-job | Check the result where it shows (the person, the organisation), then repeat if needed |
| The portal couldn't do this; its log has the details. | An error inside the portal | Look at the portal's log on its server |
| The portal doesn't know this job yet: it is older than the console. | The portal is older than the console | Update the portal |
| The portal hasn't finished yet. It goes on; look again in a while. | The job takes longer than the page waited | Look at it here later |
| A job stays **Waiting** | The portal's worker isn't running | Look at the portal's server under [Server](/server) |

## Platform log

**Where:** Logs → Platform log



What the platform team did: in this console, to organisations (also in their own audit trail), and in
the portal's platform area before the console. The newest entries come first, up to 150.

Each entry shows **When**, **Who** (the team member's email), **What** (the action, with its details
in small type; click them to see all of them) and **Where**:

- **Console**: a change in this console. Those who read the team see every kind here; the others see
  only the changes.
- **Organisation**, with the organisation's name: something the platform team did to that organisation
  (its AI budget, its owner, its plan, a restriction). The same entry is in the organisation's own
  audit trail, which its administrators see in the portal.
- **Portal**: what the portal's own platform area logged before the console took it over.

The buttons above the table show **All** or one source: **Console**, **Organisation** or **Portal**.

:::tip
An old link or bookmark to the console's former log page lands here.
:::

## Sign-ins

**Where:** Logs → Sign-ins



Sign-ins to the console, failed ones too, with the address they came from, and every confirmation of
a second step. The actions:

| Action | Means |
| --- | --- |
| `login` | Signed in; the details say how: `totp` (the authenticator's code) or `passkey` |
| `login_failed` | A wrong password, code or passkey; the details count the failures in a row (the tenth locks the account) |
| `login_refused` | A sign-in to a locked or disabled account, refused whatever the password |
| `second_step_confirmed` | Confirmed it's you, for a change that needs it |
| `password_set` | Chose their own password in place of the start password |
| `totp_enrolled` | Set up the authenticator app |

Many `login_failed` lines from an address nobody in the team knows can mean someone is guessing:
tell a global administrator.

## Team and rights

**Where:** Logs → Team and rights



Who joined the team, whose roles changed, who was disabled, enabled, unlocked or reset, and every
passkey and MCP token added or removed. The actions start with `team_` for the team's changes
(`team_added`, `team_roles`, `team_disable`, `team_enable`, `team_unlock`, `team_reset_second_step`,
`team_reset_password`), and name passkeys (`passkey_added`, `passkey_renamed`, `passkey_removed`,
`passkeys_removed`) and tokens (`mcp_token_created`, `mcp_token_revoked`). **Who** is the one who did
it; the details name whom it was done to. Each new account also has a line `staff_created` in its own name,
without an address; an account made on the server with the console's staff command (the first global
administrator of an installation, for example) has only that line.
