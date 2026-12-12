# Backups and restore

What an installation keeps where, which keys you must save, and what the updates back up by themselves. Academy makes no regular backups of its own: that is the job of whoever runs the servers, with a backup system of their choice. The maintenance backup, the restore of a whole installation and the monthly restore check are the admin console's: its handbook, **Runbooks → Backups and restore** and **Restore check** ([Administer the server](/en/administer/)).

## What to keep

| What | Native installation | Docker | Without it |
|---|---|---|---|
| The database, **all its schemas** (`public`: the portal's; `platform`: the operator's, owned by the admin console; `admin`: the console's own; `site`: the website's, where it runs here) | PostgreSQL, database `academy` | volume `pgdata18` (PostgreSQL 18; before ADR 0622 `pgdata`) | everything is gone; without `platform` the operator's settings, legal texts, prices, sealed provider keys, beta codes, maintenance windows, platform jobs, lab and relay nodes |
| Uploaded files, videos, generated media | `/var/lib/academy/storage` (`STORAGE_DIR`) | volume `storage` | courses lose their files and videos |
| The settings of the portal | `/etc/Academy-api.env`, `/etc/academy-portal-deploy.env`, `/etc/academy/portal/` | `deploy/docker/api.env` and `deploy/docker/.env` | see [the keys](#keys-you-must-save) |
| The shared keys | `/etc/academy/keys/` | in `deploy/docker/api.env` | see [the keys](#keys-you-must-save) |
| The console's settings | `/etc/academy/admin/` | the console's `docker/admin.env` | its team's authenticator secrets can't be read |
| The Git area's repositories, when it is on | `/srv/academy-git` | – | learners' and trainers' repositories are gone |
| The erasure log's copy (ADR 0316) | `/var/lib/academy/erasure-log/erasures.jsonl` (`ERASURE_LOG_FILE`) | volume `erasure-log` | people erased after the backup come back with it |
| The private addresses and the answers | `/etc/academy/roles.env`, `/etc/academy/answers.env` | – | the firewall and the next installer's defaults must be entered again |

With a data folder (`DATA_DIR`), the folders above live on that disk through bind mounts: make sure your backup system includes it.

**A dump of `public` alone is not a backup of the installation.** The operator's tables (`platform`) and the console's own (`admin`) are in the same database but belong to the console's database role, which the portal's role can't read (ADR 0449). Back up the whole database as the database server's administrator (a backup system's dump of the database is that), or one dump per schema with the role that owns it. The restore check fails a dump that lacks a schema.

What needs no backup: Redis (queues, rate limits and live events; it fills again), the code (it comes from Git), the docs site and the nginx sites (the next update makes them again), the certificates (certbot gets new ones).

**Keep no backup longer than 12 months**: the privacy policy and the data processing agreement say so.

## Keys you must save

Some secrets can't be made again: without them, what they sealed can't be opened. Keep a copy of each **apart from the server and apart from the database backups**, readable by as few people as possible. Never paste their values into tickets, chats or documents.

| Key | Where it is | Without it |
|---|---|---|
| `KMS_MASTER_KEY` | the portal's settings, `/etc/Academy-api.env` | every organisation's data keys are sealed with it: AI conversations, mentoring notes, stored keys can't be read. **It can't be made again.** An organisation that brings its own key service (BYOK) needs that service as well. |
| `CONSOLE_KMS_KEY` | `/etc/academy/keys/console-kms-key.env`, made by the console | the platform's sealed provider keys, the Slack app's secrets, the proxies and platform messages can't be opened |
| `MAIL_SETTINGS_KEY` | `/etc/academy/keys/mail-settings-key.env`, made by the console | the platform's mail secrets can't be opened: no mail goes out until the mail settings are entered again |
| `ADMIN_DATA_KEY` | the console's settings, `/etc/academy/admin/admin.env` | the console team's authenticator secrets can't be read |
| `JWT_SECRET`, `IDENTITY_PEPPER` | the portal's settings | `JWT_SECRET` is the root of the session key and the signed links' keys (ADR 0619). It can be replaced: everyone signs in again, open links end, and the unsubscribe links of emails already sent stop working. `IDENTITY_PEPPER` can't: the sign-in directory's email hashes need it. Keep both with the settings; a move of the installation carries them over. |
| The database roles' passwords | `/etc/academy/portal/db-roles.env` (portal), `/etc/academy/admin/admin.env` (console) | the setups keep them; keep them with the settings |
| The lab CA's key | `/etc/academy/lab-ca/` on the portal's server | the next update makes a new lab CA, and every lab node, which trusts only the old one, has to pair again |
| LiveKit's key and secret | `/etc/academy/livekit.yaml` (beside the portal), `/etc/academy/livekit-keys` (a media server of its own) | new ones have to go into the console's RTC targets; a cluster's servers share them |
| The TURN server's secret | `/etc/academy/turn-secret` | a new one has to go into the console's TURN target |
| The relay node's key | `RELAY_NODE_KEY` in `/etc/academy/relay.env` | the platform knows the node by it |
| OpenBao's data and unseal key, only with `KMS=openbao` | `/var/lib/academy-openbao`, `/etc/academy/openbao/unseal.key` | what the KMS holds is gone |

A lab node needs no backup: a node that is lost is removed in the console, and a new one pairs.

## The backups the updates make

These are for going back after one update, not a backup of the installation.

- **The portal's update** (native, into `APP_DIR`): with pending migrations, one dump per schema the database has (`public`, `platform`, `admin`, `site`), each taken as the role that owns it and sealed like the stored files, into `/var/backups/academy/portal` (`BACKUP_DIR`; `<time>-<commit>.dump` for `public`, `<time>-<commit>.<schema>.dump` for the others). The last five sets stay. A failed dump, or a schema whose owner's settings aren't on this server, stops the update before anything changes; `BACKUP_SKIP_SCHEMAS` in `/etc/academy-portal-deploy.env` goes on without a schema whose owner runs elsewhere and backs it up there: `"site"` for the website, `"platform admin"` for the admin console (the installer writes that when the console's settings aren't on the portal's server; a copy of them named in `BACKUP_ADMIN_ENV` dumps them here instead). A skipped schema whose owner's settings are on the server after all, such as a console installed there later, is dumped like the others. A failed update puts `public` back from its dump by itself.
- **The console's update**: a dump of the schemas `admin` and `platform` before each migration, sealed on the way with the console's own key (`CONSOLE_KMS_KEY`), into `/var/backups/academy/admin` (the last five stay). The console's `docs/install.md` says how to open one.
- **An installation that runs from its checkout** (from before `APP_DIR`): a migration that deletes data names its tables in its header (`-- backup before: <table> …`, ADR 0233); those tables are dumped to `/var/backups/academy` (`ACADEMY_BACKUP_DIR`) before it runs, and dumps older than 12 months go. `pg_dump` writes into a pipe to `dump-seal-cli.js`, which seals the dump like the stored files (ADR 0448): nothing unsealed reaches the disk, and a failed dump or seal stops the deploy before the migration. Only where nothing is sealed yet (the one update that brings the file keys) the dump is written as it is, root only, and the deploy says so. To open a sealed one, in `apps/api` of the checkout: `sudo node --env-file=/etc/Academy-api.env --env-file=/etc/academy/keys/console-kms-key.env --env-file=/etc/academy/keys/mail-settings-key.env dist/storage/dump-seal-cli.js open /var/backups/academy <file name> <out file>`, then `pg_restore` the out file (root only; delete it afterwards).

## The maintenance backup

During a locked maintenance window (ADR 0284) the console's command takes the whole platform (ADR 0458, the console's ADR 0005):

- `sudo academy-maintenance backup <window id>`: `public` with the portal's role, `platform` and `admin` with the console's, the repositories and the files, each dump sealed, into `/var/backups/academy/maintenance`. The newest three stay, none older than 12 months. The website's schema `site` isn't part of it.
- `sudo academy-maintenance list`: the backups on this server.
- `sudo academy-maintenance restore <backup id>`, only while the same window is locked: first a copy of what it replaces (`before-restore-<time>/`), then the erasure log brought up to date, then `platform` and `public`, each in one transaction; if one fails, the earlier ones go back from the copy. `admin` comes back only with `--with-admin` (a new server).

The portal's `deploy/update.sh "maintenance-backup <id>"` and `"maintenance-restore <id>"` hand over to the same command.

## Restoring a whole installation

The console's handbook has the steps (**Runbooks → Bringing a whole installation back**). In short:

1. Install the console on the new server, then the portal, both at the commit of the backup or an older one: updates migrate forward, never back.
2. Before the portal's first start, put the old `KMS_MASTER_KEY` and `JWT_SECRET` into its new settings, and the old `/etc/academy/keys/` back in place (root only) of the one the console's install made.
3. Put the newest copy of the erasure log's file back at `ERASURE_LOG_FILE` before the portal starts.
4. Stop the portal and restore each schema with the role that owns it: `platform` and `admin` as the console's role, then `public` as the portal's.
5. Put the files back (owned by `academy-api`), start the portal and run its update.

**The monthly restore check** brings the newest backup of your backup system back beside the running installation and compares it. It is off until it is switched on in the console (**Watch → Server → Restore checks**) and `/etc/academy/restore-check.env` says how to reach the backups; the console's handbook has the variables for borgmatic, Borg, restic or your own commands. `sudo deploy/update.sh restore-check` in the portal's runtime folder hands over to the console's `academy-restore-check`.

## Erasures and backups

A backup still holds the people erased after it was taken. The portal writes every erasure (ids and the time, nothing else) to its erasure log, in the database and in the file above, which the API keeps up to date (at every erasure and every ten minutes) and never shortens; entries older than 13 months go. When the API's background work starts, it runs again every erasure the file knows and the database doesn't: a restored person is erased again, with their files, a restored account deleted again, and a restored organisation erased again with its accounting records kept in the archive (ADR 0330; no mails go out again). Failures stay in the file, are tried again every few minutes, and open one ticket per erasure for the platform's team; the admin console shows where each stands under Data protection → Stuck deletions (the table `erasure_replays`, ids and codes only), and **Retry now** there sets them due at once.

So keep the file apart from the database and the files, and bring the newest copy you have when you restore: put it back at `ERASURE_LOG_FILE` (owned by `academy-api`, mode 600) before the portal's first start. If the old database still answers, bring the file up to date from it first: `node --env-file=/etc/Academy-api.env dist/compliance/erasure-log-cli.js save` in `apps/api` of the portal's runtime (`status` and `replay` show and run what is missing).
