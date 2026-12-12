# Install the portal

The portal is the learning platform with its API (ADR 0261). `./install.sh` sets it up on a server from this checkout, either **natively** (systemd, nginx with certbot, Node 26, the database on a server of its own) or with **Docker Compose** (everything on one machine, its own database included). The admin console and the website come from their own repositories, each with its own `install.sh`; the admin console is installed first, the portal on top (ADR 0449). Decision records: ADR 0444 (this installation), ADR 0263 (the database role).

**Before you start:** [plan the servers](operate/planning.md) (sizes, DNS names, ports, private addresses), and install the admin console ([its install guide](https://github.com/inidin-OU/academy-admin/blob/main/docs/install.md), in its repository [academy-admin](https://github.com/inidin-OU/academy-admin)). Without the console's keys in `/etc/academy/keys/` and its schema `platform` in the database, this installer stops.

**Docker uploads:** the supplied Compose stack has no ClamAV service. In production, uploads return `503 scanner_missing` until you provide a reachable clamd service and set `CLAMD_SOCKET` in `deploy/docker/api.env` (for example `tcp://clamav:3310` on a private container network). Recreate the API container after changing its environment. Keep the scanner private; do not turn off production upload checks.

The same `install.sh` also sets up a media server (`--roles rtc`) or a TURN server (`--roles turn`) on a machine of its own: [Media, TURN and relay servers](operate/media-servers.md). Lab nodes install from their own repository: [Add a lab node](operate/lab-nodes.md).

## What you need first

- **A server for the portal.**
  - Native: AlmaLinux, Rocky or RHEL 9 or 10, Debian 12 or 13, or Ubuntu 24.04. Media and TURN servers (`--roles rtc|turn`): Debian 13 only.
  - Recommended: **OpenSSL 3.5 or newer** (`openssl version`). Only with it can nginx use the post-quantum key exchange X25519MLKEM768 and the lab CA ML-DSA-65 keys. Debian 13 has it; Debian 12 and Ubuntu 24.04 have 3.0; on AlmaLinux, Rocky or RHEL it depends on the point release. An older system works too: TLS 1.3 with the classic key exchange X25519, a P-256 lab CA, and a warning on every run. Traffic recorded there today could be opened later with a quantum computer. Once the system has OpenSSL 3.5, the next update switches by itself. AlmaLinux, Rocky and RHEL 9 allow the key exchange, but their default crypto policy refuses ML-DSA certificates: the lab CA stays P-256 there until `update-crypto-policies --set DEFAULT:PQ`.
  - Docker: any Linux with Docker and the compose plugin, from Docker's own repository ([docs.docker.com/engine/install](https://docs.docker.com/engine/install/): `docker-ce` and `docker-compose-plugin`); a distribution's older docker.io lacks fixes.
  - At least 4 GB of memory (8 GB with the code lab or the document reader) and 20 GB free disk, more for videos. Plan 8 GB for a server that takes uploads: the malware scanner is installed only from about 6 GB, and without it the API refuses uploads. The build runs on this server, in the checkout; what runs is only the built runtime in `APP_DIR`.
  - Ports 80 and 443 free. An nginx that is already running is fine; the sites are added to it.
- **Node.js.** Tested with Node 26.14.0 (the version in `versions.json`). On a server without Node 26, `install.sh` installs exactly that version once, from nodejs.org, checked against the SHA-256 pinned in `deploy/node-release.env`. After that Node is yours to keep up to date (the distribution's package or nodejs.org); `deploy/update.sh` deploys code and never changes Node (ADR 0565).
- **A database server (native only), as a provision.** Nothing of the portal's is installed there. It needs:
  - PostgreSQL 18 with the extension pgvector available, reachable from the portal server over TLS with its certificate checked (`sslmode=verify-full`, with the server's CA; ADR 0615);
  - `max_locks_per_transaction = 1024` (a restore of a whole schema in one transaction needs it; `deploy/db/setup.sh` warns when it is lower);
  - an admin user (by default `postgres`) that may create databases, roles and extensions. Its password is used only for the setup. It is asked for hidden and kept nowhere;
  - Redis (or Valkey), by default over TLS on port 6380, with a password;
  - optionally, the CA certificate of both, as files on the portal server (`DB_CA_FILE`, `REDIS_CA_FILE`) for `verify-full`.
- **DNS names** pointing at the portal server:
  - the portal, e.g. `portal.academy.example.com`;
  - the API, by default `api.<base>`, e.g. `api.academy.example.com`;
  - per module: `rtc.<base>` (live), `relay.<base>` (relay), `content.<base>` (SCORM), `docs.<base>` (the handbooks, static; the deploy copies the build to /var/www/academy-docs), `git.<base>` (Git area), `*.preview.<base>` (lab previews; certificates as `PREVIEW_CERTIFICATES` says: a wildcard by hand or through a certbot DNS plugin, or one per project over HTTP-01, see [the preview](deploy.md#code-labs-container-sandbox)).
  - The installer checks the portal, the API, and `rtc.`, `content.` and `git.` for the modules chosen. The others are set up by an update once their name has a DNS entry. The full list: [Plan the servers](operate/planning.md#dns-names).
- **A mail server to send through** (one SMTP server or Microsoft 365), set in the admin console under Mail (its ADR 0002); the portal reads it from there and sends itself. Sign-in links and invitations go by mail.
- **Optional, set up after the installation:**
  - a Stripe account, for payments;
  - AI provider keys (OpenAI, Anthropic, Mistral, …), for the AI features;
  - a DeepL key, for translations;
  - OAuth apps for signing in with Google, Microsoft or GitHub, each with the redirect address `https://<API host>/v1/auth/oauth/<google|microsoft|github>/callback`, entered in the admin console (Settings → Sign-up and sign-in → Sign-in apps);
  - your own LiveKit, if you don't want the built-in one;
  - your legal texts in [Termly](https://termly.io). The portal ships no texts of its own: imprint, privacy policy, terms of use and cookies are yours. The withdrawal information can also be your own text in the admin console, from the portal's template (German, English or Estonian).

## The installation

1. Clone the repository onto the portal server. The installation and every update run from this checkout:

   ```bash
   sudo dnf install -y git        # AlmaLinux, Rocky, RHEL; on Debian and Ubuntu: sudo apt-get install -y git
   sudo git clone https://github.com/inidin-OU/academy-portal.git /srv/Academy-portal
   cd /srv/Academy-portal
   ```

2. Check the server: `sudo ./install.sh --check` (with `--answers <file>` to check those answers). It checks:
   - the system, memory and disk;
   - ports 80 and 443;
   - that every DNS name points at an address of this server (`PUBLIC_IP` when the server is behind NAT);
   - that PostgreSQL and Redis on the database server answer;
   - outgoing connections to the npm registry and Let's Encrypt. The mail server is the admin console's setting and isn't checked here.

3. Install:
   - interactively: `sudo ./install.sh`, which asks each question, the admin password hidden;
   - unattended: copy `install.env.example`, fill it in, and run `sudo ./install.sh --answers install.env`. Every answer is explained there. The admin password is never an answer (`DB_ADMIN_PASSWORD` is refused): name a root-only file with it in the environment, `sudo DB_ADMIN_PASSWORD_FILE=/root/db-admin ./install.sh --answers install.env`, and delete the file afterwards.

The native installation goes in this order:

1. **System packages** from the distribution: nginx, certbot and ffmpeg. For the database server only its clients: psql and pg_dump of PostgreSQL 18 (`postgresql-client-18`, from the PostgreSQL project's repository where the distribution has an older one: an older pg_dump can't dump an 18 server) and `redis-tools`. Node comes from nodejs.org, exactly the tested version with the SHA-256 pinned in `deploy/node-release.env`, unless the system already has 26 or newer (ADR 0565); the build uses the checkout's pnpm through corepack (ADR 0441). On RHEL, SELinux lets nginx reach the local services, and firewalld opens HTTP and HTTPS. With the modules `lab` or `git`, Docker comes too, from Docker's own repository on every system; the first deploy adds gVisor to it.
2. **Secrets**: `JWT_SECRET`, `KMS_MASTER_KEY` and `IDENTITY_PEPPER`, made by the installer. The keys it shares with the admin console are the console's: `CONSOLE_KMS_KEY` (ADR 0442) and `MAIL_SETTINGS_KEY` (ADR 0455), one root-only file each in `/etc/academy/keys/` (`console-kms-key.env`, `mail-settings-key.env`; ADR 0481). The installer never makes them and writes no copy into the portal's settings; it stops without them: install or update the admin console first, or, on a server without it, copy `/etc/academy/keys/` from the console's server, root only.
3. **The database part** (`deploy/db/setup.sh`, also on its own: `sudo ./install.sh --db-setup`). Over the network, with the admin user:
   - the database `DB_NAME` (by default `academy`), with the admin console's schema `platform` and its roles `academy_platform_reader` and `academy_platform_writer`: the console made them, and without them the setup stops ("install the admin console first"); the extensions `btree_gist` and `vector` where missing;
   - the role `academy_portal` (`deploy/db/database-role.sql`): it owns the core schema `public` and bypasses row-level security, but is no superuser and doesn't own the database; tenant requests run as `academy_app`. Both get `academy_platform_reader` and `academy_platform_writer`, and the search path `public, platform`: the operator's tables are the console's, which the portal reads and writes back to only where the writer role lets it (ADR 0449);
   - the relay's role `academy_relay`, without rights on tables yet.

   The roles' passwords are made once and kept in `CONFIG_DIR/db-roles.env` (root only, by default `/etc/academy/portal`); a second run keeps them. The addresses the services use go to `CONFIG_DIR/database.env` (`DATABASE_URL`, `RELAY_DATABASE_URL`). The admin password reaches psql only in its environment (`PGPASSWORD`): never as an argument, in a file or in the log. The grants on tables come later from the portal's own role (`deploy/db/grants.sql`, on every update), so no update needs the admin access.
4. **Settings** in `/etc/Academy-api.env`, readable by root and the API's user only (`root:academy-api 0640`), with the database's address from the setup, Redis's, and the CAs (`DATABASE_SSL_CA_FILE`, `REDIS_TLS_CA_FILE`: only the API's PostgreSQL and Redis clients trust them). Modules you didn't choose are switched off there with `#<setting>=`. No shared key is in it: the API's unit reads the key files after it (`EnvironmentFile=`).
5. **Services:**
   - `Academy-api.service` (port 4000) runs as the user `academy-api`, without sudo or capabilities (ADR 0265). Learners' code runs on the lab agent, git through the Git gate.
   - `academy-portal.service` (port 3001) runs as the user `academy-portal`.
   - Both listen on 127.0.0.1 and start from `APP_DIR/current` (by default `/opt/academy/portal/current`), the release in use. `/etc/academy-portal-deploy.env` holds what `deploy/update.sh` needs: the services, their health addresses, `APP_DIR`, `CONFIG_DIR` and `BACKUP_DIR`.
   - **The admin console on another server.** Before its migrations an update dumps every schema of the database, the console's `platform` and `admin` as the console's role, with the console's settings (`/etc/academy/admin/admin.env`). Where they aren't on the portal's server, the installer asks (`BACKUP_CONSOLE`): `elsewhere`, the default, writes `BACKUP_SKIP_SCHEMAS="platform admin"` into `/etc/academy-portal-deploy.env` (the console backs its schemas up on its own server, and the portal's updates go on without them); the path of a root-only copy of the console's `admin.env` on this server writes `BACKUP_ADMIN_ENV=<path>` instead, and the updates dump them too. Without either, the first update would stop before migrating ([Backups and restore](backups.md)). A console installed on the portal's server later is backed up again by itself: a skipped schema whose owner's settings are on the server is dumped like the others.
   - `deploy/provision.sh` puts every unit into `academy.slice` and gives it the limits from `/etc/academy/sizing.env` (below).
6. **The network's settings**: `/etc/academy/roles.env` with the private addresses, and `academy-network`, which makes the firewall from it ([deploy](deploy.md#the-firewall)).
7. **The first update** from this checkout, `deploy/update.sh` ([deploy](deploy.md#updating)): it builds, delivers the runtime to `APP_DIR/releases/<commit>`, migrates the new database, switches `current`, starts the services and sets up those beside them (nginx with a Let's Encrypt certificate for the portal and the API, the modules chosen). With the module `relay` the relay gets its address from the setup and starts too.
8. **Summary**: addresses, services, where the settings are, and what is left to do by hand.

**Reading the output** (ADR 0626). On a terminal every step starts with a blue `== heading`; green `OK` lines are done, yellow `!!` lines are warnings (the run goes on), red `!!` lines are errors. At the end the installer, every update and every script they run print one verdict:

- **ALL OK**: finished, no warning, no error.
- **PARTLY OK**: finished, but with warnings or errors; each is listed under the step it came from. Read them: the steps without a mark are done.
- **FAILED**: stopped. The verdict names the step, the reason (or the command that failed and where), and that the steps after it were not done. Fix it and run the same command again.

A run without a terminal (a pipe, a log file) prints the plain lines of before and no verdict; `UI_SUMMARY=1` asks for the verdict there too, `UI_COLOR=always` for the colours, `NO_COLOR=1` switches them off.

The Docker installation builds the images (`deploy/docker/Dockerfile`), starts PostgreSQL and Redis, sets up the role `academy_portal`, migrates, and starts the API, the web app and Caddy, which gets the certificates (`deploy/docker/compose.yml`). The settings are in `deploy/docker/.env` and `deploy/docker/api.env`, both readable by root only. The modules need the host (systemd, gVisor), so they stay off with Docker for now. Code exercises run on lab nodes there. Closed beta is off by default (`BETA_MODE=no`). If you explicitly choose `BETA_MODE=yes`, the installer switches the beta mode on in the new database before the services start, as natively.

**The admin console with Docker** comes after the portal, beside it on the same machine, from its own repository ([academy-admin](https://github.com/inidin-OU/academy-admin), its install guide's section "With Docker"):

```bash
sudo git clone https://github.com/inidin-OU/academy-admin.git /srv/Academy-admin
cd /srv/Academy-admin
sudo ./install.sh --docker        # PORTAL_DIR=/srv/Academy-portal, ADMIN_PROXY=portal (HTTPS through the portal's Caddy)
```

It finds the portal's Docker installation in `PORTAL_DIR`, sets up its roles in the portal's database container, makes its schemas `admin` and `platform` there and serves `admin.<base>` through the portal's Caddy (`ADMIN_PROXY=portal`; `caddy` for a Caddy of its own, `none` for a proxy of yours). It updates with `sudo ./install.sh --update` in its checkout. Until it is installed, the portal runs, but everything the operator sets is missing: nobody can sign in as the platform's team, no mail goes out (the mail provider is the console's), there are no beta codes (with the beta mode on nobody can sign up), no AI, prices, legal texts or operator data, and the platform's AI model prices, knowledge providers and live-mode approvals count as none.

An existing installation is never overwritten. The installer stops when `/etc/Academy-api.env` (native) or `deploy/docker/.env` (Docker) exists, and names the update instead: `sudo git -C <checkout> pull --ff-only && sudo <checkout>/deploy/update.sh`.

**The answers.** Every question goes through `deploy/answers.sh`, the same file in the console, the portal, the website and the lab node (copied from the console's; the lab node's installer asks none of these questions). What an installer on this machine was told is kept in `/etc/academy/answers.env` (root only, no passwords, keys or tokens) and is the default of the next run, whichever installer runs then: the portal's installer after the console's offers the database server, the addresses and `DATA_DIR` the console was given.

**`--db-setup` alone** asks only the database's questions (`deploy/db/ask.sh`: the server, its port, the database, TLS, the CA file only with `verify-full`, the admin user), then the admin password hidden (`deploy/db/setup.sh`). Their defaults: the answers of before, else this portal's own settings (`CONFIG_DIR/database.env`, else the API's `DATABASE_URL` and `DATABASE_SSL_CA_FILE`). TLS is `DB_SSLMODE` as given.

## The order with the console and the website

Each repository installs itself from its own checkout, on its server (ADR 0444):

1. **The admin console** (the repository [academy-admin](https://github.com/inidin-OU/academy-admin), [its install guide](https://github.com/inidin-OU/academy-admin/blob/main/docs/install.md)): its own `install.sh`. It makes the database with its extensions, its roles, its schemas `admin` and `platform` with the operator's tables (settings, operator data, legal texts, prices, beta codes, maintenance, platform jobs, lab nodes; the beta mode on) and the shared keys `CONSOLE_KMS_KEY` and `MAIL_SETTINGS_KEY` in `/etc/academy/keys/` (ADR 0449, ADR 0481).
2. **The portal** (this page), on top. Its migration 0491 drops the copies of the operator's tables its earlier migrations make. Then, in the console's checkout, `sudo ./install.sh --db-setup` (its grants on the portal's tables, which exist now) and `sudo ./install.sh --portal-settings`.
3. **The website**: its own `install.sh`, the same way (below).
4. **Lab nodes** (below, and [Add a lab node](operate/lab-nodes.md)).
5. **Media servers of their own** when the live sessions outgrow LiveKit beside the portal (below, and [Media, TURN and relay servers](operate/media-servers.md)).

**The website** is the marketing site: the landing page, prices, contact and the beta application. It is optional and private: its repository isn't published with the portal's and the console's, and an installation runs without it. Where you have it, install it after the portal, usually on the portal's machine, from its own checkout with its own `sudo ./install.sh`. It asks for the portal API's settings on this server (a root-only copy of them when the portal runs elsewhere), its own host name (e.g. `academy.example.com`) and further names (e.g. `www.academy.example.com`), and keeps its data in the schema `site` of the same database. Its service is `Academy`. It updates like the others: `sudo git -C <checkout> pull --ff-only && sudo <checkout>/deploy/update.sh`.

An installation whose operator's tables are still in `public` (from before ADR 0449) keeps its data: after the portal's update, the console's `sudo ./install.sh --db-setup` moves the operator's tables into `platform` (the update says when it is due; ADR 0449).

The database server stays a provision: each installer reaches it over the network with the admin access for its own roles, and leaves nothing there but its roles, its schema and its data.

## The data folder

A server with a small system disk and a disk of its own for data (e.g. mounted at `/data`) answers `DATA_DIR=/data` (ADR 0447); the installer offers `/data` when a disk is mounted there, else a bigger disk than the system's (`/data` on another disk than `/`, or the largest other mount with at least 50 GB; ADR 0487), and `none` keeps everything on the system disk. A lab node without a data folder and with less than 100 GB free in `/var/lib` gets a warning: its lab images would fill the system disk; an installed node moves them with `sudo deploy/data-dir.sh move /data`, then `confirm`. Everything the portal keeps goes there: uploads, videos and recordings, the erasure log's copy (`/var/lib/academy`), the dumps before migrations (`/var/backups/academy`), docker's data for the Git area, Docling's environments and models, ClamAV's signatures, a lab node's sessions (the list: `deploy/data-dirs.list`).

Every folder keeps its path: `/data/var/lib/academy` is bind-mounted on `/var/lib/academy` through `/etc/fstab`, so settings, units, SELinux's labels and AppArmor's profiles stay as they are. The console's and the website's installers find `DATA_DIR` in `/etc/academy/data-dir.env` and put their folders there too.

- `sudo academy-data-dir status`: each folder, where it is, its size; the free space.
- **An installation from before** moves once: `sudo deploy/data-dir.sh move /data`. It names the services it stops and asks, copies, checks, switches and starts them again; the old copies stay as `<folder>.before-data-dir`. Once everything runs: `sudo academy-data-dir confirm` deletes them; before that, `sudo academy-data-dir undo` goes back with what was written since. Updates never move data; they name a folder still on the system disk.
- A backup service has to include the data folder: the bind mounts are other file systems to it.
- The monitoring gets each folder's size and the free space hourly (`academy_data_dirs.prom` in the textfile folder of the host probe, `/var/lib/prometheus/node-exporter`, or of the fleet agent, `/var/lib/academy-fleet/textfile`, whichever is there).

## Lab nodes

A lab node runs learners' code for the portal (ADR 0213). The portal's server runs none itself. Nodes install from their own repository, [academy-lab-node](https://github.com/inidin-OU/academy-lab-node), not from this one (ADR 0497): the steps are on [Add a lab node](operate/lab-nodes.md), the details in the node repository's README.

What the portal needs for them:

- **The module `lab`** in this installation. The installer then asks how nodes reach this server (`LAB_NODES`): `internal` (the default: nodes in the private network, through this server's lab door on TCP 4443 with TLS) or `wireguard` (nodes over the internet, through a tunnel on UDP 51820). With `internal` it writes `ACADEMY_LAB_NODES=internal` and `ACADEMY_LAB_DOOR_ADDR=<this server's private address>` to `/etc/academy-portal-deploy.env`, and the update sets up the door.
- **The console's `--portal-settings`** after the door is up: the console reads the door's address and CA from there to pair nodes.
- **The update order**: the console first, then the portal. The portal's update writes the lab image templates into the console's tables; run before the console's update, it writes nothing (`!! lab templates or catalogue: not written`), and Lab → Images in the console stays empty until the portal's update runs again.

## Media servers

LiveKit (audio, video and screens of live sessions) runs beside the portal with the module `live`. When it outgrows that, it goes to a server of its own, or to a cluster, installed from a checkout of this repository with `sudo ./install.sh --roles rtc`. A TURN server of its own comes with `sudo ./install.sh --roles turn`. The steps: [Media, TURN and relay servers](operate/media-servers.md); the whole way, the cluster included: [rtc-servers.md](rtc-servers.md).

### Limits from the machine

No service has a fixed size. On every run `deploy/sizing.sh` reads the machine's memory and CPUs and the roles on it, and writes `/etc/academy/sizing.env`: `MemoryMax`/`MemoryHigh` and the Node heap of each service, the lab's parallel runs and a swap size. The rules:

- At most 85 % of the memory goes to services, and at least 10 % (512 MB or more) stays free for the system and sshd.
- Each service first gets its floor. The rest goes by weight, never past a ceiling.
- `MemoryHigh` is 85 % of `MemoryMax`, and a Node heap 75 % of it.

If the floors alone need more than the machine has, the summary says so (`TOO_SMALL`). `deploy/provision.sh` turns the file into systemd drop-ins (`50-academy-sizing.conf`) for the units of this installation: every unit joins `academy.slice`, where systemd-oomd stops a process first when memory runs short, and sshd is the last thing anything stops. `deploy/sizing.sh --roles portal --mem-mb 16000 --cpus 8` shows what another machine would get. The database server's own sizing is the provision's.

## Keeping the server current

What the installer puts on the server stays current by itself, so a server doesn't keep the state of the day it was installed:

- **The system's security updates** every day: dnf-automatic with security updates on AlmaLinux, Rocky and RHEL, unattended-upgrades on Debian and Ubuntu. Services and the server aren't restarted; `dnf needs-restarting -r` or `/var/run/reboot-required` say when that is due. `AUTO_UPDATES=no` in the answers leaves the updates to you. Every update (`deploy/update.sh`) sets them up too where they aren't yet; `ACADEMY_AUTO_UPDATES=no` in `/etc/academy-portal-deploy.env` leaves them to you there.
- **Server and access logs** 30 days: the admin console's update sets the journal and nginx's log rotation to it on its machine ([Retention](retention.md#server-logs)). Servers without the console (lab nodes, media and TURN servers) keep the system's defaults.
- **Node.js is not updated by the portal.** `install.sh` lays out the tested version once (above); no update installs, upgrades or downgrades it (ADR 0565). Keeping it current is the server operation's: the distribution's package is updated with the system, Node from nodejs.org by hand. A new tested version comes with the owner's go in one commit (`versions.json`, `.nvmrc`, and `deploy/node-release.env` through `scripts/pin-node.sh <version>`, which checks the release signature against [nodejs/release-keys](https://github.com/nodejs/release-keys)); the pin check (`node scripts/check-pins.mjs`) says when a security release is out.
- **Docker** comes from Docker's own repository on every system, not from the distribution: Debian's docker.io and runc lag behind.
- **The code lab's and the Git area's images** come from the recipes in the checkout. The update reads the lab's into the console as templates. Lab nodes build the images assigned to them themselves, and anew every 30 days (the console says when a template is newer than an image's version). The Git area builds its image on the deploy, anew every 30 days with fresh bases. gVisor is a fixed release with the SHA-512 of its archives in `deploy/install-gvisor.sh` (the lab node's repository has the same script). The pin check says when it is more than a month behind.
- **With Docker:** `sudo git -C <checkout> pull --ff-only && sudo <checkout>/install.sh --update` pulls the newer patch releases of PostgreSQL, Redis and Caddy and builds the images of the checkout's HEAD on fresh base images (`--update` itself never pulls the code).
  - **PostgreSQL 18** (ADR 0622): an installation from before runs PostgreSQL 17 in the volume `pgdata`. The first `--update` after this change stops the services, copies the database into PostgreSQL 18 in a new volume `pgdata18` (`pg_dumpall` straight into `psql`, nothing on disk), and compares every table's row count. A failure removes the new volume and stops the update; `pgdata` stays as it was. Once the portal runs as before, remove the old volume: `docker volume rm academy-portal_pgdata`. Plan a few minutes without the portal. Install the admin console's update right after (it uses the same database container).
- **Pinned versions** (pnpm, LiveKit, docling-serve, PowerShell and Go in the lab) move with the repository. They are raised before a release, not on a schedule: `node scripts/check-pins.mjs` (or the workflow *Pinned versions*, started by hand) says which are behind upstream or have known advisories (a newer release or image build counts from its eighth day, since a pin is raised only to one at least a week old; until then it is listed as waiting). Every CI run refuses dependencies with known high or critical advisories (`pnpm audit`).

## After the installation

1. **The console's second steps**, in the console's checkout: `sudo ./install.sh --db-setup` (its rights on the portal's tables) and `sudo ./install.sh --portal-settings` (the portal's API address, the lab door, the mail and operator settings it takes over once). The summary of the portal's installer names them under "Next". The portal's settings (`/etc/Academy-api.env`) name the console as `ADMIN_CONSOLE_URL=https://admin.academy.example.com`; when your console has another address, change it there and restart the API: the portal's mails to the support team link to it.
2. **The firewall**, on every server whose `roles.env` changed: `sudo academy-network check`, `apply`, then `confirm` from a new SSH session ([Plan the servers](operate/planning.md#the-firewall-academy-network)).
3. **Keep a copy of `KMS_MASTER_KEY`** from the settings **and of `/etc/academy/keys/`** (the console's keys), apart from the server. Encrypted data (AI conversations, mentoring notes, stored keys, the mail settings) can't be read without them. The full list: [Backups and restore](backups.md#keys-you-must-save).
4. **The platform's team** signs in to the admin console with the accounts its installation made (its `ADMIN_FIRST_EMAIL`); the portal has no platform administrators of its own (ADR 0450). People register at `https://<portal>/register`, while the beta mode is on with a beta code from the console.
5. **Set up the platform** in the admin console (the portal has no platform area, ADR 0264):
   - who runs it (ADR 0269): the product's name, your company, address, contact and logo; the facts of the data processing agreement (backups, data centres, law and courts); your withdrawal information per language. Until they are set, the portal shows neutral placeholders and the contracts stay drafts;
   - your service providers under Operations → Providers (ADR 0359): each company that receives personal data, with its purpose per language, where it processes the data, the safeguard for transfers and how long it keeps them. One list feeds both the privacy policy (where your own text has `{providers}`, it becomes a table in the text's language) and, for the rows marked as sub-processors, Annex 3 of the data processing agreement. Until a row is marked, Annex 3 keeps the sub-processors entered before. Changing a sub-processor changes the agreement: raise its revision and tell organisations at least 30 days ahead;
   - how it is run: as your own single instance (`single`, the default), or explicitly select service mode for organisations (`saas`);
   - the legal texts (Termly ids for imprint, privacy policy, terms of use, withdrawal information, cookies);
   - the mail provider;
   - AI providers;
   - prices and the payment provider. The portal registers its Stripe webhook itself.
6. **Create the first organisation.** In the default single-instance mode (`single`), create it in the admin console and invite its owner; public `/signup` is unavailable. If you explicitly selected `saas`, configured mail and allowed public sign-up, use `https://<portal>/signup` and confirm the email link. Set `ALLOW_SIGNUP=false` when only the platform team should create organisations.

**What a new installation starts with.** Operator data is empty, the operation mode is `single`, closed beta is off, and prices, cost assumptions and quotas are zero. Configure your own details and values in the admin console before opening the service. See [Public setup](../PUBLIC-SETUP.md).

[Configuration](configuration.md) lists every setting, and [Services and modules](deploy.md) describes each module in detail.

## Running it

The tasks of running an installation have pages of their own: [Update](operate/updates.md), [Backups and restore](backups.md), [Monitoring and logs](operate/monitoring.md), [Troubleshooting](operate/troubleshooting.md). In short:

- **Updates:**
  - native: `sudo git -C /srv/Academy-portal pull --ff-only && sudo /srv/Academy-portal/deploy/update.sh` (or `… deploy/update.sh <commit>`, a commit on `origin/main`). It never pulls itself. It builds in the checkout, backs up every schema before pending migrations, migrates, switches and checks; anything failing puts the previous release and the database back. `sudo deploy/update.sh rollback` goes back to the release before ([deploy](deploy.md#updating)).
  - Docker: `sudo git -C /srv/Academy-portal pull --ff-only && sudo /srv/Academy-portal/install.sh --update`.
- **Logs:**
  - native: `journalctl -u Academy-api -u academy-portal`;
  - Docker: `docker compose -f deploy/docker/compose.yml logs`.
- **Restart:**
  - native: `sudo systemctl restart Academy-api academy-portal`;
  - Docker: `docker compose -f deploy/docker/compose.yml restart`.
- **Backups:** back up the database (the backup service, `pg_dump`, or the `pgdata18` volume) and the files (`/var/lib/academy/storage`, or the `storage` volume). An update keeps a dump of every schema (`public`, `platform`, `admin`, `site`) before its migrations in `BACKUP_DIR` (the last five sets); that is no backup of its own.

## The database role

The portal's role is never a superuser: a superuser could read every schema, the admin console's included. `deploy/db/setup.sh` makes it that way on the database server, and a Docker installation makes the role `academy_portal` in its own database container: a new installation never has a superuser role.

An older installation, from before the installation into `APP_DIR`, whose database runs on the portal's own server (in a container or under the user `postgres`), has its role checked on every update by `deploy/update.sh`, in a line starting with `database role:`, and changed where it can:

- **An ordinary role** that is a superuser loses the attribute and keeps `BYPASSRLS`.
- **The database's own superuser** (a container's `POSTGRES_USER`) can't lose it, and the update no longer moves the portal off it. It says so (`!! database role: … is the database's own superuser`): give the API a role of its own with `sudo ./install.sh --db-setup` (`deploy/db/setup.sh`) and name it in `DATABASE_URL`.

Where the database is on another server, the update only says so; the role there is the database setup's.

Extensions need the admin user: `deploy/db/setup.sh` makes `btree_gist` and `vector`. A migration that needs another extension must have it made there first.

The admin user does only the database, the roles, the grants on the schema and the extensions. It never reads or writes the portal's data. Backups before a migration (`pg_dump`), the migrations and the grants on tables run as `academy_portal`.
