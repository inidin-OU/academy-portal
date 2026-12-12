# Plan the servers

What to decide and prepare before the first installer runs: the machines and their sizes, the DNS names, the ports, the outgoing connections, the private addresses and the data disk. The examples use the base name `academy.example.com` and private addresses from `192.0.2.0/24`; put in your own.

## The machines

| Machine | Carries | Installed with |
|---|---|---|
| **web** | the admin console, the portal with its services, the website (optional), LiveKit and the relay node | the console's `install.sh`, then the portal's, then the website's |
| **db** | PostgreSQL 18 with pgvector, Redis (or Valkey) with TLS | yours: no installer of ours runs there |
| **lab** (one or more) | a lab node each | the lab node repository's `install.sh` |
| **rtc** (optional) | a LiveKit media server of its own, or one of a cluster | the portal's `install.sh --roles rtc` |
| **turn** (optional) | a TURN server of its own (coturn) | the portal's `install.sh --roles turn` |

Several portal servers can share one database: each runs the portal's installer and update; the API instances coordinate through Redis.

## Sizes

The installers check memory and disk and stop below these minimums:

| Machine | Memory | Free disk |
|---|---|---|
| Portal server | 4 GB at least; the installer warns below 8 GB with the module `lab` or `docling` | 20 GB, or 10 GB beside a data folder with 20 GB |
| Console | 2 GB (for its build) | 3 GB |
| Lab node | 2 GB | 20 GB in `/var/lib`, or 10 GB beside a data folder with 20 GB; it warns below 100 GB without a data folder, since the lab images fill the disk |
| Media or TURN server | 2 GB | 20 GB |

What the portal's services need on top:

- **The malware scanner (ClamAV)** is installed only on a server with about 6 GB of memory or more. In production the API refuses every upload while no scanner is set (`scanner_missing`). So plan **8 GB for a portal server** that takes uploads, or point `CLAMD_SOCKET` at a clamd on another host.
- **The document reader (Docling)** needs about 4 GB of memory and 6 GB of disk; on a smaller server it is skipped.
- The console and the website on the same machine get their share too: the installer plans the limits for the portal, the console and the website together.

Nothing has a fixed size. `deploy/sizing.sh` reads the machine and writes the limits of every service to `/etc/academy/sizing.env` on every run; `deploy/provision.sh` puts them on the units. To see what another machine would get, run it in the portal's checkout:

```bash
deploy/sizing.sh --roles portal,admin,web --modules "live relay content docling" --mem-mb 8000 --cpus 4
```

If the floors alone need more than the machine has, it says `TOO_SMALL`.

**The database server** must be provisioned before the native installers run, even on a single machine. Follow [Prepare PostgreSQL and Redis](database.md), then verify the connections from the console and portal hosts. It needs:

- PostgreSQL 18 with the extensions `vector` (pgvector) and `btree_gist` available, reachable over TLS;
  on RHEL-like systems with PGDG, install `postgresql18-server`, `postgresql18-contrib` and `pgvector_18`
  on the database server before running the console installer;
- `max_locks_per_transaction = 1024` (the setup warns when it is lower; moving data with `academy-move` needs it);
- an admin user (by default `postgres`) that may create databases, roles and extensions;
- Redis or Valkey with a password, by default with TLS on port 6380;
- optionally its CA certificate, copied to the other servers, for `verify-full`.

## DNS names

Point these names at the **web** server's public address (A, and AAAA where it has IPv6). The installers check the ones they need; the portal's update sets up a site only once its name has a DNS entry.

| Name | What | Needed for |
|---|---|---|
| `admin.academy.example.com` | the admin console | always; the console's installer checks it |
| `portal.academy.example.com` | the portal's web app | always; checked |
| `api.academy.example.com` | the portal's API | always; checked |
| `docs.academy.example.com` | the docs site | the portal's help links it once it answers |
| `content.academy.example.com` | SCORM, cmi5, xAPI and H5P packages | the module `content`; checked |
| `rtc.academy.example.com` | LiveKit beside the portal | the module `live`; checked |
| `relay.academy.example.com` | the relay node | the module `relay` |
| `git.academy.example.com` | the Git area | the module `git`; checked |
| `*.preview.academy.example.com` | previews of lab sessions (a wildcard) | the module `preview` |
| `academy.example.com`, `www.academy.example.com` | the website | only with the website |

The base (`academy.example.com`) is the installer's `BASE_DOMAIN`, by default the portal's name without `portal.`. The update writes it as `ACADEMY_DOMAIN` into `/etc/academy-portal-deploy.env`, and every other host is named from it.

On machines of their own:

- a media server: its own name, e.g. `rtc-par-1.academy.example.com`, pointing at it;
- a TURN server: e.g. `turn.academy.example.com`, pointing at it.

