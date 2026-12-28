# Retention

How long the portal keeps the platform's own data, and who deletes it (ADR 0324). Organisations set their own periods for their data under Manage → Retention (ADR 0057); this page is about what the platform keeps as controller: free accounts, its sales, its support queue, its AI use and the server's logs.

## The plan

The periods are rows of the table `platform_retention_plan`, which the API's daily sweep reads; the periods themselves, what happens then and who does it are listed once, in the admin console's handbook, **Support → Retention** ([Administer the server](/en/administer/)), where the console shows the plan, what is due next and the last run.

## The daily sweep

The API runs it once a UTC day after 03:00, right after the organisations' retention. Each run is a row in `platform_retention_runs` with counts only (how many of each kind went, and per kind what is due now, within 30 days and the earliest date) and the kinds that failed. A failing kind doesn't stop the others; the API's log says why, and the next day's run tries again. Each run does a bounded amount: what is left goes the next day.

- **Inactive accounts.** Only accounts of the platform itself: never an organisation's own accounts, nor the platform's team, nor an account with a running Pro subscription or whose person restricted the processing of their data. The person is mailed in their language with the date; signing in once takes the notice back and starts the 24 months again. Without the email (the mail server refused it), nothing is erased; the sweep tries again the next day. On the date, the memberships, the account and its files are erased, the organisations the person learned at get a notice, and the person a confirmation.
- **Accounting records.** When an account or an organisation is erased, its invoices, orders, payouts and ledger entries move to the table `accounting_archive` first, with the organisation's seller details and the buyer of a platform sale. The portal only adds to it; the console shows it to its accounting role. Seven years after the end of their financial year (a record of 2026 on 1 January 2034) the sweep deletes them, and the platform's ledger, marketplace invoices, payouts and ended Pro subscriptions of that age.
- **Tickets** of the platform's queue go three years after they were resolved or closed, with their attachments in the files store. An organisation's queue is the organisation's.
- **Error events** (ADR 0667, the console's Logs → Errors and events): a kind of error not seen for 90 days loses its samples, message, stack and organisations; its count and dates stay. The same holds for the errors the browsers and the learning app report (ADR 0669): to find and fix faults, on legitimate interest; masked on the device and again on the server, with the page's pattern, the browser's or app's version and platform and the organisation's id, never the person's.
- **Mail log** (ADR 0668, the console's Logs → Mail log): one line per message the portal, the console and the site tried to send (the recipient's domain only, the kind, the result and a short error; no address, subject or text) goes 30 days after the send.

## Records of processing: logs and error reports

The retention plan is the platform's record of what it keeps as controller: each row has its period and its reason, shown under the console's Privacy → Retention (the rows `server_logs`, `ops_events` and `mail_log`; their reasons were brought up to date by the console's migration 0058). For logging and error reports (ADR 0671):

| Processing | Purpose and legal basis | Data | Kept |
|---|---|---|---|
| **Server logs** (journal, nginx, the update helper's log, on every server) | Security and fault finding; legitimate interest, Art. 6(1)(f), Art. 32 GDPR | What each service writes, redacted: no passwords, tokens, cookies, query strings, email addresses or content; addresses of requests in nginx's access log. Warnings and errors also go to the console's error events; info lines only when someone fetches them (a day in the console) | 30 days on the server |
| **Browser error reports** (the portal's, the console's and the website's pages) | Finding and fixing faults; legitimate interest, Art. 6(1)(f) GDPR | Masked message and stack, the page's pattern (no ids), the browser's family, version and system, the request id, the organisation's id where a session is known; never what was typed, never a name or an address | 90 days after the kind was last seen, then counts only |
| **App crash reports** (the learning app) | Finding and fixing faults; consent, Art. 6(1)(a) GDPR and the national rules implementing Art. 5(3) of the ePrivacy Directive. No personal data. Off by default: without consent the app captures, queues and sends nothing. The app asks once after pairing; the person withdraws in the app ("Fehlerberichte senden" or the privacy cockpit), which deletes what waits on the device at once | Type, masked message and stack, app version and platform, a count, the organisation's id where the app's account belongs to one | 90 days after the kind was last seen, then counts only |
| **Mail log** (portal, console, website) | Delivery problems and complaints; legitimate interest, Art. 6(1)(f), Art. 32 GDPR | Time, kind, the recipient's domain only (never the address, subject or text), organisation, way, result, a short redacted reason, a hash of the Message-ID | 30 days |

Recipients: nobody outside the platform. The console's global administrators and auditors read them, and every reading is in the console's log. The data stay on the installation's own servers.

The learning app's on-device crash queue and its reports need consent under ePrivacy Art. 5(3) (Directive 2002/58/EC). The app's reports are opt-in, off by default, and nothing is queued on the device without consent; the consent is recorded in the app with its notice version. Browser error reports and server logs stay on legitimate interest. No change on the servers (ADR 0671, ADR 0669).

## Server logs

Every server of the installation keeps its logs 30 days (ADR 0666). One script does it everywhere, `deploy/host-probe/log-retention.sh` (byte for byte the same in the console's, the website's and the lab node's repositories). It sets:

- the journal (`/etc/systemd/journald.conf.d/academy-retention.conf`): `MaxRetentionSec=30day`, a new file every day. It holds the output of the API, the web app and every other service, and the server's sign-ins;
- nginx's logs (`/etc/logrotate.d/nginx`), where nginx runs: rotated daily, 30 kept, none older than 30 days;
- the update helper's log (`/var/log/academy-host-update.log`), where the helper is installed: its own `/etc/logrotate.d/academy-host-update`, daily, 30 kept, compressed. That log is ours, so it is rotated even where you keep the server's logs yourself.

Where it runs, by the server's role:

| Role | Set by |
|---|---|
| Console | every update of the console (`deploy/update.sh`, step "Log retention") |
| Portal | `install.sh` and every update's companions (`deploy/update.sh`) |
| Website | every update of the website (its `deploy/update.sh`) |
| Lab node | its `install.sh`, which is also its update |
| Media (rtc) and TURN | the portal's `install.sh --roles rtc` or `turn`; run it again to repair |
| Database | the host probe's `install.sh` (it runs the script beside it), or by hand: `sudo bash deploy/host-probe/log-retention.sh` |

The host probe's `install.sh` runs it on every server it is installed on, so a server whose own update doesn't run it gets it there too.

`ACADEMY_LOG_DAYS=14` sets other days and `ACADEMY_LOG_RETENTION=no` leaves the journal and nginx's logs to you. Either counts from the deploy settings of the repository that runs it, else from the first of this machine's deploy settings that sets it: the console's `/etc/academy/admin/deploy.env`, the portal's `/etc/academy-portal-deploy.env`, the website's `/etc/academy/site/deploy.env`. On a server with none of them (a database, lab, media or TURN server), put it in the environment of the installer, e.g. `sudo ACADEMY_LOG_RETENTION=no ./install.sh`.

Not set by any update, and yours to keep to the same 30 days: Docker's container logs in a Docker installation (its default driver keeps them without an age limit; set `log-opts` in `/etc/docker/daemon.json` or ship them to the journal), PostgreSQL's own server log, and what the hosting provider, the mail relay and payment and AI providers log.

## Organisations after leaving (ADR 0374)

The retrieval period is 30 calendar days after the agreed switch transition or effective termination. The switch API's 1–365-day extension concerns the transition, not the retrieval or erasure delay. An export ZIP expires 30 days after creation independently; it never extends a contract deadline. A longer retrieval period needs an express documented agreement and an updated case/schedule, not a global setting.

Erasure follows without undue delay and within 30 further days (DPA 2026-11-4 § 7(2), Terms 2026-11-3 §§ 11(3)/16(3)). ORG_DELETE_AFTER_EXPORT_DAYS is the operator's execution target, allowed 7–30, default 30. A delayed sweep must not extend it. The hourly sweep plans during retrieval, sends two notices and prepares an operations ticket seven days ahead. Operations executes the job on time; the sweep does not erase organisations automatically. Mail, job, lab-node or provider failures require immediate follow-up, not a new deadline.

A verified controller instruction to erase rather than retrieve uses the separate [platform job path](platform-jobs.md#erase_organisation), with authority, receipt date, scope, confirmation and deadline kept in the organisation-linked ticket. It does not wait for the standard retrieval schedule. Give a detailed confirmation only after checking file/provider outcomes; identify statutory retention and backup/provider residuals with deadlines. Restore must reapply the erasure journal before normal access.

Before rollout, check values above 30 (startup now rejects them), existing accepted contracts and pending exits. The new template does not retroactively replace agreements; earlier stricter obligations still apply. Review changed schedules and notices before normal operation.
