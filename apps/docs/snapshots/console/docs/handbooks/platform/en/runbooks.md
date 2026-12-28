---
title: "Runbooks"
area: operations
order: 4
---

The procedures of whoever runs the platform: on the servers (backups, the restore check, relay nodes, moving to new servers) and outside the console's pages (the Content Credentials signer, the DSA). Commands run as root on the server named, in a shell: the console starts nothing on a server, so none of these steps can be checked from its pages beyond what they show afterwards. The console's pages themselves are described under Operations, Watch and Finance; how the platform's outside services fit together is on the page *Platform services*.

## Backups and restore

What an installation has to keep, and how it comes back. The console owns the maintenance backup and its restore (the console's ADR 0005); regular backups are the job of the backup system that runs the servers.

### What to keep

| What | Where | Without it |
|---|---|---|
| The database, every schema: `public` (the portal's), `platform` (the operator's, the console's role owns it), `admin` (the console's own), `site` (the website's, where it runs here) | PostgreSQL, the database of the installation | everything is gone; without `platform` the operator's settings, legal texts, prices, sealed provider keys, beta codes, maintenance windows, platform jobs, lab and relay nodes |
| Uploaded files, videos, generated media | the portal's `STORAGE_DIR` | courses lose their files and videos |
| The Git area's repositories, where it is on | `/srv/academy-git` | learners' and trainers' repositories are gone |
| The erasure log's copy | the portal's `ERASURE_LOG_FILE` | people erased after the backup come back with it |
| The settings of the portal, the console and the website | their settings files | see below |
| The console's `ADMIN_DATA_KEY` | the console's settings (`CONFIG_DIR`) | the team's authenticator secrets can't be read: everyone sets up the second step anew. The databases' passwords can be set again (`install.sh --db-setup`); this key can't |
| The shared keys `CONSOLE_KMS_KEY` and `MAIL_SETTINGS_KEY` | `/etc/academy/keys/` on the console's server (and a root-only copy on every server of the portal or the website without the console) | the platform's sealed secrets and its mail settings can't be opened |

- **`KMS_MASTER_KEY` in the portal's settings and the shared keys in `/etc/academy/keys/` cannot be made again.** Every organisation's data keys, the platform's sealed secrets and its mail settings depend on them. Keep a copy of the portal's settings file and of the keys folder apart from the server and apart from the database backups, readable by as few people as possible. The keys are in no application's settings any more (one source per key).
- **A dump of `public` alone is not a backup of the installation.** Each schema belongs to another role, and the portal's role can't read `platform` or `admin`. Back up the whole database as the database server's administrator (a backup system's dump of the database is that), or one dump per schema with the role that owns it.
- Nothing needs a backup that comes back by itself: Redis, the code, the docs site, nginx's sites, the certificates.
- **Keep no backup longer than 12 months**: the privacy policy and the data processing agreement say so.

### The maintenance backup

During a locked maintenance window ([Maintenance](/maintenance)):

Run on the server where the console is installed (and the portal, where it is on the same server). Both commands refuse unless the window is locked in the database.

- `sudo academy-maintenance backup <window id>` (the **Window id** has a **Copy** button on the page) writes into `/var/backups/academy/maintenance/<time>/`, each schema dumped with the database role that owns it:
  - `database.dump`: the portal's schema `public`, as the portal's role;
  - `platform.dump`: the operator's tables (settings, legal texts, prices, sealed provider keys, beta codes, maintenance windows, platform jobs, lab nodes), as the console's role;
  - `admin.dump`: the console's own tables (team, sessions, log, server probes), as the console's role;
  - `git.tar.gz`: the repositories of the lab and the courses (`/srv/academy-git`);
  - `storage/`: the portal's files, as a snapshot of hard links to the one before, so only what changed takes room;
  - `backup.env`: each dump's SHA-256, the size, and the commits that ran.

  The dumps and the archive are sealed like the stored files. A console installed without the portal has no file key: its dumps are sealed with the console's own key (`CONSOLE_KMS_KEY` in `/etc/academy/keys/`). A dump that can't be sealed is removed and the backup fails; none stays unsealed. `restore` opens both kinds by itself. The newest three backups stay, none older than 12 months. The website's schema `site` isn't part of it.
- `sudo academy-maintenance list` shows the backups on this server.
- `sudo academy-maintenance restore <backup id>` puts a backup back while the same window is locked: first a copy of what it replaces (`before-restore-<time>/` beside the backup), then `platform` and `public`, each in one transaction; if a later one fails, the earlier ones go back from the copy. `admin` comes back only with `--with-admin` (for a new server): the console keeps running during a lock and its log only grows. Afterwards the console is migrated forward to its running release and started; the portal stays stopped when its code isn't the backup's (below).

The page lists each backup with its status (running, done or failed), size, the start of its checksum and when it was restored; reload it after running a command. The portal's `deploy/update.sh maintenance-backup` and `maintenance-restore` hand over to the same command.

### A maintenance window's steps

1. **Wait until the portal is quiet**: under **Is the portal quiet?** the [Maintenance](/maintenance) page counts course factory steps, lab sessions, live sessions marked live and platform jobs under way, and says **Quiet: nothing writes any more. Take the backup now.** once all four are 0.
2. **Back up**: `sudo academy-maintenance backup <window id>` on the server, with the window's id from the console. Reload the page: it lists the backup with its size and checksum.
3. **Change**: update from the checkouts as usual: `sudo git -C <checkout> pull --ff-only && sudo <checkout>/deploy/update.sh` (`update.sh` never pulls by itself; it stops when the checkout is behind `origin/main`).
4. **Test**: an administrator lets named test accounts in on the Maintenance page (**Test accounts**, then **Let these accounts in**); they sign in to the portal while it stays locked for everyone else. If the work takes longer, set a **New planned end**: the maintenance page shows it.
5. **Good**: **End the lock and open the portal**. **Not good**: `sudo academy-maintenance restore <backup id>`. If the portal's code is newer than the backup's schema, the data is restored but the portal stays stopped, and the command says to run `sudo deploy/update.sh rollback` (or `sudo deploy/update.sh <the backup's commit>`) in the portal's checkout. Test again, then end the lock.
6. **After a long or busy lock**: check in Mangopay's dashboard that its hooks are still valid (it marks a hook invalid after 100 failures in a row). The other payment providers send their webhooks again by themselves (the portal's ADR 0284).

