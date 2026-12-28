# Monitoring and logs

How to see whether an installation is well: the admin console's server status, the host probe on every server, the health addresses, the services and their logs, and how long logs are kept.

## The console's server status

**Watch → Server** in the admin console shows the machines the portal runs on: load, memory and every disk, sampled every five minutes, against the limits that open a ticket (load 1.5 × the CPUs, memory 90 %, each disk 90 %, database connections 80 % of the most there can be). A machine without a sample for 15 minutes counts as silent. The tabs **Over time**, **Database** and **Restore checks** show the history, the database's size and connections, and the monthly restore checks. The console's **Watch → Attention** lists what needs someone. The pages are described in the handbook [Administer the server](/en/administer/).

## The host probe on every server

Every server shows in the server status as its own entry through its host probe: node_exporter (the pinned upstream build, Go 1.27) on the server's private address, port 9100, TLS 1.3, answering only the console's client certificate. A timer, `academy-host-probe-facts`, adds the commit each part runs. The probe sends nothing by itself. The full description: [The host probe](/en/operate/host-probe/).

- **The console's machine** gets it with the console's installer.
- **Lab nodes, media and TURN servers** get it from their installer when you answer `HOST_PROBE_CLIENT_CERT` with a copy of the console's `/etc/academy/admin/host-probe/client.crt` (nothing secret in it).
- **The database server:** run the console's `deploy/host-probe/install.sh --client-cert client.crt --listen <its private address>` there, and open port 9100 to the console in its firewall.
- **Which servers the console reads** comes from its `/etc/academy/roles.env`: `PORTAL_ADDRS`, `ADMIN_ADDRS`, `WEB_ADDRS`, `DB_ADDRS`, `LAB_ADDRS`, `LIVE_ADDRS` (media and TURN servers) and `MONITOR_SERVERS` (`role[,role]@address`). After adding an address there, run the console's update.
- **A server set up again** has a new probe certificate: the console shows "another certificate"; **Accept the new certificate** there.

The script sets itself up on Debian and Ubuntu only. On other systems, install node_exporter by hand as the console's host probe page describes.

## Health addresses

- `https://api.academy.example.com/healthz` answers `{"status":"ok"}` while the API runs. It is open to everyone.
- `/readyz` says whether the API is ready and names the running release (its commit and when it was built). nginx answers it only to the machine itself and to `ADMIN_ADDRS` and `THIS_ADDR` of `/etc/academy/roles.env`; everyone else is refused. On the server: `curl -s http://127.0.0.1:4000/readyz`.
- The updates check `/readyz` of the API and `/` of the web app after every restart, for up to 60 seconds.

## The services

| Server | Services (`systemctl status …`) |
|---|---|
| web: the portal | `Academy-api`, `academy-portal`, `nginx`; with modules: `livekit`, `academy-relay`, `docling`, `docling-large`, `academy-names`, `clamd@scan` (RHEL-like) or `clamav-daemon` (Debian, Ubuntu), `academy-c2pa` (only where the signer runs in a container), `academy-connectors`, `academy-git-gate`, `academy-preview-certs`, `academy-openbao` (only with `KMS=openbao`), `docker` |
| web: the console | `academy-admin-api`, `academy-admin`, the timers `academy-maintenance-state.timer` and `academy-restore-check.timer` |
| web: the website | `Academy` |
| web, tunnel for lab nodes | `wg-quick@academy-lab`, `academy-lab-tunnel-sync.timer` |
| lab node | `academy-lab-agent`, `docker`; `academy-lab-pair` while pairing; `wg-quick@academy-lab` for a tunnel node |
| media server | `livekit`, `nginx` |
| TURN server | `coturn` |
| every server with the host probe | `prometheus-node-exporter`, `academy-host-probe-facts.timer` |

On the portal's, the console's, the media and the TURN servers, the units run in `academy.slice`, with memory limits from `/etc/academy/sizing.env` (`deploy/provision.sh`). When memory runs short, systemd-oomd stops one of them first; sshd is the last thing to go.

## Logs

All services log to the journal:

```bash
journalctl -u Academy-api -u academy-portal          # the portal
journalctl -u academy-admin-api -u academy-admin        # the console
journalctl -u academy-lab-agent -u academy-lab-pair     # a lab node
journalctl -u livekit -f                                # LiveKit, following
journalctl -u academy-relay                             # the relay node
```

- **An update's output** is printed where you run it. Lines starting with `!!` are failures or warnings; `== ` starts a section. Keep the output when you ask for help (it holds no secrets).
- **nginx** logs to `/var/log/nginx/`; certbot to `/var/log/letsencrypt/`.
- **Docker installation:** `docker compose -f deploy/docker/compose.yml logs` in the portal's checkout.

