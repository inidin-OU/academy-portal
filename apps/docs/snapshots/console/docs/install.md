# Installing the admin console

The admin console runs the platform: operation, support, courses, AI, finance and the team. It
belongs with the [Academy portal](https://github.com/inidin-OU/academy-portal) and meets it only in the
portal's database (ADR 0261 in the portal's repository).

The console installs itself **from this checkout**, apart from the portal and the website: it builds
here and delivers only the runtime into a folder of its own. The database server is a provision with
nothing of ours on it (PostgreSQL 18 with pgvector, Redis, an admin user; set up as the portal's docs/operate/planning.md "The database server" says); the console sets up its
own part of the database there.

**Order (native installation):** the console first, then the portal, then the website, then lab nodes (the
portal's ADR 0449). The console makes the database, its schemas `admin` and `platform` (the operator's tables:
settings, operator data, legal texts, providers, mail, prices, beta codes, maintenance, platform
jobs, the platform's audit log, lab nodes) and its key `CONSOLE_KMS_KEY`; it runs and is set up
alone. The portal goes on top and stops without them. Once the portal is in, run
`sudo ./install.sh --db-setup` here again (the console's rights on the portal's tables) and
`sudo ./install.sh --portal-settings` (its addresses, its mail and its operator settings).

**The installation-wide tools are the console's** too, since it comes first:
- `/etc/academy/roles.env`: the private addresses per role (`THIS_ADDR`, `ADMIN_ADDRS`, `PORTAL_ADDRS`,
  `WEB_ADDRS`, `DB_ADDRS`, `LAB_ADDRS`, …) and this machine's roles. The console writes it with its role
  `admin`; the portal's installer adds `portal` and keeps the rest. The console's update reads the
  servers for the host probes from it.
- `academy-network`, the firewall made from roles.env (`deploy/academy-network`; the portal's repository has a copy byte for byte, which only
  a lab node's installer puts in place, since a lab node has no console; elsewhere the portal's deploy only checks the
  version; an installer or update puts it in `/usr/local/sbin` only when the one there has a lower version). Load it by hand: `sudo academy-network check`, then
  `apply`, then `confirm` from a new SSH session. It is the machine's only firewall (since version 5, ADR 0007): `confirm` takes over a
  `/etc/nftables.conf` that drops traffic (kept as `/etc/academy/network/nftables.conf.before`, `off` puts it back), and its forward
  chain lets containers out (image builds) and Docker's published ports in. `sudo academy-network status` (version 6) says whether
  it is the only firewall and what to do if not; the update shows it.
- The host probe (`deploy/host-probe/install.sh`, [docs/host-probe.md](host-probe.md)): on this machine
  after the first update (`HOST_PROBE=no` leaves it out), on every other server with the same script
  and the console's client certificate `/etc/academy/admin/host-probe/client.crt`.
- After `--db-setup` moved the operator's tables of an older installation, it restarts the console's
  API on this machine: the API adds its own columns to them and gives its rights at its start.

**With Docker** the order is the other way round: the portal's Docker installation first (it brings the
database in a container and makes the shared keys into its settings), then the console with
`sudo ./install.sh --docker`, which needs the portal's settings and its migrated core schema and stops
without them ([With Docker](#with-docker)). Nothing else of this model applies there.

**Database names and firewall addresses:** `DB_HOST` may be a DNS name, but `DB_ADDRS` in `roles.env` must contain the database server's private IP addresses. Set `DB_ADDRS` explicitly when `DB_HOST` is a name; do not copy the name into the firewall address field.

**Unattended first installation:** uncomment `ADMIN_FIRST_EMAIL` in your private answers file and replace the example with your own administrator address. A fresh console needs this account; the example file intentionally contains no working operator identity.

**Host probes:** the optional host-probe installer supports Debian and Ubuntu only. Console installation on Rocky, AlmaLinux or RHEL does not require that probe; host metrics from it remain unavailable.

## What you need first

- **No portal yet**, or one at least as new as the console needs: the console runs without a portal,
  and refuses to start on an older one (`CORE_SCHEMA_MIN` in `apps/api/src/config.ts` names the portal
  migration it needs). An older installation whose portal came first is found through
  `PORTAL_ENV`, the portal's settings.
- **A server** with AlmaLinux, Rocky or RHEL 9 or 10, Debian 12 or 13 or Ubuntu 24.04, 2 GB of memory
  and 3 GB free for the build and the runtime. The console may share the portal's server or use a server of its own.
  The post-quantum key exchange needs OpenSSL 3.5 or newer (`openssl version`; Debian 13 has it). An older system
  works with the classic one (TLS 1.3, X25519), and the installer and every update warn about it.
- **Node.js.** Tested with Node 26.14.0 (the version in `versions.json`). On a server without Node 26,
  `install.sh` installs exactly that version once, from nodejs.org, checked against the SHA-256 pinned in
  `deploy/node-release.env`. After that Node is yours to keep up to date (the distribution's package or
  nodejs.org): `deploy/update.sh` deploys code and never changes Node (ADR 0025,
  the portal's ADR 0565).
- **The database server**: `DB_HOST` and the other `DB_*` answers, with its CA (`DB_SSL_CA_FILE`).
- **DNS:** `admin.<base>` pointing at the server; ports 80 and 443 free or nginx's.
- **The database server's admin user** (by default `postgres`) and its password, for the setup of
  the console's roles. The password is asked for, hidden, and never stored.
- Outgoing: `registry.npmjs.org` (the packages) and Let's Encrypt.

### A console on its own server

Provision the database first and allow both application servers to reach it. Install the console first, with its own `ADMIN_HOST`, the portal's future `API_HOST`, and the actual private addresses in `ADMIN_ADDRS`, `PORTAL_ADDRS` and `DB_ADDRS`. Use `PORTAL_ENV=none` while no portal settings exist. Before installing the native portal, securely copy `/etc/academy/keys/` from the console host to the same path on the portal host; keep the directory and files accessible only to root. Do not generate different shared keys on the second host. Supply the same database CA and accounting time zone to both APIs. Configure mail through the console after installation.

## The installation

```bash
git clone https://github.com/inidin-OU/academy-admin.git && cd academy-admin
sudo ./install.sh                         # asks every question
sudo ./install.sh --answers install.env   # unattended (install.env.example; more than one --answers: a later file wins)
sudo ./install.sh --check                 # only the checks
```

Every question goes through `deploy/answers.sh` (the same file in the portal's, the website's and the lab node's
repositories, copied from this one): an answer from the environment or an answers file counts, else the terminal is
asked, with the answer an installer on this machine was told before as the default (`/etc/academy/answers.env`, root
only; addresses, hosts, the database server, `CERT_EMAIL`, `AUTO_UPDATES`, `DATA_DIR`: never a password, key or token).
The same thing has the same name in the three installers that ask (the console's, the portal's and the website's).

`install.sh`:

1. checks the server, the DNS, the outgoing connections, the portal's settings and the database;
2. installs nginx, certbot, the PostgreSQL 18 client (the database server's version: an older `pg_dump` refuses
   to dump it; the distribution's where it has that version, else from the PostgreSQL project's repository, through
   `postgresql-common` on Debian and PGDG on RHEL-like systems, whose tools go into
   `/usr/pgsql-18/bin`; `PG_CLIENT_MAJOR` names another), Node (the tested version, once, unless the
   server has Node 26 or newer; [above](#what-you-need-first)) and pnpm through corepack, and switches on the system's daily security updates
   (`AUTO_UPDATES=no` leaves them to you);
3. makes the system user `academy-admin` and the settings in `CONFIG_DIR`
   (`/etc/academy/admin`, root only):
   - `admin.env`, the API's: its database addresses, `ADMIN_DATA_KEY` (made once: keep a copy, the
     team's authenticator secrets can't be read without it) and what it copies from the portal
     ([below](#settings-shared-with-the-portal));
   - `deploy.env`, `deploy/update.sh`'s: the folders, the host, the ports, the portal's settings, and where set,
     `ACADEMY_LEGACY_HOSTS` and `ACADEMY_OFFICIAL_TIME` ([Updates](#updates));
   - the shared keys `CONSOLE_KMS_KEY` and `MAIL_SETTINGS_KEY` in `/etc/academy/keys/`
     ([below](#the-shared-keys));
4. sets up the console's part of the database (`deploy/db/setup.sh`, [below](#the-database-part));
5. writes the services `academy-admin-api.service` and `academy-admin.service`, which run from
   `APP_DIR/current`;
6. runs `deploy/update.sh` for the first version: it builds here, delivers the runtime into
   `APP_DIR` (`/opt/academy/admin`), migrates the schema `admin`, starts the services, sets up nginx
   for the admin host with its certificate and the maintenance page, and makes the first accounts
   ([The first accounts](#the-first-accounts)).

An installation that exists is never overwritten: a second run stops at `CONFIG_DIR/admin.env`.

**What goes into `APP_DIR`:** `releases/<commit>/` with the built code (`apps/api/dist`,
`apps/web/.next`), the migrations, the static files, the `package.json` files and the lockfile, and
the production dependencies installed there; `current` points at the running one, `previous` at
the one before. No source, tests, docs, CI, Git, development dependencies or settings. systemd and
nginx point at `APP_DIR` only: the checkout may be deleted or moved afterwards (updates need one).
The web app's cache is `/var/cache/academy/admin/next`, the only place the services write.

## The data folder

`DATA_DIR` (e.g. `/data`, a disk of its own) takes what the console keeps on the server: its dumps before migrations (`/var/backups/academy`) and its build cache (`/var/cache/academy`). They are bind-mounted from `DATA_DIR` and keep their paths (`deploy/data-dir.sh`, the folders in `deploy/data-dirs.list`; the decision is the portal's ADR 0447). On the portal's server the portal's installer chose it already: this one takes it from `/etc/academy/data-dir.env`. An installation from before moves once with `sudo deploy/data-dir.sh move /data` (the services stop meanwhile; the old copies stay until `sudo academy-data-dir confirm`, `undo` goes back). `sudo academy-data-dir status` shows each folder and the free space.

## Updates

```bash
sudo git -C <checkout> pull --ff-only && sudo <checkout>/deploy/update.sh   # the newest main
sudo <checkout>/deploy/update.sh <commit>    # one commit of origin/main (the checkout must be clean)
sudo <checkout>/deploy/update.sh rollback    # back to the version before
```

You pull; `deploy/update.sh` never pulls and never moves the branch (the same in the portal's and the website's
`update.sh`; the portal's ADR on one source per key, the answers file and updates that never pull).
It never fetches either, so it never asks for Git credentials: it compares with `origin/main` as your `git pull`
left it, and stops with `this checkout is N commits behind origin/main: git pull first` or `HEAD isn't on
origin/main`, and refuses changes to tracked files. A checkout without `origin/main` it deploys as it is, and says
so. A `<commit>` must be on `origin/main`; it is built and deployed, and the
checkout goes back on its branch afterwards. (An older `update.sh` left the checkout on no branch, so a later
`git pull` failed: `sudo git -C <checkout> checkout main` once, then pull.) Its first line says what it deploys:
`Deploying <commit> <subject>`.

`deploy/update.sh`:

1. checks that the database has this version's grants ([below](#the-database-part)), and stops
   with a hint to `sudo ./install.sh --db-setup` when it hasn't;
2. keeps the shared keys in their files ([below](#the-shared-keys)): the unit reads them, a copy in `admin.env` is
   taken over once and removed, a missing key is made, and a copy that differs stops the update before anything
   changes;
3. checks that a `pg_dump` here is as new as the database server: it asks the server its version (as the
   console's own role) and takes the newest client of that version or later (`/usr/lib/postgresql/<version>/bin`
   on Debian and Ubuntu, `/usr/pgsql-<version>/bin` on RHEL-like systems, else the one on the `PATH`); without
   one it stops before the build and names the package to install (`postgresql-client-18`, `postgresql18`);
4. builds in the checkout while the running version keeps serving;
5. delivers the runtime into `APP_DIR/releases/<commit>`, installs its production dependencies there
   and loads each once (`deploy/load-check.mjs`: a native module that doesn't fit the system stops
   the update here);
6. backs up the schemas `admin` and `platform` with that `pg_dump` over the network, as the console's own role,
   into `BACKUP_DIR` (`/var/backups/academy/admin`; the last 5 stay), sealed on the way with the console's key
   (`CONSOLE_KMS_KEY`, the release's `dist/dump-seal-cli.js`): nothing unsealed is written, with or without a portal
   on the server. A failed dump or seal leaves no file and stops the update before the migration;
7. migrates the schema `admin` with the new release;
8. switches `current` to it and restarts the services;
9. checks the health (the API's `/api/healthz`, the web app's `/login`);
10. goes back to the version before when it doesn't answer. That one stays in `APP_DIR`, with one more
   before it; older ones go.

It keeps nginx, the certificate and the maintenance page in step. It leaves Node as it is: keeping
Node current is the server operation's (ADR 0025). With `ACADEMY_LEGACY_HOSTS` in `deploy.env` (old names of the console, `old` or `old=<ADMIN_HOST>` as in
the portal's setting, spaces between them), each old name
gets its own nginx file (`deploy/nginx-legacy.conf`) that sends every path to the same path on `ADMIN_HOST` for good
(301, `/api/` 308), and its own certificate; a name nginx serves already is left as it is. It neither reads the portal's settings nor connects as the database server's admin. A failed migration leaves the
running version untouched; a version that doesn't answer after the switch is replaced by the one
before, and the schema stays migrated (migrations from 0008 on are `-- deploy: expand` or
`-- deploy: contract`: an expand one is safe for the version before). To put the schema back:
open the sealed dump with the console's key, then restore it:
`cd /opt/academy/admin/current/apps/api && sudo node --env-file=/etc/academy/keys/console-kms-key.env dist/dump-seal-cli.js open <BACKUP_DIR>/admin-<time>.dump - | pg_restore --clean -n admin -d <the console's DATABASE_URL>`
(`APP_DIR` in place of `/opt/academy/admin` where it is set otherwise), with the `pg_restore` of the same version (on
RHEL-like systems `/usr/pgsql-18/bin/pg_restore`). Without the key file (`/etc/academy/keys/`) the dump can't be
opened: keep a copy of it apart from the server, as the keys' section says.

**The official time:** every update adds the time servers of PTB, BEV and METAS to chrony, next to the
server's own sources (`deploy/time.conf` says `OFFICIAL_TIME=on`; `deploy/install-time.sh`, the portal's ADR
0300). That file is tracked, and the update refuses a checkout with changed tracked files: switch it off with
`ACADEMY_OFFICIAL_TIME=off` in `deploy.env` (or in the answers of the installation). The next update takes the
sources it added out of chrony again and leaves chrony alone from then on; `ACADEMY_OFFICIAL_TIME=on` adds them
whatever the file says.

**Update the console first**, then the portal: the operator's tables are the console's, and a
portal version that reads a new column of them needs the console's version that made it. A console
version that uses new portal tables says so (`CORE_SCHEMA_MIN`): update the portal, then the console's
`--db-setup`.

**The move to the schema `platform`** (once, on an older installation whose operator tables are still
the portal's): the update says while the operator's tables are still in the portal's schema. Once the
portal's new version is in (its migration 0491, and for the payment providers, DeepL, Slack, the mascot, the proxies and the
rest of wave 2a its migration 0496), `sudo ./install.sh --db-setup` here moves them, with their rows, into
`platform` (`deploy/db/platform-move.sql`: `ALTER TABLE … SET SCHEMA`, the rows counted before and after in
one transaction). Before that both versions find them where they are. The portal's ADRs 0449 and 0459
have the details.

## The database part

`deploy/db/setup.sh` (run by `install.sh` and by `sudo ./install.sh --db-setup`, idempotent) connects
to the database server as `DB_ADMIN_USER`. `--db-setup` is the database setup and asks about the database only,
in the same words as the portal's and the website's `--db-setup` (`deploy/db/ask.sh`, one file in all three
repositories): the server, its port, the database, how TLS to it is checked (and, with `verify-full`, its CA file)
and the admin user. It asks nothing about modules, mail, domains, the data folder or nginx, and imports no mail
(that is `--portal-settings`). The portal's database role isn't asked: `PORTAL_DB_ROLE` from the environment or an
answers file, else the user of the portal's `DATABASE_URL` on this machine, else `academy_portal`.

- **The defaults** are what an installer on this machine was told before (`/etc/academy/answers.env`, root only, no
  secrets: `deploy/answers.sh`, the same in all three installers), else what this installation knows: the console's
  own `DATABASE_URL` and CA in `admin.env`, then the portal's (`/etc/academy/portal/database.env`, else its API's
  settings). A second `--db-setup` needs only Enter and the password.
- **The password** is asked for, hidden (`The admin user's password (hidden, kept nowhere)`), or read from
  `DB_ADMIN_PASSWORD_FILE` (unattended: a file only root reads, deleted afterwards). It reaches `psql` in its
  environment only: never a file, a log or an argument.
- **TLS:** `DB_SSLMODE` as given (`require` by default; the default is `verify-full` where the console's settings
  name a CA already). With `verify-full` the database server's CA, `DB_SSL_CA_FILE`, is needed; with `require` no CA
  is used, also when one is given. Both go into the console's settings.
- **The database** `DB_NAME` when it isn't there, with the extensions `btree_gist` and `vector`
  (the portal's tables need them; only the server's admin may make them).
- **The roles**, from `deploy/database-role.sql` and `deploy/database-role-split.sql` of this
  checkout:
  - **`academy_admin`** (`DATABASE_URL`) owns the schema `admin`: the team's accounts, sessions, MCP
    tokens, passkeys and the console's log. It has no rights in the portal's schema `public`, no
    `BYPASSRLS`, and the search path `pg_catalog, admin`.
  - **`academy_admin_core`** (`CORE_DATABASE_URL`) reads and writes only the portal's tables the
    console's code names (`apps/api/src/core-grants.ts`), without `BYPASSRLS`: it sees rows only
    through its own policies, and figures only through the portal's functions (the portal's ADR
    0442). It has no rights on `admin`. Its search path is `pg_catalog, public, platform`.
  - **The schema `platform`**, owned by `academy_admin`, with the operator's tables (migration
    0011). `academy_admin_core` does there what the console's code does (generated into
    `apps/api/sql/platform-grants.sql`, which every migration run applies as the owner).
  - **`academy_platform_reader`** and **`academy_platform_writer`** (no login): the portal reads every
    table of `platform` and writes back only the writer's columns (a node's heartbeat, a job's
    status, a beta code's redemption …). The portal's setup grants them to its roles, and this one
    does too once they exist.
- Their passwords are made on the first run and written into `admin.env`; later runs keep them.
- **When it must run again:** only when the console's own role files change
  (`deploy/database-role.sql`, `deploy/database-role-split.sql`: a table its code names anew, a
  policy, a column). The setup notes the files' hash on the schema `admin`; `deploy/update.sh`
  compares it with the files of the version it is about to build, as the console's own role, and
  stops before the build when they differ: run `sudo ./install.sh --db-setup` (the admin password
  again), then the update. New portal tables the console doesn't read need nothing; the update runs
  without admin access.
- As the admin user it sets up roles and grants and reads the catalog, never a table of the portal's.
  It checks that the portal's role (`PORTAL_DB_ROLE`, the owner of its tables), where it is there
  already, is no superuser.
- **The move** of an older installation's operator tables into `platform` (above), and then the rights
  on them.

The portal owns its tables and functions, and in PostgreSQL triggers, column defaults and functions
in views and policies run with the rights of the role that issues the query. Whatever the portal puts
there runs as `academy_admin_core`, which can't reach the console's own data.

## The shared keys

The keys the applications of a machine share are files of their own under `/etc/academy/keys/` (root only,
`deploy/keys.sh`, the same file in all three repositories), never in an application's settings and never in the
database. One source per key: a copy in the portal's settings got lost once, and no mail went out. The
console is the only place they are made (`install.sh`, `deploy/update.sh`):

| Key | File | Read by |
|---|---|---|
| `CONSOLE_KMS_KEY` | `console-kms-key.env` | the console, the portal |
| `MAIL_SETTINGS_KEY` | `mail-settings-key.env` | the console, the portal, the website |

- Each unit reads the files it needs after its own settings (`EnvironmentFile=`, read by systemd as root); the
  console's `academy-admin-api` reads both. `deploy/update.sh` adds the lines to a unit from before them and
  reloads systemd. Whatever the deploy starts with node gets them too.
- **An installation from before them:** the next `deploy/update.sh` takes the copies in `admin.env` over into the
  files (and, while the console has no `CONSOLE_KMS_KEY`, the portal's copy once), makes what is still missing and
  removes the copies from `admin.env`. A copy that differs from its file stops the update before anything changes:
  one of them opens what was sealed, the other doesn't; keep the right one in the file, remove the other.
- **Install or update the console first:** the portal's and the website's installers and updates only read the
  files and stop without them. On a server without the console, copy `/etc/academy/keys/` from the console's server,
  root only, at the same path.
- **Keep a copy of the folder elsewhere**, apart from the database backups: what the keys sealed can't be opened
  without them.

`MAIL_SETTINGS_KEY` seals only the platform's mail secrets (ADR 0003). `CONSOLE_KMS_KEY` is the console's own (the
portal's ADR 0442, 0449): the console seals the platform's provider keys, the Slack app's secrets, the proxies'
addresses and platform messages with it, so the portal can read them, and opens the sellers' copy of their tax
number and IBAN with it. The portal's `KMS_MASTER_KEY` is never copied: a production console refuses to start with it.

## Settings shared with the portal

A portal installed before the console, and `sudo ./install.sh --portal-settings` after the portal's
installation, copy a few of the portal's settings (`PORTAL_ENV`) into `admin.env`, below the
line `# Copied from the portal …`, and say so. Neither the console nor its updates read the portal's
settings afterwards. After a change of one of them in the portal, copy them again in an explicit step:
`sudo ./install.sh --portal-settings` (it restarts the console's API when something changed).

- `MAIL_FROM` (the platform's name);
- `PUBLIC_API_URL`, as `PORTAL_API_URL`: the address Slack and a self-hoster's tunnelled lab nodes call;
- `CELL_ID`, as `PORTAL_CELL_ID`: whose academy is the platform's own;
- its door for lab nodes in the private network (`LAB_DOOR_URL` with `LAB_DOOR_CA_FILE`, as
  `PORTAL_LAB_DOOR_URL`);
- whether its lab tunnel is set up (`LAB_TUNNEL_ENDPOINT` and `LAB_TUNNEL_HUB_KEY`, as
  `PORTAL_LAB_TUNNEL`).

Change them in the portal's settings, then run `sudo ./install.sh --portal-settings`. With the portal
on another server, copy its settings here again first.

The platform's mail is no longer among them (ADR 0002, 0003): it is set under **Mail**, and the
portal, the website and the console each read it and send themselves (one SMTP server or Microsoft
365). While the console has no mail settings saved, `--portal-settings` takes the
portal's `SMTP_URL`, `M365_*`, `MAIL_FROM`, `MAIL_REPLY_DOMAIN` and `MAIL_INBOUND_AUTHSERV_ID` over
once, sealed with `MAIL_SETTINGS_KEY`; nothing reads those settings after that.

The media and TURN servers the portal's live sessions use go the same way (ADR 0010): while the console has none
(no `rtcTargets` setting), `--portal-settings` makes the targets `env-livekit` (`LIVEKIT_URL`, `LIVEKIT_API_URL`,
`LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`), `env-turn` (`TURN_URLS`, `TURN_SECRET`) and `env-ice-…` (the TURN entries of
`ICE_SERVERS`) under **Live → RTC targets**, the secrets sealed with `CONSOLE_KMS_KEY`, once; from then on the portal
uses the console's targets and no longer those settings.

The operator's settings that were the portal's environment are kept in the database too and changed
in the console's pages. `--portal-settings` takes each over once from the portal's settings
(`apps/api/src/settings-import.ts` lists them), never over a value saved in the console, and says what it took:

- `KIT_VERIFY_MONTHLY_EUR`, `KIT_SCOUT_MONTHLY_EUR`: the source agent's budgets (**Settings → Course factory**);
- `AI_DAILY_TOKEN_BUDGET`, `AI_USER_RPM`, `KNOWLEDGE_DEFAULT_MAX_DOCUMENTS`, `KNOWLEDGE_DEFAULT_MAX_STORAGE_MB`,
  `KNOWLEDGE_DEFAULT_MAX_FILE_READS`: the organisations' default limits (**Settings → Defaults**);
- `LAB_EXTERNAL_LEARNERS`, `LAB_DAILY_RUNS_PER_USER`, `LAB_MAX_ACTIVE_PER_USER`: the lab policy (**Settings → Defaults**);
- `PUBLIC_CATALOG_ORG`: the public catalogue's organisation (**Settings → Defaults**);
- `CONTACT_EMAIL`, `SECURITY_CONTACT`, `SOURCE_CODE_URL`: the inbox for data requests, the security contact and the
  source code's address (**Operator**), only into empty fields;
- `ASR_PROVIDER=whisper-http` with `ASR_URL`, `ASR_API_KEY` and `ASR_MODEL`: a provider of the platform's AI with a
  model for speech recognition (**AI**), its key sealed with `CONSOLE_KMS_KEY`, unless the platform has speech
  recognition already. The portal uses it only while the platform's AI is switched on; the import says so when it is off;
- `OAUTH_GOOGLE_CLIENT_ID`/`_SECRET`, `OAUTH_MICROSOFT_CLIENT_ID`/`_SECRET`/`_TENANT`, `OAUTH_GITHUB_CLIENT_ID`/`_SECRET`: the
  platform's sign-in apps (**Settings → Sign-up and sign-in → Sign-in apps**), each with both id and secret, the secret
  sealed with `CONSOLE_KMS_KEY`, unless the console has that provider's app already.

## With Docker

Beside the portal's Docker installation, `install.sh` installs the console with Docker Compose as before the new
model: `sudo ./install.sh --docker [--answers install.env]`, updates with
`sudo git -C <checkout> pull --ff-only && sudo <checkout>/install.sh --update` (the checkout's `HEAD`, built, migrated
and restarted). It is not the model for the servers.

- **Changed procedure (December 2026): pull first, `--update` no longer pulls the code.** Until then `--update`
  pulled `main` itself, as root, which asked for Git credentials. Now you pull, then update:
  `sudo git -C <checkout> pull --ff-only && sudo <checkout>/install.sh --update`. Without the pull, `--update`
  deploys the version the checkout already has (it says so), and nothing newer from the Git server.
- **What `--update` checks** (the portal's ADR 0481, the same as `deploy/update.sh`): it never fetches, so it never
  asks for Git credentials, and it knows `origin/main` only as your last `git pull` or `git fetch` left it, never
  newer. It stops before anything changes when the checkout is behind that (a fetch without the merge), has commits
  that aren't on it, or is on no branch (then `sudo git -C <checkout> checkout main` and pull again). A checkout
  without `origin/main` is deployed as it is, with a warning.

- **Install the portal first** (its `install.sh` with `INSTALL_MODE=docker`): the console reads its settings
  (`deploy/docker/api.env`), sets up its roles as the superuser of the portal's database container (or
  `DB_SUPERUSER_URL` for a database on another server) and needs the portal's core schema migrated.
- **Where the portal is:** `PORTAL_DIR`, the portal's checkout, when you give it (the environment or the answers).
  Else the installer looks for the Docker Compose project the portal's installer started (its containers name the
  folder they came from, `<checkout>/deploy/docker`), then for `/srv/Academy-portal`, the portal installer's
  default. It says which one it took; when it finds none, it says so and installs natively unless `--docker` was
  given, and with `--docker` it stops and asks for `PORTAL_DIR`. `PORTAL_DIR=none`: the portal is on another
  server (`PORTAL_ENV` then names a copy of its settings).
- **The shared keys** `CONSOLE_KMS_KEY` and `MAIL_SETTINGS_KEY` ([The shared keys](#the-shared-keys)) are in
  `docker/admin.env`, as the portal's Docker installation keeps them in its `api.env`: Docker has no key files. The
  installation and every `--update` take each that `admin.env` lacks from the portal's settings, else from
  `/etc/academy/keys/` on this machine; only one neither has is made, and the installer then says that the portal
  needs the same line in its settings (its API restarted afterwards). A key that differs between the two is left as
  it is, with a warning: one of them opens what was sealed, the other doesn't. Without `MAIL_SETTINGS_KEY` the
  console's **Mail** page can't save a password or a client secret.
- It keeps its settings in `docker/admin.env` and `docker/.env`, copies the portal's shared settings on every
  update and serves HTTPS through the portal's Caddy (`ADMIN_PROXY=portal`), a Caddy of its own (`caddy`) or a
  proxy of yours (`none`, ports on 127.0.0.1).
- The images build from `node:26-trixie-slim`, pinned by its digest in `docker/Dockerfile`: a newer base image
  comes with a commit that changes it. Caddy is pinned by digest in `docker/compose.caddy.yml`; its version changes only when that digest is updated.

## The first accounts

The console's team is its own: a portal account never signs in here, and the portal has no platform
team of its own (its ADR 0450). An older portal still had one (`platform_admins`): while the console
has no account yet, it makes one for each of them, with their roles. Otherwise it makes one account
with the role admin for `ADMIN_FIRST_EMAIL`.

1. The start passwords are in `/root/academy-admin-start-passwords.txt`, readable by root only. Hand
   each person theirs, then delete the file.
2. Each signs in at `https://admin.<base>`, replaces the start password, and sets up an authenticator
   app (TOTP). That second step is mandatory for every account.
3. Every later update tries again while the console has none. Or make one yourself:
   open a root shell with `sudo -i`, then run:

   ```bash
   . /etc/academy/admin/deploy.env
   export PATH="${ACADEMY_PATH:+$ACADEMY_PATH:}$PATH:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
   cd "$APP_DIR/current/apps/api"
   node --env-file="$CONFIG_DIR/admin.env" dist/staff-cli.js add <email> "<name>" admin
   exit
   ```

   It prints the start password once. Roles: `admin`, `operations`, `ai`, `support`, `content`,
   `accounting`, `auditor`, `reviewer`, comma-separated. Everyone after the first is best added in
   the console under Team → Add a team member.

## After the installation

A public installation starts with empty operator details, zero prices, costs and quotas, unpublished offers, closed beta off and operation mode `single`. Set your operator information under **Operations → Operator**, registration policy under **Operations → Settings**, and your own prices, budgets and quotas under **Finance → Pricing**. Publish offers only after configuring them. See [Public setup](../PUBLIC-SETUP.md).

The handbook (`docs/handbooks/platform/en/operations.md`, `finance.md`) explains each page.

## Running it

- **Logs:** `journalctl -u academy-admin-api -u academy-admin`.
- **Restart:** `sudo systemctl restart academy-admin-api academy-admin`.
- **Backups:**
  - the schemas `admin` and `platform`: `deploy/update.sh` dumps them before each migration into
    `BACKUP_DIR`. The portal's role can't read `admin`, so a dump as the portal's role leaves it out;
    the database server's own backup of the whole database has all schemas. A backup of the whole
    platform during a maintenance lock is the console's: `sudo academy-maintenance backup <window id>`
    (`update.sh` puts the command in `/usr/local/sbin`; each schema is dumped with the role that owns
    it, ADR 0005). Restore, the restore check's set-up, relay nodes on more servers and the move to new
    servers: the handbook's **Runbooks** page (`docs/handbooks/platform/en/runbooks.md`).
  - `CONFIG_DIR`, above all `ADMIN_DATA_KEY`: the team's authenticator secrets can't be read without
    it. The roles' passwords can be set anew (`install.sh --db-setup` keeps those in `admin.env`); the
    key can't.
  - The operator's tables are in the schema `platform` (above), the console's own in `admin`; what the
    console writes in the portal's schema (the kits, the lab environments, the glossary) is in its backup.

## Moving the data of an old installation (academy-move)

The data of an existing installation (the old all-in-one server, still updated with `deploy/update.sh` in its checkout) moves onto servers installed with `install.sh` with `academy-move` (ADR 0443; `deploy/academy-move` of this repository, installed as `/usr/local/sbin/academy-move` by the console's update). Nothing is lost on the way: every step checks what it got against the old server, and each import can go back.

**The layout it moves from** is that old server's, and its defaults name it:

| What | Default | Set another with |
|---|---|---|
| The portal's settings (its `DATABASE_URL`, `STORAGE_DIR`, `ERASURE_LOG_FILE`, keys) | `/etc/Academy-api.env` | `PORTAL_ENV` |
| The console's settings | `/etc/Academy-admin.env` | `ADMIN_ENV` |
| The website's settings and its assistant's keys | `/etc/Academy-site.env`, `/etc/Academy-site.assistant.json` | `SITE_ENV`, `SITE_ASSISTANT` |
| The checkouts, for the commits that ran | `portal=/srv/Academy-portal admin=/srv/Academy-admin site=/srv/Academy` | `OLD_CHECKOUTS` (`repo=folder`, spaces between them) |
| The units and timers it stops | `Academy-api`, `academy-portal`, `academy-admin-api`, `academy-admin` … and `academy-portals`, `academy-restore-check`, `dnf-automatic` … | `OLD_UNITS`, `OLD_TIMERS` |
| The Git area, the C2PA files | `/srv/academy-git`, `/etc/academy/c2pa` | `GIT_AREA`, `C2PA_DIR` |
| PostgreSQL | its container `academy-postgres-1` (found by the port of `DATABASE_URL`), else on the machine as the user `postgres` | `--container <name>`, `--pg "<prefix>"` |

A server laid out otherwise moves only with these set to its own places, e.g. `sudo PORTAL_ENV=<its API's settings> ADMIN_ENV=/etc/academy/admin/admin.env OLD_CHECKOUTS="portal=<checkout> admin=<checkout>" academy-move export …`; `academy-move verify <folder>` and the folder's `manifest.env` show what it took. A Docker installation of the portal keeps its files in Docker volumes (its `STORAGE_DIR` is a path inside the container): `export` doesn't move those. The imports expect the new layout (`/etc/academy/admin/admin.env`, `/etc/academy/site/site.env`, the runtimes in `/opt/academy/<repo>`: `ADMIN_ENV`, `SITE_ENV`, `RELEASE_ROOT`).

1. Install the new servers empty and completely, as for a new installation: the database server (a provision), the portal, the console and the website, each from its checkout.
2. On the old server, lock a maintenance window in the console. Copy `academy-move` there from the console's checkout (`deploy/academy-move`; the old server has no console) and run `sudo academy-move export --out /var/backups/academy/move-export`. It stops the apps (they stay stopped) and writes:
   - the three schemas with their exact row counts, each sealed on its way to the disk with age for a post-quantum key made for this export (ADR 0032): no plain dump is written;
   - the files with their SHA-256;
   - the keys, encrypted. Their key, and the dumps' age key, is the file `move-export.key` beside the folder, never printed.
   The old server's PostgreSQL runs in a container (`academy-postgres-1`): the export finds it like the old deploy did, by the port of `DATABASE_URL`, and works as its `POSTGRES_USER` (`--container <name>` names another one). It also stops the timers that would write or restart something meanwhile (the organisation portals' check, the certificates' renewal, the restore check, the mail relay, `dnf-automatic`). academy-move needs only bash, coreutils, tar, openssl and age 1.3 or newer (`age-keygen -pq`; the release from github.com/FiloSottile/age where the distribution's is older) there, so copy the one file over (`scp deploy/academy-move root@<old>:/usr/local/sbin/`).
3. Copy the folder to the portal's server. The `.key` file goes there too, by its own way.
4. On the portal's server: `sudo academy-move import-db <folder> --key <file>` (the `.key` file; age 1.3 or newer here too). It opens the dumps into a private folder that goes when it ends, and reaches the database server over the network with its admin access (`DB_ADMIN_USER`, by default `postgres`; the password asked for hidden or read from `DB_ADMIN_PASSWORD_FILE`, only in libpq's environment, kept nowhere), at the address of the portal's `DATABASE_URL` and with its CA (`DATABASE_SSL_CA_FILE`). It needs `max_locks_per_transaction = 1024` there and stops before any change without it. It checks that every role the dumps name exists, stops the apps here (the units that run from `/opt/academy/<repo>`, as `import-web` would: a fresh API that keeps running can deadlock with the restore; should the import fail, it names the `systemctl start` that brings them back), backs up each fresh schema (`pg_dump` sealed with age into `/var/backups/academy/move/db/`), then puts the old one in (its objects dropped except the extensions', the dump restored, one transaction per schema; one that lost a deadlock to another session changed nothing and is tried again, up to three times) and compares the row counts. A failure puts every schema already replaced back from those backups.
5. Still there: `sudo academy-move import-web <folder> --key <file>`. It stops the apps (the units that run from `/opt/academy/<repo>`), takes their releases off the switch, then puts the files (each one checked) and the keys (`KMS_MASTER_KEY`, `JWT_SECRET`, `IDENTITY_PEPPER`, `ADMIN_DATA_KEY`, the website's assistant keys, C2PA) in place. Where the portal's data keys or file key are wrapped by OVHcloud's KMS (`TENANT_KEY_SOURCE`, `FILES_KEY_SOURCE` = `okms`; portal ADR 0618), the export took those settings and the files its access certificate and key (or token) name, and they go to the same paths here, the API's group, mode 0640; an export whose settings name such a file that isn't there stops. The new server must reach the KMS with that access. The shared keys `CONSOLE_KMS_KEY` and `MAIL_SETTINGS_KEY` go into their files in `/etc/academy/keys/` ([The shared keys](#the-shared-keys)): the old server's from its key files, else from its settings (the console's `CONSOLE_KMS_KEY` before the portal's copy); where the old server had none, the new one stays, or `CONSOLE_KMS_KEY` is made. No copy of them stays in a settings file. It needs the console here first (its `deploy/keys.sh`).
6. Update from the checkouts, in the order `import-web` names. Each runs as a first release: the schema is backed up, migrated forward in the locked window that came with the dump, and put back if it doesn't hold.
   1. The portal: `sudo deploy/update.sh`. Its migrations move what the console manages to `CONSOLE_KMS_KEY` (ADR 0442). Its log says `console keys`; with `!! console keys: not moved`, run the command it names.
   2. The console's database part again: `sudo ./install.sh --db-setup` in its checkout. The restored schema brought the old rights of the console's core role and none of its policies; its setup takes the old rights back and makes the new ones.
   3. The console: `sudo deploy/update.sh`.
   4. The website's database part again: `sudo ./install.sh --db-setup` in its checkout (each setup marks its schema with its role file's hash, which the dump doesn't carry: the update waits for it).
   5. The website: `sudo deploy/update.sh`.
7. Check the portal, the console and the website. Then end the window in the console and delete the `.key` file everywhere.

Going back:
- `sudo academy-move undo-web <id>` returns the portal server's files, settings and releases to how they were.
- A fresh schema comes back from its dump in `/var/backups/academy/move/db/` (`age -d -i <the .key file> -o <plain file> <dump>.age`, then `pg_restore` into the emptied schema, as import-db does on a failure). Keep the `.key` file until the move is checked.
- Until the old server is retired, starting its apps again (`systemctl start …`, the command the export printed) brings everything back as it was.

## Uninstall

The portal keeps running; its tables stay as they are.

1. Stop and remove the console:
   ```bash
   sudo systemctl disable --now academy-admin-api academy-admin
   sudo rm /etc/systemd/system/academy-admin-api.service /etc/systemd/system/academy-admin.service
   sudo systemctl daemon-reload
   sudo rm -f /etc/nginx/sites-enabled/admin.<base> /etc/nginx/sites-available/admin.<base> /etc/nginx/conf.d/admin.<base>.conf
   sudo systemctl reload nginx && sudo certbot delete --cert-name admin.<base>
   sudo rm -rf /opt/academy/admin /etc/academy/admin /var/cache/academy/admin
   sudo userdel academy-admin
   ```
2. The schema and the roles, as the database server's admin user (back up the schema first if you
   might want it again):
   ```sql
   drop schema admin cascade;
   drop owned by academy_admin;
   drop role academy_admin;
   drop owned by academy_admin_core;
   drop role academy_admin_core;
   ```
3. Delete `/root/academy-admin-start-passwords.txt` if it is still there, and the backups in
   `/var/backups/academy/admin` when you no longer need them.