The website's schema `site` isn't part of the backup. If the console or the website was updated during the window and must go back too, roll them back from their checkouts (`sudo deploy/update.sh rollback`).

### Bringing a whole installation back

1. Install the console first on the new server (its `install.sh` makes the schemas and the roles), then the portal, both at the commit of the backup or an older one: updates migrate forward, never back.
2. Before the first start, put the old `KMS_MASTER_KEY` and `JWT_SECRET` into the portal's new settings, and the old keys folder back at `/etc/academy/keys/` (root only), in place of the one the console's install made.
3. Put the newest copy of the erasure log's file back at the portal's `ERASURE_LOG_FILE` before the portal starts.
4. Stop the portal, then restore each schema with the role that owns it: `platform` and `admin` as the console's role (its `DATABASE_URL`), then `public` as the portal's. The order matters: the portal's views on `platform` come back with `public`.
5. Put the files back (owned by the portal's user), start the portal and run its update. At its start the portal runs every erasure again that the restored database lacks.

On the same server, a maintenance backup does all of step 4 with `sudo academy-maintenance restore <backup id>`.

## Restore check

The monthly check that the newest backup comes back, on the server where the console is installed: the server brings the newest backup back next to the running Academy (into a throwaway database and folder), compares it, and deletes it again. [Server](/server) shows each result under its tab **Restore checks**, with a protocol to download (counts and yes or no only); a failed check, or none passed for 35 days, opens a ticket. It is **Off** until switched on there with **Check the backups here**, where the **Backup system** is chosen: **Borg with borgmatic**, **Borg**, **restic** or **Own commands**. Off, the installation checks its backups its own way and nothing about backups is reported.

What the check compares: the dump comes back and restores without errors, its newest migration is the running one or older, the portal's tables are there and the main tables have rows, every other schema that runs here (`platform`, `admin`, `site`) is in the backup, sample files of the storage and the Git area are byte for byte the same, the erasure log's copy came back, the backup is at most two days old (only with `RESTORE_BACKUP_TIME_CMD`), and everything brought back is gone again afterwards.

How the server reaches the backups goes in `/etc/academy/restore-check.env` (root only, mode 600); the console never stores a path, a command or a password. The variables per system:

| System | Variables |
|---|---|
| Borg with borgmatic | `BORGMATIC_DUMP_PATH` (the dump in the archive, custom format); optional `BORGMATIC_CONFIG`, `BORGMATIC_REPOSITORY`, `BORGMATIC_BIN` |
| Borg | `BORG_REPO`, `BORG_PASSCOMMAND` (or Borg's other passphrase variables), `BORG_DUMP_PATH`; optional `BORG_ARCHIVE_GLOB`, `BORG_BIN` |
| restic | `RESTIC_REPOSITORY` (or `RESTIC_REPOSITORY_FILE`), `RESTIC_PASSWORD_FILE`, `RESTIC_DUMP_PATH`; optional `RESTIC_DUMP_TAG`, `RESTIC_FILES_TAG`, `RESTIC_SNAPSHOT_HOST`, `RESTIC_BIN`, and what the repository's storage needs (`AWS_*`, `B2_*`, `AZURE_*`, `GOOGLE_*`, `OS_*`, `RCLONE_*`) |
| Own commands | `RESTORE_DB_CMD` (writes the newest dump to `$RESTORE_DUMP`), `RESTORE_FILES_CMD` (brings the paths given below `$RESTORE_TARGET`); optional `RESTORE_BACKUP_TIME_CMD` (when the newest backup was taken; older than two days fails) |

- Write own commands in single quotes: `$RESTORE_DUMP`, `$RESTORE_TARGET` and `"$@"` are filled in when the check runs them, as root with nothing else in their environment.
- The dump must be a `pg_dump` of the whole database in PostgreSQL's custom format (`pg_dump -Fc`, gzip allowed). Plain SQL dumps (also those of `pg_dumpall`) are refused: a plain dump is a script, and running one can't be made safe.
- The dump is restored as the role `academy_restore_check`, which has no right beyond its throwaway database, with a password made for the run; `pg_hba.conf` must let it in from 127.0.0.1 with a password (Debian's default does).
- The console's next update after the file appears enables the timer (`academy-restore-check.timer`: the 3rd of each month at 03:30 UTC, within the hour after). `sudo academy-restore-check` runs a check at once, and is refused while the check is off.

## Relay nodes on more servers

The main server runs one relay node; the portal's update sets it up. More nodes give capacity or a node closer to a region, only on our own providers' servers. How the portal and a node talk is the portal's (its `docs/relay-nodes.md`); here is what the operator does.

1. **Network to the database.** The node reaches the portal's PostgreSQL over the provider's private network only. Allow the node's private address in `pg_hba.conf` for the role `academy_relay` alone, with TLS, and in the firewall for the database's port from that address only.
2. **Node.js** at the platform's version on the node's server, and a copy of the relay's build (`apps/relay/dist/main.js` of the portal's checkout).
3. **A key**: `node main.js keygen` prints the node's `RELAY_NODE_KEY`. It never leaves the node; the node registers its public half itself.
4. **Settings** in `/etc/academy/relay.env` (mode 600, from the portal's `deploy/relay.env.example`): a unique `RELAY_NODE_NAME`, `RELAY_REGION`, `RELAY_PUBLIC_URL` (`wss://…`), the key, `RELAY_DATABASE_URL` for `academy_relay` with `RELAY_DATABASE_SSL_CA_FILE` naming the database server's CA, `RELAY_CAPACITY`.
5. **The unit** `academy-relay` from the portal's `deploy/academy-relay.service`, pointing at the copy; enable and start it.
6. **TLS in front**: nginx with the portal's `deploy/nginx-relay.conf` and a certificate, and the DNS name of `RELAY_PUBLIC_URL` pointing at the server.
7. **Check**: the node's journal says "relay node listening", and it appears under [Live](/live) → Relay nodes with a fresh report.

**Updates**: copy the new `main.js` after a portal update and restart the unit. **Switching a node off**: **Switch off** on its line under Live → Relay nodes takes it out of the choice at once (sessions running go on), then stop the unit.

## Moving to new servers (academy-move)

`academy-move` moves the data of an existing installation (the old all-in-one server) onto servers installed by `install.sh`, in a locked maintenance window. The console's update puts it in `/usr/local/sbin/academy-move`; the old server has no console, so copy `deploy/academy-move` of the console's checkout there.

1. Install the new servers empty and completely first, as for a new installation: the database server, the portal, the console and the website, each from its checkout.
2. On the old server, lock a maintenance window in the console ([Maintenance](/maintenance)), copy `academy-move` there and run `sudo academy-move export --out /var/backups/academy/move-export`. It stops the old apps (they stay stopped) and the timers that would write meanwhile, and writes every schema with its exact row counts (each dump sealed with age for a post-quantum key of this export, never plain), the files with their SHA-256, the Git area, the erasure log and the keys, encrypted. Their key, and the dumps' age key, is the file `move-export.key` beside the folder, never printed: carry it apart and delete it everywhere once the move is checked. Both servers need age 1.3 or newer (`age-keygen -pq`).
3. Anywhere: `academy-move verify <dir>` checks the checksums and the manifest. Copy the folder to the portal's server; the `.key` file goes there by its own way.
4. On the portal's server: `sudo academy-move import-db <dir> --key <file>` opens the dumps with the `.key` file (into a private folder that goes when it ends), stops the apps there, then replaces the fresh schemas with the old ones over the network (as the database server's administrator, by default `postgres`, its password asked for and kept nowhere), each backed up first, sealed, into `/var/backups/academy/move/db/`, and compares the row counts; a failure puts every replaced schema back. It needs `max_locks_per_transaction = 1024` on the database server and stops before any change without it.
5. On the portal's server: `sudo academy-move import-web <dir> --key <file>` stops the apps, puts the files and the keys in (the shared keys into their files in `/etc/academy/keys/`), and names the updates to run.
6. Run them in that order: the portal's `sudo deploy/update.sh`; the console's `sudo ./install.sh --db-setup`, then its `sudo deploy/update.sh`; the website's `sudo ./install.sh --db-setup`, then its `sudo deploy/update.sh`.
7. Check the portal, the console and the website, end the window in the console, and delete the `.key` file everywhere.

Going back: `sudo academy-move undo-web <id>` puts the portal's server back as it was before that import; a fresh schema comes back from its dump in `/var/backups/academy/move/db/`; until the old server is retired, starting its apps again brings everything back as it was. The console's `docs/install.md` has the details.

## Lab nodes and mail

- Lab nodes join through the portal's door by pairing: [Nodes](/lab/nodes) under Lab, tab **Joins**.
- The platform's mail (SMTP or Microsoft 365, the sender, answers to tickets by email) is set under [Mail](/mail). A mail server on the console's machine for answers (MX, port 25, Maildir, the rights of `academy-admin`, a DMARC milter) is a prerequisite you install; the console's `docs/answers-by-email.md` has a Postfix example. An earlier Postfix of the portal is no longer the platform's: stop it, or reuse it as that mail server.

## Content Credentials: the signer

So that AI-made files stay signed with a certificate verifiers trust. Everything is done under [Content Credentials](/content-credentials) (platform admins) and in the account of the key service; nothing needs a shell.

| Thing | Where | Who can reach it |
|---|---|---|
| Signing key (P-256) | the key service, on a hardware security module; it can't be exported | nobody; the server may have it sign, with its access certificate |
| Access to the key service | sealed in the database | the portal's API; the key service's account can revoke it |
| Certificate chain | the database (it is public) | platform admins |
| Time-stamp authority and its key | the database, the key sealed | platform admins |
| Mode (test, production, off) | the database | platform admins |

### First set-up

1. In the key service, make a key: elliptic curve P-256, sign and verify, not exportable. Make an access certificate for the server that may only read this key's public part and sign with it.
2. In the console, choose the key service, enter its address, ids and access, and save in mode **Test**.
3. **Make a test certificate** (tab **Certificate**). A minute later the tab **Status** says the portal signs. Under **Self-test**, **Make and check test files**: each file should read **signed and valid, signer not on the C2PA trust list (as with a test certificate)**, without "(they don't say AI)".
4. **Make the request** with the names exactly as the certification authority and C2PA have them, and hand it to the authority.
5. Put the returned chain in; the page says whether it fits the key.
6. Enter the authority's time-stamp address and switch to **Production**. From then on nothing AI-made leaves unsigned.

A certificate for a listed product is issued only after C2PA's notice of conformance; until then the server stays in test mode.

### Every year

Start 45 days before the certificate ends (the console warns from then on).

1. Make a **new key** in the key service; never reuse the old one.
2. Change the key id in the console and save. Until the new chain is in, switch to **Test** with a test certificate, or do steps 3 and 4 on a quiet day: in production without a chain nothing AI-made is handed out.
3. Make the request, put the chain in, switch back to **Production**.
4. Run the **Self-test** and check one of its files in a verifier.
5. When the old certificate has ended, delete the old key. Files signed with it stay valid through their time-stamp.

Renew the access certificate to the key service the same way when the form shows its end: make a new one, enter it, save, then revoke the old one.

### When the key or the access may be in the wrong hands

1. **Revoke the access** in the key service at once. The server stops signing and, in production, stops handing out new AI-made files.
2. Read the key service's log: what was signed, from where, since when.
3. If anything was signed that the platform didn't make, or it can't be ruled out: have the authority **revoke the certificate** and **tell C2PA within 72 hours**.
4. Make a new key and a new access, and go through "Every year" from step 2.
5. Write down what happened, with times, for the security record.

### What the conformance programme expects

- Tell C2PA before a change to what was applied for (kinds of file, the key's place, the specification's version, how the product is run). Such a change raises the portal's `CONTENT_CREDENTIALS_PRODUCT_VERSION`, which every manifest carries: run the **Self-test** in test mode, put its files through C2PA's conformance tool and send C2PA what changed before it goes live.
- A security incident touching the signer: within 72 hours, as above. Changes C2PA prescribes: within 90 days of their notice.
- Keep the records: the console's log, the key service's log and the incident notes.

## DSA procedures

What the operator does under the Digital Services Act (Regulation (EU) 2022/2065) and the platform-to-business Regulation (EU) 2019/1150, and where the console helps. Written for one person, whoever runs the platform's team; name a deputy in the team once there is one. This is a way of working, not legal advice. A micro or small enterprise (Art. 19 DSA) has no transparency report, internal complaint-handling system or out-of-court settlement to run.

### Contact point (Art. 11, 12)

- The website's page **Contact point (DSA)** names one address for authorities and for users, the languages accepted and how to report illegal content by email.
- The address is the **Contact point under the DSA** under [Operator](/operator) → Company, else the company's email. Use an address that reaches the person on duty quickly.

### Reports of illegal content (Art. 16)

- Signed-in people report at the content in the portal; everyone else writes to the contact point. A report needs where the content is, why it is illegal, the reporter's name and email (not for child sexual abuse material) and a statement of good faith.
- Enter each emailed report under [Content moderation](/moderation); from there it runs like a report from the portal. A person decides every report; nothing is removed automatically.

### Orders from authorities (Art. 9, 10)

Under [Authority orders](/dsa/orders) (platform admins; every view and change states why):

1. **Record it at once**: when it came, the authority and its member state, the legal basis, the kind (Art. 9: act against content; Art. 10: provide information), the items and the deadline.
2. **Check it**: legal basis and reasons, territory, exact items, how to appeal, a competent authority. If something is unclear or can't be done, answer the authority without undue delay and say why.
3. **Act on it**: remove or disable the content, or collect the information asked for and nothing beyond it. Note what was done and when.
4. **Answer the authority** to the address the order gives; note the answer and the date.
5. **Tell the person concerned** what the order is, its territory and how to appeal, at the latest when the action takes effect, unless the order says not to for a time. Note when, or why not.

### A threat to life or safety (Art. 18)

When something on the platform gives rise to a suspicion of a criminal offence that threatens someone's life or safety:

1. **Inform at once** the law enforcement or judicial authorities of the member state concerned (where it happens, where the suspect or the victim lives; unclear: the provider's member state, or Europol, or both).
2. **Give all information available** (what, where, when, the accounts, what makes the threat concrete). Keep the content and the account's data; don't tell the suspect.
3. **Record it** under Authority orders as the kind **Notification under Art. 18**: which authority, when, how, its reference.
4. **Act on the content** where needed to protect people, and agree with the authority on telling the person concerned.

### User numbers (Art. 24(3))

On request of the Digital Services Coordinator or the Commission, give the average monthly active recipients in the EU over the last six months: [User numbers (DSA)](/dsa/recipients) shows the months, the average and the method, and exports a CSV.

### Changes of the marketplace's terms (P2B Art. 3)

While the marketplace is on, a change of its terms (sale model, commission, fees, holding period, payout interval, refunds, disputes) takes effect 15 days after the mail to the organisations it affects: [Marketplace](/finance/marketplace) shows open changes and can withdraw one before it takes effect.
