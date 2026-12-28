# The host probe

Every server of the installation shows in the admin console's server status as its own entry. The console reads each server's host probe every five minutes with its own client certificate (ADR 0001 here; the portal's ADR 0446 and 0449). The portal reads no probe and shows no server status.

## What runs on a server

- **node_exporter 1.13.0**, the upstream release, set up by `deploy/host-probe/install.sh` (ADR 0034; the portal's ADR 0625):
  - The script downloads the release archive and checks it against the SHA-256 pinned in the script before it uses
    anything of it. The binary lies in `/usr/local/lib/academy-host-probe/node_exporter`. It is built with Go 1.27,
    the first Go that can show an ML-DSA certificate.
  - It runs as the unit `prometheus-node-exporter.service` (the old name of Debian's package) as the user
    `prometheus`. Where Debian's package was installed, the script removes it.
  - It listens on the server's private address, port 9100 (on one machine for everything: 127.0.0.1).
  - TLS 1.3 only.
  - The post-quantum key exchange X25519MLKEM768 (ADR 0030). The console asks for it alone and refuses a probe
    without it. Go puts X25519MLKEM768 first when the web config names no curves, so the probe's `web.yml` names
    none on purpose (its `curve_preferences` would replace Go's list).
  - It answers only the console's probe client certificate.
- **A timer, `academy-host-probe-facts`**: it writes the commit of every `/opt/academy/<repo>/current`, nothing else.
- **A timer and a path unit, `academy-host-probe-packages`** (ADR 0027): once an hour, and soon after dpkg changed anything, it writes the installed Debian source packages with their versions, the updates apt offers (package, source package, version now and offered, origin, security or not), whether a restart is due, and the versions of docker, containerd and gVisor (`runsc`) where they are. It runs as the probe's user without network in a read-only system: `apt-get -s` only simulates, without a lock and without writing apt's cache. The lists are as fresh as the system's daily `apt update` left them.

The probe sends nothing by itself and takes no commands. Nothing of it changes the server.

The probe reads:
- load, CPU, memory and uptime;
- every disk mount (not tmpfs, not containers');
- the state of these units: ours (`academy-*`, `Academy*`), `postgresql@*`, `redis-server`, `nginx`, `livekit`, `coturn`, `docker`, `containerd`, `clamav-daemon`, `ssh` and the probe itself;
- every `*.prom` file in `/var/lib/prometheus/node-exporter`, among them the data folders of `deploy/data-dir.sh` (`academy_data_dir_size_bytes`, `academy_data_dir_free_bytes`, `academy_data_folder_bytes`, `academy_data_folder_on_data_dir`).

## Setting it up

The script is the console's (`deploy/host-probe/install.sh`; it moved here from the portal with the console installed first, the portal's ADR 0449). The console's `install.sh` sets the probe up on its own machine after the first update; on every other server it is the same script.

1. **The console's client certificate:** the console's `deploy/update.sh` makes it in `/etc/academy/admin/host-probe/client.crt`. It holds nothing secret.
2. **On each server**, with that certificate and this script copied there:

   ```bash
   sudo bash install.sh --client-cert client.crt --listen <this server's private address>
   ```

   - Where `/etc/academy/roles.env` exists, `--listen` defaults to its `THIS_ADDR`.
   - A copy with the certificate in its `CLIENT_CERT_B64=""` line needs no `--client-cert`.
   - **Lab nodes** have only the lab node's checkout ([`academy-lab-node`](https://github.com/inidin-OU/academy-lab-node)), **media and TURN servers** only the portal's. Both keep a byte-for-byte copy of this script. Their installers (the lab node's `install.sh`, the portal's `install.sh --roles rtc|turn`) run it when they get `HOST_PROBE_CLIENT_CERT=<the copied client.crt>` (the portal's ADR 0484 and 0497).
3. **Port 9100, for the console's servers only:**
   - `academy-network` does it on the servers it manages: `ADMIN_ADDRS`, or `PORTAL_ADDRS` while the console shares the portal's machine.
   - On the database server, add `ip saddr <the console's address> tcp dport 9100 accept` to `/etc/nftables.conf`.

**Which servers the console reads:** the console's update writes `HOST_PROBES` from `roles.env`. The variables there and the roles they give:

| Variable | Role |
|---|---|
| `PORTAL_ADDRS` | portal |
| `ADMIN_ADDRS` | admin |
| `WEB_ADDRS` | web |
| `DB_ADDRS` | db |
| `LAB_ADDRS` | lab |
| `LIVE_ADDRS` | live (media servers and TURN servers of their own; LiveKit, the relay and coturn running show it too) |
| `MONITOR_SERVERS` (`role[,role]@address`) | any other server |

Lab nodes show by their address in `lab_nodes`.

A server added later: its address into `LIVE_ADDRS` (or the variable of its role) in the console's `/etc/academy/roles.env`, then `sudo deploy/update.sh` in the console's checkout writes `HOST_PROBES` anew.

## The logs' retention

Beside the probe lies `log-retention.sh` too (the portal's ADR 0666; the console's update runs the same file, ADR 0007). The probe's `install.sh` runs it when it finds it in the same folder, after the update helper: copy it with the others. It keeps the server's journal 30 days (`/etc/systemd/journald.conf.d/academy-retention.conf`), sets nginx's logrotate file to daily with 30 kept where nginx runs, and rotates the update helper's log. Running it again changes nothing.

- On the database server, which has no update of ours, this is where it is set. A probe installed before that left it out: run `sudo bash log-retention.sh` there once.
- `ACADEMY_LOG_DAYS=14` sets other days, `ACADEMY_LOG_RETENTION=no` leaves the journal and nginx's logs to you: in the environment (`sudo ACADEMY_LOG_RETENTION=no bash install.sh …`) or in a deploy settings file of ours on that machine.

## Updates sent from the console

Beside the probe lies `host-update.sh` (ADR 0029). The probe's `install.sh` installs it when it finds it in the same folder: copy both, and `client.crt`, to a server that has no checkout.

- Every minute the helper asks the console for an order. It uses the console's private address from `roles.env` (`ADMIN_ADDRS`, else `PORTAL_ADDRS`) or `HOST_UPDATE_CONSOLE=<address>`, and port 9101.
  - It shows the probe's own certificate.
  - It trusts only the console's probe certificate.
- It runs only what a person sent in the console, and checks every order itself:
  - exact versions of packages already installed, never down, nothing removed;
  - services the probe watches;
  - a restart of the server.
- Its log is `/var/log/academy-host-update.log`, rotated daily, 30 kept, compressed (`/etc/logrotate.d/academy-host-update`, written by `log-retention.sh`, below).
- **The console's side:** its update writes `HOST_UPDATE_LISTEN` (`THIS_ADDR:9101`). `academy-network` (version 7) opens that port on the console's machine to the other servers in `roles.env`. Where the console's machine has another firewall, open 9101 there to every server's address.
- Only Debian. Elsewhere the helper doesn't install, and that server's updates stay by hand.

## The log shipper

Beside the probe lies `log-ship.sh` (the portal's ADR 0670, ADR 0052 here). The probe's `install.sh` installs it after
the update helper, whose settings it uses: copy it with the others. The console's, the portal's and the website's
updates and the lab node's installer renew it where the probe and the helper are.

- Every 20 seconds (`academy-log-ship.timer`, as the probe's user with the groups `systemd-journal` and `adm`) it reads
  what the journal got since its last cursor and what nginx, PostgreSQL and Redis wrote to their own files
  (`/var/log/nginx/*error*.log`, `/var/log/postgresql/postgresql-*.log`, `/var/log/redis/redis-server*.log`).
- It keeps the warnings and errors of the units the probe watches, systemd's lines about them, and the kernel's
  out-of-memory kills and errors; redacts them on the server (secrets, query strings, email addresses, content fields);
  and sends them to the console below, at most 400 lines at once. Info lines stay on the server (30 days).
- While the console can't be reached it waits longer each time, up to 10 minutes. It keeps at most 20 000 lines or
  8 MiB waiting, then drops the oldest and counts them. The server's card shows when it last delivered, what it
  dropped and what waits; 15 minutes without a delivery while the probe answers open a ticket.
- Its state is in `/var/lib/academy-log-ship` (the journal's cursor, the files' offsets, the queue). To look at it:
  `systemctl status academy-log-ship.timer academy-log-ship.service`, `journalctl -u academy-log-ship --since -1h`.
- **A probe installed before the log shipper existed** has neither the shipper nor the helper's order `logs`: run its `install.sh`
  again there with `host-update.sh` and `log-ship.sh` beside it (the database, media and TURN servers in any case;
  the others get the shipper with their next update, the helper's new order only this way).

## Log lines fetched on demand

"Fetch log" on a server's card and "Fetch this request's lines from every server" on an error's or a request's page
(administrators, ADR 0052) send the update helper an order `logs`: a time window, the services (or all of ours) or a
request's id. The helper runs `log-ship lines` as root: the journal's lines of the window, every level, redacted, the
newest that fit in 45 KB. It sends the answer back right after it ran the order; the order itself waits for the
helper's next minute. The console keeps the lines a day.

## Errors sent to the console

The same port takes a server's warnings and errors for Logs → Errors and events (ADR 0049; the shipper above sends
them, ADR 0052):

- `POST /host-update/events`, with the probe's pinned certificate like every request on this port. The body is lines of
  JSON (NDJSON), at most 500 lines and 256 KiB, each a line of the common log format (the portal's ADR 0667):
  `level` (`warn`, `error`, `fatal` or 40/50/60; lower is skipped), `msg`, and as far as known `time`, `component`,
  `code`, `stack`, `requestId`, `job` (`{kind, id}`) and `tenant` (an organisation's id). A line without `component`
  counts as `unknown`.
- The server is named as the console knows it at that address (its packages' report), never as a line says.
- The answer is `200` with `kinds <n> kept <n> skipped <n>`, or `413` when the shipment is too large.
- The shipper's counts come in the headers `x-academy-dropped` (lines dropped since it was installed) and
  `x-academy-queued` (lines waiting); an empty body is its sign of life.
- The portal's and the console's API report their own errors directly. A shipper reading their journals sends their
  warnings and fatal lines but skips their `error` lines, so nothing counts twice.

## Its certificate

- The probe makes its own self-signed certificate for a year (ADR 0031) and renews it by itself. A new probe's key
  is ML-DSA-65 (ADR 0034), written in the seed-only form, the only one Go reads. An older probe with an EC key moves
  to ML-DSA-65 by the announced next key below: `probe-cert.sh` beside `install.sh` (copy it too) installs the timers `academy-host-probe-cert` (daily) and `academy-host-probe-cert-pull` (hourly).
- The console pins its **key** at first contact. A renewal keeps the key 60 days before the end, so the pin holds. A new key (another key type, `HOST_PROBE_KEY_ALG`) is announced to the console through the update helper first and used only after that.
- The probe takes an ML-DSA key only while its node_exporter is a build with Go 1.27 or later
  (`/usr/local/lib/academy-host-probe/node_exporter --version` shows the Go version).
- **The console's probe client certificate stays EC P-256** (ADR 0034). node_exporter checks it, and Go 1.27 leaves
  ML-DSA out of the algorithms it accepts for certificates, so OpenSSL would not send an ML-DSA client certificate.
  `PROBE_CLIENT_KEY_ALG=ml-dsa-65` is refused until node_exporter is built with a Go that lists it.
- The helper also fetches the console's probe certificates (the current one and, 90 days before its end, the next one). The probe takes them only when all are client CAs and one has a key it trusts already.
- The probe writes its certificates' ends (and the lab's, on a lab host) into its facts; the console's server card lists them and opens a ticket with fewer than 14 days left. A server whose helper missed the console's next certificate is named there.
- After a server was set up again, its probe has a new key, and the console shows "another certificate". **Accept the new certificate** there removes the pin.

## Not Debian

Install node_exporter 1.x yourself with:
- the arguments of `args()` in `deploy/host-probe/install.sh`;
- the `web.yml` of `web_yml()`;
- the facts script;
- the package facts script (`packages_script()`), which needs `dpkg-query` and `apt-get`.

A server set up before ADR 0027 gets the package facts when `install.sh` runs there again; the server page says which servers write none yet.

## Removing it

```bash
sudo bash install.sh --remove
```

This removes the package, the settings, the timers, the update helper and the log shipper.
