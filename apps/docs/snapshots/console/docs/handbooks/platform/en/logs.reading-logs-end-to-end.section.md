## Reading logs and events end to end

**Where:** Logs → Errors and events, Logs → Mail log, and the server cards under [Server](/server)

The way from "something went wrong" to the line that says why, across every part of the platform. Everything below
is for global administrators and auditors (fetching lines from a server is for global administrators only), and every
reading is itself in the console's log (**Data access**).

### What lands where

| What | Where it goes | How long |
| --- | --- | --- |
| Errors and fatal errors of the portal's API, its workers, the course factory and this console | [Errors and events](/logs/events), the moment they are logged | 90 days after a kind was last seen, then only its counts |
| Warnings and errors of every other service on every server (nginx, PostgreSQL, Redis, LiveKit, the lab agent, the kernel) | [Errors and events](/logs/events), by each server's log shipper within 20 seconds | 90 days, as above |
| Errors of the pages in the browser (portal, console, website) and crashes of the learning app (only with the person's consent) | [Errors and events](/logs/events) (`portal-web`, `console-web`, `site-web`, `companion`) | 90 days, as above |
| Every mail the portal, this console and the website tried to send | [Mail log](/logs/mail), the recipient's domain only | 30 days |
| Info lines (everything else a service writes) | Each server's journal; never in the console unless you fetch them | 30 days on the server |

Nothing in any of them holds content, passwords, tokens, cookies, query strings or email addresses: they are cut out
on the server before a line is written, and again in the console.

### Following one request across the servers

Every request to the platform carries an id from nginx onwards (the header `X-Request-Id`, 8 to 64 letters and
digits). The API answers with it, a person's error page shows it, a ticket may quote it, every journal line and every
kept occurrence names it.

1. Find the id: in a ticket, in a sample's **Request** column on a kind's page, or in **The request that started it**
   above a job's kinds.
2. Type it under **Look up a request** on [Errors and events](/logs/events) and click **Open**: **One request** lists
   every error and warning the request left, across the portal, its workers, the course factory, this console and the
   servers, oldest first.
3. For the info lines too, click **Fetch this request's lines from every server** there (global administrators): every
   server whose update helper listens answers within about a minute with its journal's lines that name the request.
   The lines stay a day in the console.

A job of the course factory names its own id in every line, and its organisation; a platform job too. So a job's
kinds are one click away: **Errors and events of this job**.

### From a job to its errors, and back

- On a platform job's page (Logs → Platform jobs, a job's kind) and on each job of a course's **Activity** tab,
  **Errors and events of this job** opens the list filtered by that job, for the last 90 days.
- Above that list, **This job** says what the job is (a course factory job or a platform job, its kind and state), with
  **Open the job** (the platform job's page, or the platform's own course), **Open its organisation** (a course of an
  organisation, which the console doesn't show) and **The request that started it** (a factory job's request).
- On a kind's page, each occurrence's job links to the same places, and an organisation's name (global
  administrators) to the organisation.

### A mail that never came

Open [Mail log](/logs/mail), type the recipient's domain and the period. **Deferred** or **Failed** with its code says
what the mail server answered; the same failure is an event under Errors and events (`portal-mail`, `console-mail`,
`site-mail`). A message sent over SMTP carries a hash of its Message-ID, which matches the mail server's own line.

### A server's own lines

**Fetch log** on a server's card under [Server](/server) (global administrators): one of its services or all of ours,
the last 15 minutes up to a day, redacted, the newest 45 KB. The card's **Logs** part shows when its log shipper last
delivered, how many lines it had to drop and how many wait. A shipper silent for 15 minutes while the server answers
opens a platform ticket, and the ticket hears when it delivers again.

### Alerts

Every five minutes the console looks at the errors and raises an **alert** for:

- **New kind**: a kind of error (level Error or Fatal) never seen before. Each kind once.
- **Spike**: a kind that, within one window, happens at least as often as set and far more often than its own baseline,
  the average of a window over the last hours. Warnings too. A kind needs an hour of history first, and after a spike
  the same kind stays quiet for six hours.

The alerts go to **one platform ticket** under [Tickets](/tickets) (category **Server**, priority **High**, **Urgent**
when a kind is fatal), each line with a link to its kind. While that ticket is open, the next alerts are a message on
it; resolve or close it when they are dealt with, and the next alert opens a new ticket. The ticket shows nothing but
the kinds' parts, levels, codes, redacted messages and counts.

On [Errors and events](/logs/events), the fold **Alerts** (new kinds and spikes) shows the alerts of the last 7 days:
when each was **Raised**, **Why** (a **New kind**, or a spike with its window and baseline), the kind, how many
**Times**, and its **Ticket** (**Open the ticket**, or *not filed yet* until the next look files it). A kind's own
page lists its alerts too.

The same fold holds the alarm's settings. Global administrators change them and click **Save the alarm**; auditors
read them:

| Setting | Means | Default |
| --- | --- | --- |
| **Alert on new kinds of error** | Raise an alert for a kind never seen before | on |
| **Alert on spikes** | Raise an alert when a kind rises far above its baseline | on |
| **Window (minutes)** | How long a window is, 5 to 240 | 15 |
| **Baseline (hours)** | How far back the baseline averages, at least four windows | 24 |
| **Times the baseline** | How many times its baseline a window must bring | 10 |
| **At least (times)** | The fewest occurrences in a window that count as a spike | 50 |

Each alert is a line `ops_event_alert` of the console's log, each change of the settings `ops_event_alarm_set`. The
MCP tools `platform_error_alerts`, `set_platform_error_alarm` and `platform_error_job` do the same; the kind's tool
`platform_error_kind` carries its alerts.

### How long everything is kept

| What | Kept |
| --- | --- |
| A kind of error with its samples, organisations and alerts | 90 days after it was last seen; then its counts only |
| The mail log | 30 days |
| Info lines in each server's journal, nginx's logs, the update helper's log | 30 days on the server |
| Lines fetched into the console | a day; then who fetched what and when stays |

The periods are rows of the retention plan, [Retention](/privacy/retention).