**One line per JSON object, the same fields everywhere** (ADR 0667): `time`, `level`, `component` (`portal-api`,
`portal-worker`, `portal-factory`, `console-api` …), `host`, `requestId`, `job` (`{kind, id}`), `tenant` (an
organisation's id only), `code`, `msg`, `stack`. Secrets, cookies, query strings, email addresses and content never
reach a line. Every request has an id: nginx sets `X-Request-Id` when the request has none, the API checks it (or makes
one) and answers with it, so a person's error report or a ticket can name it. Find a request's lines with
`journalctl -u Academy-api -o cat | grep <id>`; a factory job's with `grep '"id":"<job id>"'`.

**Errors in one place:** every error of the portal's API, its workers and the course factory, and of the console, also
goes to the console's **Logs → Errors and events**, grouped by kind with a count, the last samples and their request
ids (kept 90 days, then only the counts). An uncaught error that ends the API is noted in
`<STORAGE_DIR>/.ops-events/ops-fatal.jsonl` and reported at the next start. The portal's pages report their uncaught
errors there as `portal-web` (`POST /v1/client-errors`), the learning app its crashes as `companion`
(`POST /v1/app/errors`), the console's pages as `console-web` and the website as `site-web` and `site-server`
(ADR 0669).

**Every mail:** each message the portal, the console and the site try to send is a line of the console's **Logs → Mail
log** (ADR 0668): when, the kind, the recipient's domain (never the address), the organisation, the way, sent, deferred
or failed with a short reason, and the SHA-256 of the Message-ID, to find the relay's own line (`journalctl -u postfix`
shows `message-id=<…>`; hash it as it stands, with its brackets). A deferred or failed one is also an event under Errors and events (`portal-mail`, `console-mail`,
`site-mail`). Kept 30 days.

**Every server's warnings and errors too** (ADR 0670):
a log shipper beside the host probe (`deploy/host-probe/log-ship.sh`, the timer `academy-log-ship.timer`) reads the
journal and nginx's, PostgreSQL's and Redis's own log files every 20 seconds and sends their warnings and errors, the
kernel's out-of-memory kills and systemd's reports of failed units to the console, redacted on the server. The API's
own error lines it leaves out (the API sends them itself). It uses the host probe's certificate and the update helper's
settings, so it is installed with the probe (`install.sh` with `log-ship.sh` beside it) and renewed with each portal
deploy where the probe is. While the console can't be reached it keeps at most 20 000 lines, then drops the oldest and
says how many; the console's server page shows when each server's shipper last delivered and opens a ticket after
15 minutes of silence. Its state: `/var/lib/academy-log-ship`; its own log: `journalctl -u academy-log-ship`.

**Info lines stay on the server** and the console fetches them when someone asks: a server's lines of the last minutes,
or every server's lines of one request id, through the update helper's order `logs` (it runs `log-ship.sh lines` as
root and answers with the newest 45 KB, redacted). A server's probe installed before the log shipper existed needs its `install.sh`
run again with `host-update.sh` and `log-ship.sh` beside it for that.

**Alerts** (ADR 0671, the console's ADR 0053): every five
minutes the console looks at Errors and events. A kind of error (level error or fatal) never seen before, and a kind
that in one window (15 minutes) happens at least 50 times and ten times its own baseline (the average window of the
last 24 hours), each raise one alert. The alerts go to one platform ticket under **Tickets** (category Server, high;
urgent when a kind is fatal) with a link to each kind; while it is open, further alerts are a message on it, and once
it is resolved or closed the next alert opens a new one. The team changes the numbers under Errors and events,
**Alerts**; each alert is also on its kind's page and in the console's log. Nothing else (no mail list, no chat) is
alerted: the team's channel is the platform ticket, as for a silent server or shipper.

**From a job to its errors:** every line and event of a course factory job names the job (`factory.<kind>` and its
id), every platform job too (`platform.<kind>`). In the console, **Errors and events of this job** on a platform job's
page and on each job of a course's Activity tab opens its kinds; that list links back to the job, its organisation and
the request that started it (`kit_jobs.request_id`). On a server:
`journalctl -u Academy-api -o cat | grep '"id":"<job id>"'`.

**Following a request by hand on a server:** `journalctl -o cat --since -1h | grep <request id>` on each server; or in
the console **Fetch this request's lines from every server** on the request's page, which asks every server's update
helper for the lines and shows them within about a minute.

**How long:** 30 days on every server: the journal, nginx's logs and the update helper's `/var/log/academy-host-update.log` ([Retention](../retention.md#server-logs)); in the console, a kind of error 90 days after it was last seen (then only its counts) and the mail log 30 days. What each of these holds, why and on which basis: [Records of processing](../retention.md#records-of-processing-logs-and-error-reports). Each role's installer or update sets it, and the host probe's installer too; on the database server, run `sudo bash deploy/host-probe/log-retention.sh` once if the probe was installed before this came.

## The data folder and the disks

- `sudo academy-data-dir status`: each data folder, where it is, its size, and the free space.
- Every hour the sizes go to the host probe as `academy_data_dirs.prom`, so the server status shows a disk filling up.
- The lab images take a few GB per language on each node; the installer warns when a node has less than 100 GB free without a data folder.

## Other checks

- `sudo academy-network check`: the firewall's rules, checked, without changing anything.
- `dnf needs-restarting -r` (RHEL-like) or `ls /var/run/reboot-required` (Debian, Ubuntu): a reboot is due after the daily security updates.
- `sudo academy-maintenance list`: the maintenance backups on this server.
- **The fleet export** is the console's side of a managed operation by a service provider; it is not needed to run an installation yourself (not described here).

If something looks wrong: [Troubleshooting](troubleshooting.md).
