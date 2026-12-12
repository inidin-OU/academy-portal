# Move an installation

Four kinds of move: the data of an old installation onto new servers, the installation onto new host names, the data onto a disk of its own, and a single service onto a machine of its own.

## Onto new servers (academy-move)

`academy-move` moves the data of an existing installation (an old server that runs everything, still updated from its checkout) onto servers installed with the installers (ADR 0443). It is the admin console's: `deploy/academy-move` in the console's checkout, installed as `/usr/local/sbin/academy-move` by the console's update. Every step checks what it got against the old server, and each import can go back. The full steps: the console's install guide, "Moving the data of an old installation" ([The admin console](https://github.com/inidin-OU/academy-admin/blob/main/docs/install.md)), and the console's handbook, **Runbooks → Moving to new servers**.

In short:

1. Install the new servers empty and completely: the database server, the console, the portal and the website, each from its checkout. The database server needs `max_locks_per_transaction = 1024`.
2. On the old server, lock a maintenance window in the console. Copy `academy-move` there and run `sudo academy-move export --out /var/backups/academy/move-export`. It stops the apps and writes the schemas with their row counts (each sealed with age for a post-quantum key of this export: no plain dump), the files with their checksums, and the keys, encrypted with a key file `move-export.key` beside the folder, which also holds the dumps' age key. Both servers need age 1.3 or newer.
3. Copy the folder to the new portal server; carry the `.key` file there by another way.
   With the data keys or the file key in OVHcloud's KMS (`TENANT_KEY_SOURCE` / `FILES_KEY_SOURCE` = `okms`), the export carries those settings and the access certificate's files too; the new server must reach the KMS with that access (ADR 0618).
4. On the new portal server: `sudo academy-move import-db <folder> --key <file>` (the database server's admin password is asked for hidden), then `sudo academy-move import-web <folder> --key <file>`.
5. Update in the order `import-web` names: the portal, the console's `--db-setup`, the console, the website's `--db-setup`, the website.
6. Check everything, end the window, and delete the `.key` file everywhere.

Going back: `sudo academy-move undo-web <id>` returns the new portal server's files and settings; until the old server is retired, starting its apps again brings everything back as it was.

## Onto new host names

When the installation gets new names (for example a new domain), the old names keep answering for good, because certificates, emails, QR codes and Content Credentials carry the old links (ADR 0501).

1. **DNS and CAA** for the new names, pointing at the same servers. Keep the old names' entries.
2. **The portal's settings** (`/etc/Academy-api.env`): the new `PUBLIC_WEB_URL`, `PUBLIC_API_URL`, `CORS_ORIGINS`, `PASSKEY_ORIGINS`, and `PASSKEY_RP_ID`; the old ones as `LEGACY_API_URL`, `PASSKEY_LEGACY_RP_ID` and `HOSTS_MOVED_AT=<day of the move>`.
3. **The portal's deploy settings** (`/etc/academy-portal-deploy.env`): the new base as `ACADEMY_DOMAIN`, and one pair per old name in `ACADEMY_LEGACY_HOSTS="api.old.example.org=api.academy.example.com portal.old.example.org=portal.academy.example.com"`.
4. **The console's deploy settings** (`/etc/academy/admin/deploy.env`): its new `ADMIN_HOST`, and its old name in `ACADEMY_LEGACY_HOSTS`.
5. **Run the updates**: the console, then the portal. They set up the new sites with their certificates. The API's old name keeps serving the API; every other old name sends each request to its new name (301).
6. **The console's `--portal-settings`**, so it knows the portal's new API address.
7. **Outside the servers:** the providers' redirect and webhook addresses (Stripe, the platform's sign-in apps at Google, Microsoft and GitHub, Slack and Teams), and a notice to the organisations: their administrators see the new sign-in address in their admin area, LMS administrators add the new LTI addresses, organisations with the Teams app upload the new app package.

Each setting is described in [Services and modules](../deploy.md#moving-to-new-host-names) and [Configuration](../configuration.md).

## Onto a data disk

An installation without a data folder moves its data onto a disk of its own once:

1. Mount the new disk, e.g. at `/data`.
2. `sudo deploy/data-dir.sh move /data` in the portal's checkout (on a lab node: in the node's checkout). It names the services it stops and asks, copies each folder, checks it, switches it to a bind mount and starts the services again. The old copies stay as `<folder>.before-data-dir`.
3. Check that everything runs, then `sudo academy-data-dir confirm` deletes the old copies. Before that, `sudo academy-data-dir undo` goes back, with what was written since.

`sudo academy-data-dir status` shows where each folder is. Updates never move data; they name a folder that is still on the system disk.

## A service onto a machine of its own

- **LiveKit** from the portal's server to a media server, or a cluster: install the new server, add it as a target in the console, drain the old target ([Media, TURN and relay servers](media-servers.md#a-media-server-of-its-own)).
- **A lab node** to a new machine: install and pair the new node, give it the images, then remove the old one in the console ([Add a lab node](lab-nodes.md)).
- **A relay node** on another server: the console's handbook, **Runbooks → Relay nodes on more servers**.
