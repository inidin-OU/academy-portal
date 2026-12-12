# Update

Every part of an installation updates from its own checkout, by hand, as root. Nothing deploys by itself: no CI job and no key of the Git server reaches a server. You pull; the update scripts never pull and never move the branch. The portal's update doesn't reach the Git server at all, so it never asks for Git credentials; the console's fetches `origin/main` only to compare, and goes on with a warning when it can't.

## The order

1. **The admin console.** It owns the schemas `admin` and `platform` and the shared keys; the portal reads what it set up. If its update says so, run `sudo ./install.sh --db-setup` in its checkout first (the database admin's password is needed then).
2. **The portal**, on each portal server (the first one runs the migrations).
3. **The console again, only when an update asks for it**: `sudo ./install.sh --db-setup` when the portal's update says the operator's tables are still in the portal's schema, or when the console says it needs a newer portal; `sudo ./install.sh --portal-settings` after you changed the portal's addresses or its lab door.
4. **The website**, if you have it.
5. **Lab nodes.** When the node protocol changes (`NODE_PROTOCOL`), the portal goes first anyway: it gives work to nodes from the oldest version it still knows up to its own (sessions with the model bridge only to protocol 2 or later), so update the nodes right after it.
6. **Media and TURN servers**, between live sessions.
7. **Relay nodes on other servers**: copy the relay's new build and restart them (the console's handbook, **Runbooks**).

The order matters for the lab images too: the portal's update writes the image templates into the console's tables. Run before the console's update, it writes nothing, and the console's Lab → Images stays empty until the portal's update runs again.

## The commands

| Part | Update | Back to the version before |
|---|---|---|
| Admin console ([academy-admin](https://github.com/inidin-OU/academy-admin)) | `sudo git -C /srv/Academy-admin pull --ff-only && sudo /srv/Academy-admin/deploy/update.sh` | `sudo /srv/Academy-admin/deploy/update.sh rollback` |
| Portal ([academy-portal](https://github.com/inidin-OU/academy-portal)) | `sudo git -C /srv/Academy-portal pull --ff-only && sudo /srv/Academy-portal/deploy/update.sh` | `sudo /srv/Academy-portal/deploy/update.sh rollback` |
| Portal with Docker | `sudo git -C /srv/Academy-portal pull --ff-only && sudo /srv/Academy-portal/install.sh --update` | `sudo git -C /srv/Academy-portal checkout <earlier commit> && sudo /srv/Academy-portal/install.sh --update --older`, later `git checkout main` again |
| Website | `sudo git -C <checkout> pull --ff-only && sudo <checkout>/deploy/update.sh` | `sudo <checkout>/deploy/update.sh rollback` |
| Lab node ([academy-lab-node](https://github.com/inidin-OU/academy-lab-node)) | `sudo git -C /srv/Academy-lab-node pull --ff-only && sudo /srv/Academy-lab-node/install.sh` | switches back by itself when the new agent doesn't keep running |
| Media or TURN server | `sudo git -C <checkout> pull --ff-only && sudo <checkout>/install.sh --roles rtc` (or `turn`) with the same answers | check out the older commit and run the installer again |

The folders are examples; use your checkouts. One commit of `origin/main` instead of the newest: `sudo <checkout>/deploy/update.sh <commit>`; the checkout goes back to its branch afterwards.

The scripts check the checkout before anything else:

- **local changes** to tracked files stop them: commit or discard them first;
- a checkout **behind `origin/main`** stops them (`git pull first`), except a Docker update given `--older` on purpose;
- **a commit that isn't on `origin/main`** stops them;
- the first line says what is deployed: `Deploying <commit> <subject>`.

## What a portal update does

1. Checks the shared keys in `/etc/academy/keys/` (it stops without them: update the console first). Settings without `IDENTITY_PEPPER` get the value the API derived from `JWT_SECRET` so far, once (ADR 0619).
2. Puts new folders onto the data folder.
3. Waits for a maintenance window, if the console asks for that (below).
4. Builds in the checkout. The running version keeps serving; a failed build changes nothing.
5. Delivers the runtime to `/opt/academy/portal/releases/<commit>`.
6. With pending migrations: dumps every schema of the database (`public`, `platform`, `admin`, `site`), each as the role that owns it, into `/var/backups/academy/portal` (the last five sets stay). A failed dump stops the update before anything changes.
7. Migrates, writes the lab image templates, gives the relay its rights.
8. Switches `current` to the new release, restarts `Academy-api` and `academy-portal`, and checks that they answer.
9. Sets up the services beside the portal again, using the existing Node.js installation: nginx and certificates, LiveKit, the document reader, the malware scanner, the docs site, the relay node and the rest.

If the migration, the switch or the health check fails, it puts the schema `public` back from its dump and the release before back in place. A service beside the portal that fails is reported, but the release stays. The details: [Services and modules](../deploy.md#updating).

**Several portal servers:** update the first one; its migrations run there. Then the others, with the same command.

## Maintenance windows

Work that interrupts the portal runs in a maintenance window. The platform team plans and announces it in the console (**Operations → Maintenance**); at its start the portal locks itself: nobody signs in, background work rests, nothing writes. The steps of a window are in the console's handbook (**Runbooks → A maintenance window's steps**):

1. wait until the portal is quiet;
2. back up: `sudo academy-maintenance backup <window id>`;
3. update as above;
4. test with named test accounts;
5. end the lock, or restore: `sudo academy-maintenance restore <backup id>`.

**Updates only in a window.** Once the console switches on "Portal deploys only in a maintenance window", a portal update outside a locked window changes nothing: it notes the commit as waiting and says `Deploy gate: … waits for the next maintenance window`. Run it again during the next lock. A commit whose subject starts with `Hotfix: ` goes at once. The console and the website update as before.

While a service restarts or is down, nginx shows a static maintenance page on every host.

## Going back

- **The portal:** `sudo deploy/update.sh rollback` switches to the release before and restarts. **The database stays as it is.** It names the newest dump; a rollback across a migration that changed data needs that dump put back by hand, during a locked window. When the release in use moved the console's secrets to its own key, the rollback moves them back first.
- **The console:** `sudo deploy/update.sh rollback` in its checkout. Its schema stays migrated; its dumps are in `/var/backups/academy/admin`.
- **A whole window:** `sudo academy-maintenance restore <backup id>` while the same window is locked. If another commit runs than the backup's, the portal stays stopped and the command says to run the rollback first.
- **Older release folders:** the portal keeps the two releases before the current one; older ones go.

## What updates itself

- **The system's security updates** every day (dnf-automatic or unattended-upgrades). They restart nothing: `dnf needs-restarting -r` or `/var/run/reboot-required` say when a reboot is due. Reboot when it suits you; every service starts again by itself.
- **Node.js** on the portal's server is held at the version pinned in the portal's repository; every update brings it there, and puts the old one back if the services don't come up on the new one.
- **Lab images** are built anew on the nodes every 30 days, so their bases' security fixes arrive.

`AUTO_UPDATES=no` in the answers (or `ACADEMY_AUTO_UPDATES=no` in `/etc/academy-portal-deploy.env`) leaves the system's updates to you.

If an update stops: [Troubleshooting](troubleshooting.md#updating-the-portal).