The database server and the lab nodes need no public names. Behind NAT, give the public address as `PUBLIC_IP` in the answers, or the DNS check fails.

## Ports

**Open to everyone:**

| Machine | Ports |
|---|---|
| web | TCP 80 and 443 (certbot needs 80) |
| web with LiveKit, or a media server | TCP 7881; UDP 3478, 50000–60000 and 30000–40000 |
| TURN server | TCP 80, 3478 and 5349; UDP 3478 and 49152–65535 |
| web, only with lab nodes over the internet | UDP 51820 (the tunnel's hub) |

**Between the machines, on private addresses only:**

| From | To | Port | What |
|---|---|---|---|
| web (portal, console, website) | db | TCP 5432 and 6380 | PostgreSQL, Redis with TLS. Redis's plain port 6379 is never open from outside. A lab node never reaches the database. |
| lab | web | TCP 4443 | the lab door (TLS) |
| web (portal, console) | lab | TCP 7071 | the node's dispatch server (TLS); the console pairs a new node there |
| console | every server | TCP 9100 | the host probe |
| media servers | db | `RTC_REDIS_PORT` | a media cluster's own Redis, if any |
| your admin network | every server | SSH (`SSH_PORT`) | from `ADMIN_SSH_FROM` only |

**On the machine only (127.0.0.1)**, behind nginx: the API 4000, the web app 3001, the console 3002 and 4100 (the first free ports from there), the relay node 4180, LiveKit's API 7880, the lab previews 4010, Docling 5001 (5003 for large files), the name finder 5002.

## Outgoing connections

The installers check some of these; the rest is what the scripts download. Let them through any firewall in front of the servers:

- `registry.npmjs.org` (the packages of the build) and `nodejs.org` (Node.js): every server that builds (web, lab);
- `acme-v02.api.letsencrypt.org`: every server with a certificate;
- the distribution's mirrors (and EPEL on RHEL-like systems), and PostgreSQL's own repositories where the distribution has no client 17;
- `download.docker.com`: lab nodes, and the web server with the module `git` or `lab`;
- `storage.googleapis.com` (gVisor), `github.com` (LiveKit, the Content Credentials library), `pypi.org`, `download.pytorch.org` and Hugging Face (the document reader and its models), Docker Hub (the containers' base images), ClamAV's signature mirrors;
- your mail server or Microsoft Graph, and the AI, payment and other providers you set in the console.

The list of downloads comes from the scripts' addresses; a proxy that allows only the checked hosts will break the rest.

## The private addresses: `/etc/academy/roles.env`

Each installer asks for the private addresses and writes them, root only, to `/etc/academy/roles.env`. The console writes it first; the portal's installer adds its role and keeps the rest; a lab node, a media and a TURN server write their own.

| Variable | What |
|---|---|
| `ACADEMY_ROLES` | this machine's roles: `admin`, `portal`, `web`, `db`, `lab`, `rtc`, `turn` |
| `THIS_ADDR` | this machine's private address |
| `PORTAL_ADDRS`, `ADMIN_ADDRS`, `WEB_ADDRS`, `DB_ADDRS`, `LAB_ADDRS` | the private addresses of each role, spaces between them |
| `LIVE_ADDRS`, `MONITOR_SERVERS` | only for the server status: media and TURN servers, and any other server as `role[,role]@address` |
| `RTC_ADDRS`, `RTC_TCP_PORTS`, `RTC_UDP_PORTS`, `RTC_REDIS_PORT` | media servers' ports, if not LiveKit's defaults, and a media cluster's Redis |
| `ADMIN_SSH_FROM`, `SSH_PORT` | where SSH may come from (empty: anywhere) and its port |
| `LAB_NODES` | how lab nodes reach the portal: `internal` (the private network, the default) or `wireguard` (a tunnel over the internet) |

When you add a server later, add its address to the right variable on the servers that must let it in (for a lab node: `LAB_ADDRS` on the portal's server), then load the firewall again there.

## The firewall: `academy-network`

`academy-network` makes an nftables firewall from `roles.env`: everything coming in is dropped except what the table above allows for this machine's roles. On one machine with every role it does nothing, since the services listen on 127.0.0.1.

```bash
sudo academy-network check     # the rules, checked by nft; nothing changes
sudo academy-network apply     # loaded; they go away again by themselves after 3 minutes …
sudo academy-network confirm   # … unless you confirm from a new SSH session: then they stay
sudo academy-network off       # takes the rules away
```

Always confirm from a **new** SSH session: if it can't connect, wait three minutes and the old state comes back.

The tool is the console's: its installer and update put it in `/usr/local/sbin`. Lab nodes, media and TURN servers have no console; their installers bring a copy. The portal needs version 3 or newer and says so when it is older.

**The database server's firewall is yours.** Open 5432 and 6380 there to the portal, console and website servers only, and 9100 to the console if you set up the host probe there.

## The data folder: `DATA_DIR`

A server with a small system disk and a disk of its own for data answers `DATA_DIR=/data` (the disk mounted there first). Everything the installation keeps then goes there, each folder at its usual path through a bind mount in `/etc/fstab`: uploads and videos, the erasure log, the dumps before migrations, Docker's data, the document reader's models, ClamAV's signatures, a lab node's images and sessions. The list is `deploy/data-dirs.list`.

- The installers suggest `/data` when a disk is mounted there, else a bigger disk than the system's; `none` keeps everything on the system disk.
- The choice is kept in `/etc/academy/data-dir.env`; the console's, the portal's and the website's installers on the same machine all use it.
- `sudo academy-data-dir status` shows each folder, where it is, its size, and the free space.
- An installation without a data folder moves once: `sudo deploy/data-dir.sh move /data`, then `sudo academy-data-dir confirm` when everything runs ([Move an installation](moving.md#onto-a-data-disk)).
- Your backup must include the data folder: to a backup tool the bind mounts are other file systems.

## The answers

Every installer asks its questions through the same script, `deploy/answers.sh`. What it was told is kept in `/etc/academy/answers.env` (root only; addresses, hosts, the database server, `CERT_EMAIL`, `AUTO_UPDATES`, `DATA_DIR`, the platform's time zone `PLATFORM_TIME_ZONE`; never a password, key or token) and is the default of the next installer on this machine. For an unattended run, copy the repository's `install.env.example`, fill it in and pass it with `--answers`. Passwords are never answers: the database admin's password is asked for hidden, or read from a root-only file named in `DB_ADMIN_PASSWORD_FILE`.

## The database server

The database server is yours: no installer of ours runs there (ADR 0444). Its traffic is protected against recording for a later quantum computer only when it has these settings (ADR 0615). Set them yourself; the portal's CI tests a server set up this way.

- [ ] PostgreSQL 18 from the PostgreSQL project's repository (PGDG), with pgvector for 18 (`postgresql-18-pgvector`).
- [ ] OpenSSL 3.5 or newer on the server (Debian 13 has it): only then does PostgreSQL know `X25519MLKEM768`.
- [ ] In `postgresql.conf` (or a file in `conf.d/`):
  - `ssl = on`, with a certificate that names the address the others use (an IP SAN for an IP address);
  - `ssl_min_protocol_version = 'TLSv1.3'`;
  - `ssl_groups = 'X25519MLKEM768'` (the post-quantum hybrid, and nothing else);
  - `password_encryption = scram-sha-256`.
- [ ] In `pg_hba.conf`, for every address outside the server itself: `hostssl … scram-sha-256` lines only. No `host` line (it lets a connection in without TLS), no `md5`, no `trust`.
- [ ] Every role's password stored as SCRAM: set it again after changing `password_encryption`, if it was md5 before.
- [ ] After the upgrade from 17 with `pg_upgrade`: `ALTER EXTENSION vector UPDATE;` in each database, `ANALYZE` (vacuumdb --all --analyze-in-stages), and, if the cluster uses ICU or the builtin collation provider, `REINDEX` the full-text indexes (PostgreSQL 18's release notes).
- [ ] Redis (or Valkey) over TLS only (`port 0`, `tls-port`), with a password; the portal reaches it with `rediss://`.
- [ ] On every machine that runs an update (portal, console, website): psql and pg_dump of PostgreSQL 18 (`postgresql-client-18`, or `postgresql18` on EL): an older pg_dump can't back up the database before a migration.
- [ ] In each app's settings, a database on another machine with `?sslmode=verify-full` and the server's CA (`DATABASE_SSL_CA_FILE`). The portal's update sets `verify-full` itself where the CA is already named; any other setting stops the update with its reason.

A check from any machine with OpenSSL 3.5: `openssl s_client -starttls postgres -connect <db>:5432 -tls1_3 -groups X25519MLKEM768 -CAfile <its CA>` shows `Negotiated TLS1.3 group: X25519MLKEM768`, and the same with `-groups X25519` gets no connection.

## Before you start

- [ ] The machines, with their private network.
- [ ] The database server, with PostgreSQL 18, pgvector, Redis with TLS and an admin user, set up as [above](#the-database-server).
- [ ] The DNS names above, pointing at the right machines.
- [ ] A data disk mounted at `/data`, if you want one.
- [ ] A mail server or Microsoft 365, for sign-in links (set later in the console).
- [ ] An email address for Let's Encrypt's expiry notices.

Then install the [admin console](https://github.com/inidin-OU/academy-admin/blob/main/docs/install.md) and the [portal](../install.md).
