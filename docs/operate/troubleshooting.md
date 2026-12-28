# Troubleshooting

What you see, why, and what to do. The messages are the ones the installers and update scripts print; a part in `…` differs on your server. Lines starting with `!!` are failures or warnings. Where a message says "(above)", the cause is in the lines before it.

First steps for any problem:

- **Read the whole output** of the installer or update: the first `!!` line usually names the cause.
- **Look at the service's log:** `journalctl -u <service> -n 100` (the services: [Monitoring and logs](monitoring.md#the-services)).
- **Look in the console first:** Logs → Errors and events has every server's warnings and errors in one place, grouped by kind, with their request ids; a request's id (the header `X-Request-Id`, also on a person's error page) opens everything it left, and its lines from every server ([Monitoring and logs](monitoring.md#logs)).
- **Run the checks only:** `sudo ./install.sh --check` checks a machine without changing anything.
- **Is it the firewall?** `sudo academy-network check` shows the rules; `sudo academy-network off` takes them away for a test.

## Installing the portal

| What you see | Why | What to do |
|---|---|---|
| `no CONSOLE_KMS_KEY and MAIL_SETTINGS_KEY in /etc/academy/keys: install or update the admin console first (it makes them); …` | The admin console isn't installed on this machine, or is too old. | Install or update the console first. On a portal server without the console, copy `/etc/academy/keys/` from the console's server, root only, at the same path. |
| `the database academy isn't on …: install the admin console first (its install.sh makes the database), then the portal` | The console makes the database. | Install the console first. |
| `the admin console's schema platform and its roles aren't in academy: install (or update) the admin console first, with its install.sh --db-setup, then the portal` | The console is missing or older than the portal needs. | Update the console, run its `sudo ./install.sh --db-setup`, then the portal's installer again. |
| `the database server doesn't let postgres in (address, port, password, TLS: DB_SSLMODE=…)` | Wrong admin password, address or TLS mode, or the database server's `pg_hba.conf` doesn't let this machine in. | Check the answers and the database server's access rules; run `sudo ./install.sh --db-setup` again. |
| `SSL error: ssl/tls alert handshake failure`, then `the database server doesn't let postgres in` | The database server allows only the post-quantum key exchange, and this machine's `psql` doesn't offer it (AlmaLinux, Rocky or RHEL 9, Debian 12, Ubuntu 24.04). | Set `ssl_groups = 'X25519MLKEM768:X25519'` on the database server: see [The database server](database.md). |
| `database: …:5432 can't be reached (its firewall must let this machine in)` or `redis: …:6380 can't be reached` | The database server's firewall, or a wrong address. | Open 5432 and 6380 on the database server to this machine's private address. |
| `Redis on …:6380 doesn't answer over TLS (REDIS_PASSWORD, REDIS_CA_FILE?)` | Wrong password, Redis without TLS on that port, or a CA this machine doesn't trust. | Check `REDIS_PASSWORD`, `REDIS_TLS` and `REDIS_CA_FILE`. |
| `DB_ADMIN_PASSWORD isn't taken: it is asked for hidden, or read from DB_ADMIN_PASSWORD_FILE …` | The admin password was put into the answers. | Remove it there. Run in a terminal, or name a root-only file: `sudo DB_ADMIN_PASSWORD_FILE=/root/db-admin ./install.sh --answers …`, and delete the file afterwards. |
| `no admin password: run this in a terminal (asked for hidden), or give DB_ADMIN_PASSWORD_FILE` | An unattended run without the password file. | As above. |
| `!! max_locks_per_transaction is … on …: a data move (academy-move import-db) needs 1024 (…)` | The database server's setting is too low. A warning, not a stop. | On the database server: `alter system set max_locks_per_transaction = 1024`, then restart PostgreSQL. |
| `memory: … MB; a portal server needs at least 4 GB (8 GB with the code lab or the document reader)` | The machine is too small. | A bigger machine. See [Plan the servers](planning.md#sizes). |
| `disk: … GB free in …; at least 20 GB are needed (more for videos and the database)` | Too little free disk. | A bigger disk, or a data disk answered as `DATA_DIR`. |
| `data folder: /data doesn't exist; mount the data disk there first` | `DATA_DIR` names a folder that isn't there. | Mount the disk first, or answer `none`. |
| `port 80 is in use: …` | Something other than nginx listens on 80 or 443. | Stop it; an nginx that runs already is fine. |
| `DNS: portal.academy.example.com has no address; point it at this server` | The name has no DNS entry yet. | Add it and wait until `getent hosts <name>` answers. |
| `DNS: … points at …, not at an address of this server (…); certificates need it (set PUBLIC_IP when the server is behind NAT)` | The name points elsewhere, or the server is behind NAT. | Fix the DNS entry, or give `PUBLIC_IP` in the answers. |
| `outgoing: registry.npmjs.org on port 443 can't be reached` (or Let's Encrypt) | A firewall or proxy in front of the server blocks it. | Let the [outgoing connections](planning.md#outgoing-connections) through. |
| `native installation on …: supported are AlmaLinux/Rocky/RHEL 9 and 10, Debian 12 and 13 and Ubuntu 24.04 (or use INSTALL_MODE=docker)` | Another system. | Use a supported one, or Docker. |
| `checkout: … is no git checkout with a commit (git clone the portal's repository, then run its install.sh)` | The installer runs from a copy, not a clone. | Clone the repository and run its `install.sh`. |
| `/etc/Academy-api.env exists: the portal is installed already. Updates: …` | The portal is installed; the installer never overwrites it. | Update instead: [Update](updates.md). |
| `an earlier installation with Docker stopped before it finished. Start it over: …` | A Docker installation stopped half-way. | Run the commands the message names, then the installer again. |
| `the database setup failed (above); run it alone again: sudo ./install.sh --db-setup --answers …` | A step on the database server failed. | Read the lines above, fix it, run `--db-setup` alone, then the installer again. |
| `the first update didn't go through (above). Fix it and run: sudo deploy/update.sh` | The first build, migration or start failed. | Read the lines above (see [Updating the portal](#updating-the-portal)), fix it, run `sudo deploy/update.sh` in the checkout. |
| `!! no academy-network in /usr/local/sbin: install the admin console first (it puts the firewall tool there)` | The console's update didn't run on this machine. | Install or update the console. |
| `!! the beta mode could not be switched on: switch it on in the admin console before you give out the portal's address` | The installer couldn't write the setting. | Switch the beta mode on in the console. |
| `lab nodes install from their own repository (https://github.com/inidin-OU/academy-lab-node, ADR 0497): clone it on the node and run its install.sh` | The role `lab` was asked of the portal's installer. | Use the lab node repository: [Add a lab node](lab-nodes.md). |
| `!! EPEL could not be installed (above): …` | AlmaLinux and Rocky have `epel-release` in their own repositories; on RHEL it comes from `https://dl.fedoraproject.org/pub/epel/` (`deploy/epel.sh`), which the server must reach. | Read the lines above; on RHEL check the connection to dl.fedoraproject.org, or install EPEL by hand as its guide says, then run the installer again. |
| `Redis on … doesn't answer (REDIS_PASSWORD, REDIS_CA_FILE?)`, or `neither redis-cli nor valkey-cli is installed` | The installer asks Redis with `redis-cli`, or with `valkey-cli` where the system has Valkey (RHEL 10). | Check the password, TLS and the CA file; on RHEL 10 `dnf install valkey`. |
| `!! ffmpeg is missing (videos aren't processed): install it, e.g. from RPM Fusion` | RHEL-like system without EPEL's ffmpeg. | Install ffmpeg, then run the update. |
| `!! the running kernel has no br_netfilter (kernel-modules-extra): reboot into the newest kernel and run sudo …/deploy/update.sh` | RHEL 10 without the kernel's extra modules for Docker. | Reboot into the newest kernel, then run the update. |
| `the Node.js download doesn't match the SHA-256 pinned in deploy/node-release.env` | A broken download, or a proxy that changes files. | Run again; check the proxy. |

## Updating the portal

| What you see | Why | What to do |
|---|---|---|
| `this checkout is … commits behind origin/main: git pull first` | You fetched but didn't merge. | `sudo git -C <checkout> pull --ff-only`, then the update. |
| `HEAD isn't on origin/main` or `… isn't on origin/main` | The checkout or the commit given has commits that aren't on `main`. | Check out `main` and pull, or give a commit of `origin/main`. |
| `local changes in …; commit or discard them first` | Tracked files were changed in the checkout. | `git -C <checkout> status`; discard them (`git checkout -- <file>`) unless you need them. |
| `!! no origin/main in this checkout to compare with: deploying the checkout as it is` | A checkout without a remote branch. | Fine for a test; on a real server clone from the repository. |
| `another deploy is running` | An update runs already, in another session. | Wait for it. The lock ends with its process, so none is left behind. |
| `nothing new to build: … is what this checkout has; a newer version comes with sudo git -C … pull --ff-only first` | You ran the update without pulling. | Pull first. |
| `… is a runtime in APP_DIR: deploy from the checkout (…)` | The update was started from `/opt/academy/portal/current`. | Run it from the checkout, e.g. `/srv/Academy-portal/deploy/update.sh`. |
| `a copy of a shared key differs from its file in /etc/academy/keys (above): …` | An older installation kept a copy of a key in a settings file, and it differs from the console's file. One of them opens what was sealed. | Find out with the console's key tool which one is right, keep it in its file, remove the other line, run the update again. |
| `pnpm not found (corepack enable, or npm install -g pnpm@…)` | corepack isn't set up. | `sudo corepack enable`, then the update. |
| `pnpm install failed: … keeps running` or `the build failed: … keeps running` | A dependency or the build failed; nothing changed. | Read the lines above. A full disk or too little memory is the usual cause. |
| `Deploy gate: … waits for the next maintenance window` | The console allows portal updates only in a locked window. | Run the update again during the next lock, or use a `Hotfix: ` commit. |
| `!! the schema site is in the database, but its owner's settings aren't on this server (…): not migrating` | The website's schema exists, but the website runs on another machine. | Copy the website's settings here and name them in `BACKUP_SITE_ENV`, or set `BACKUP_SKIP_SCHEMAS="site"` in `/etc/academy-portal-deploy.env` if the website backs itself up. |
| `!! the schema platform is in the database, but its owner's settings aren't on this server (…): not migrating` (or `admin`) | The admin console runs on another machine, and the installation is older than the installer's question about it (`BACKUP_CONSOLE`). | Set `BACKUP_SKIP_SCHEMAS="platform admin"` in `/etc/academy-portal-deploy.env` (the console backs its schemas up on its own server), or copy the console's `admin.env` here, root only, and name it in `BACKUP_ADMIN_ENV`. With `site` too: `BACKUP_SKIP_SCHEMAS="platform admin site"`. |
| `!! the backup of the schema … failed: not migrating` | `pg_dump` failed: disk full, or a client older than PostgreSQL 18. | `df -h /var/backups`; `pg_dump --version` must be 18. |
| `no answer from http://127.0.0.1:4000/readyz or http://127.0.0.1:3001/ after 60 s`, then `Not healthy: going back to …` | The new release doesn't start. The update puts the database and the release before back. | `journalctl -u Academy-api -n 200`: a missing setting or a refused start names its cause there. |
| `the update to … failed; … runs again` | The update went back by itself. | Read the lines above for the cause. |
| `!! … doesn't answer either: journalctl -u …` | Neither the new release nor the one before starts. | Read the journal; the cause is usually outside the release (database, Redis, disk, a settings file). |
| `… runs but isn't healthy: ACADEMY_FORCE=1 delivers it again` | The running release doesn't answer. | Look at the journal first; then `sudo ACADEMY_FORCE=1 deploy/update.sh`. |
| `!! the operator's tables are still in the portal's schema: run sudo ./install.sh --db-setup in the admin console's checkout now (…)` | An installation from before the console owned them. | Do that now, in the console's checkout. |
| `!! /etc/Academy-api.env still sets …: this version no longer reads them. …` | Settings that moved to the console are still in the portal's file. | On the console's server, `sudo ./install.sh --portal-settings`; check them in the console; then remove the lines here. |
| `!! lab templates or catalogue: not written (above); the console shows no lab images until this update runs again after the console's` | The portal was updated before the console. | Update the console, then the portal again. |
| `!! deploy/db/grants.sql didn't apply: the relay and the fleet agent may lack rights` | The rights for the relay couldn't be set. | Read the lines above; run the update again. |
| `!! the services don't come up on Node …: back to …`, then `Node … runs, not the release's pin (above)` | The services didn't start on the new Node.js; the old one is back. | Read the journal; the release keeps running on the old Node. |
| `!! academy-network is version …, the portal needs 3: update the admin console first (sudo deploy/update.sh there)` | The firewall tool is too old for the lab door and the relay. | Update the console. |
| `no release before … is left in …/releases` | A rollback with no older release kept. | Deploy the older commit instead: `sudo deploy/update.sh <commit>`. |
| `the console's secrets could not be moved back to the master key: not going back (…)` | A rollback across the console's key change failed. | Run the command it names by hand, read its output, then the rollback again. |
| `no /usr/local/sbin/academy-maintenance: the console puts it there (its deploy/update.sh): update the console first` | The console's update didn't run on this machine. | Update the console. |
| `!! the data folder couldn't take every folder (above; sudo deploy/data-dir.sh status)` | A folder couldn't be put onto the data disk. | `sudo deploy/data-dir.sh status`. |

## The services beside the portal

These are reported, but the release stays.

| What you see | Why | What to do |
|---|---|---|
| `!! certbot could not get a certificate for … (DNS, port 80?): see /var/log/letsencrypt` | The name doesn't point here, port 80 is closed, or Let's Encrypt's rate limit. | Fix DNS or the firewall; the next update tries again. |
| `!! nginx rejected the … site; removed it again. …` | A site of yours conflicts with it. | `sudo nginx -t` names the conflict. |
| `content host not set up: content.… has no DNS entry yet …`, `docs site not served: docs.… has no DNS entry yet` | The name has no DNS entry. | Add it; the next update sets the site up. |
| `!! https://docs…/en/ answered …: the portal doesn't link the docs site yet` | The docs site doesn't answer over HTTPS yet. | Check its certificate; the next update tries again. |
| `ClamAV not installed: its signatures need about 1.5 GB of memory beside the rest (…)`, and uploads fail with `scanner_missing` | Less than about 6 GB of memory. In production the API refuses uploads without a scanner. | More memory, or a clamd on another host in `CLAMD_SOCKET` (`tcp://host:3310`). |
| `!! ClamAV could not be set up: …` | ClamAV's installation or test failed. | `journalctl -u clamd@scan` (on Debian `-u clamav-daemon`). |
| `Docling not installed: it needs about 4 GB of memory (…)`, or `!! Docling could not be installed or started: …` | Too little memory, or the reader failed. | `journalctl -u docling`. Knowledge sources take only Markdown meanwhile. |
| `!! Content Credentials could not be set up: AI media carry only the IPTC label` | The signer's library or container couldn't be set up. | Read the lines above; on AlmaLinux 9 the signer runs in a container: `journalctl -u academy-c2pa`. |
| `!! Git area off: docker has no gVisor runtime (runsc)` | gVisor isn't installed (no Docker, or its download failed). | Read the lines above; the next update tries again. |
| `!! no certificate for *.preview… yet: run sudo …/deploy/update.sh preview-certificate …` | The previews' wildcard certificate isn't there yet. | Run that command (in the portal's runtime, `/opt/academy/portal/current`) and add the TXT record it shows. |
| `!! the certificate for *.… ends within 21 days …` | The previews' manual wildcard certificate runs out. | Run `preview-certificate` again (about every 60 days). |
| `!! ACADEMY_LAB_DOOR_ADDR (this server's private address) is missing or no IPv4 address: no door for lab nodes` | The deploy settings lack the door's address. | Add `ACADEMY_LAB_DOOR_ADDR=<private IPv4>` to `/etc/academy-portal-deploy.env`, run the update. |
| `!! academy-api can't read …, write … or reach …: the API stays as it is` | File rights changed by hand. | Give the folder back to `academy-api` (`chown -R academy-api:academy-api /var/lib/academy/storage`). |
| `!! database role: … is the database's own superuser; give the API a role of its own (…)` | An old installation runs the API as the database's superuser. | `sudo ./install.sh --db-setup` makes the portal's own role; name it in `DATABASE_URL`. |

## Live sessions: media and relay

| What you see | Why | What to do |
|---|---|---|
| A live session connects but nobody hears or sees anyone | LiveKit's media ports are closed. | On the LiveKit server: the role `rtc` in `/etc/academy/roles.env`, then `academy-network check`, `apply`, `confirm`. Open the same ports in any firewall of your provider. |
| `!! network: LiveKit runs here, but academy-network … doesn't know its ports yet: update the admin console first …` | The firewall tool is too old for the role `rtc`. | Update the console, then the portal again. |
| `!! https://rtc… doesn't answer: LIVEKIT_URL is off, live sessions run peer to peer until it does` | No DNS, no certificate, or LiveKit doesn't run. | `curl https://rtc.academy.example.com`, `journalctl -u livekit`. |
| `!! LiveKit could not be installed or started: …` | The download or start failed. | `journalctl -u livekit`; the next update tries again. |
| `LiveKit is set up here (/etc/academy/livekit.yaml): its TURN takes 3478 too; a TURN server goes on a machine of its own` | `--roles turn` on a server with LiveKit. | Use another machine for the TURN server. |
| `certbot could not get a certificate for … (does its DNS name point here, is port 80 open?)` | On a media or TURN server: DNS or port 80. | Fix it, run the installer again. |
| `coturn doesn't answer on 3478 and 5349: journalctl -u coturn` | coturn didn't start. | Read its journal. |
| `RTC_REDIS_ADDRESS is the platform's Redis (…): give the media cluster a Redis of its own` | A media cluster must not share the platform's Redis. | Give it a Redis of its own. |
| The conversation mode goes turn by turn, no live modes are offered | No healthy relay node. | `journalctl -u academy-relay` should say "relay node listening"; the console's Live → Relay nodes shows its last report. |
| The update says `relay node: the database isn't on this server; its role comes from deploy/db/setup.sh (install.sh), which also gives install.sh its address for /etc/academy/relay.env (…)`, or says nothing about the relay at all | `/etc/academy/relay.env` was never written: the first installation writes it only with the module `relay`. Without the module, the API's settings have a line `#RELAY_NODE=`, and the update skips the relay. | Remove a line `#RELAY_NODE=` from the API's settings, run `sudo ./install.sh --db-setup` in the portal's checkout (it writes `relay.env` from the relay's database address when there is none), then `sudo deploy/update.sh`. |
| `!! relay node: port … is taken and 4180–4199 too; not started (set RELAY_PORT in …)` | Every port the relay tries is taken. | Set a free `RELAY_PORT` in `/etc/academy/relay.env`. |

## Lab nodes

| What you see | Why | What to do |
|---|---|---|
| The pairing code is refused, or the node never shows under Lab nodes | The code ran out (one hour), was used, or the node rebooted before pairing. | Run `sudo ./install.sh` again on the node for a new code. |
| The console can't reach the node while pairing | The console reaches the node on TCP 7071. | Check the private network, and that the console's address is in `ADMIN_ADDRS` (or `PORTAL_ADDRS`, on the same machine) in the node's `/etc/academy/roles.env`; then `sudo academy-network check`, `apply` and `confirm` on the node. |
| `the portal's door at https://…:4443 can't be reached (or its certificate isn't the lab CA's for that address)` | The node's address isn't in `LAB_ADDRS` on the portal's server, the door isn't set up, or the CA changed. | Add the node to `LAB_ADDRS` there and load the firewall; check the update's "Lab door" section. |
| `the API doesn't answer at the door (…): is its port open to this server, and is its certificate the lab CA's?` | As above, after joining. | As above. |
| `joining was refused (…): …` | The portal refused the join; the reason follows. | Read it; a used or expired token needs a new pairing. |
| `the portal refuses this node's token: it was removed in the console. Pair it again: sudo ./install.sh --pair-again` | The node was removed in the console. | Pair it again. |
| `the new agent (…) did not keep running (journalctl -u academy-lab-agent): back on …` | The new release failed; the old one runs. | Read the journal. |
| `!! gVisor isn't ready yet; the node runs nothing until it is (run sudo ./install.sh again)` | gVisor's download or set-up failed. | Run the installer again; check that `storage.googleapis.com` is reachable. |
| `!! lab images: docker keeps them on the system disk (… GB free in /var/lib)…` | No data folder and little room. | A data disk: `sudo deploy/data-dir.sh move /data`, then `confirm`. |
| The console's Lab → Images is empty | The portal was updated before the console. | Update the portal again. |
| The node shows another protocol version and gets no work | The node or the portal is behind. | Update the node (or the portal). |
| `the API doesn't answer through the tunnel (…): is UDP open to …?` | A tunnel node: UDP 51820 is blocked. | Open UDP 51820 to the portal's server. |

## The admin console

The console's install guide has its own steps ([The admin console](https://github.com/inidin-OU/academy-admin/blob/main/docs/install.md)). The messages you are most likely to meet:

| What you see | Why | What to do |
|---|---|---|
| `the console's database grants changed in this version (deploy/database-role*.sql): run sudo ./install.sh --db-setup first (…), then this again` | The new version needs new database rights. | `sudo ./install.sh --db-setup` in the console's checkout (the database admin's password), then the update. |
| `the checkout is on no branch (an older deploy/update.sh left it there): …` | An older update left the checkout detached. | Run the commands it names. |
| `!! the operator's tables are still in the portal's schema, and the portal's new version is in: run sudo ./install.sh --db-setup here now` | An older installation. | Do that now. |
| `the portal's settings … can't be read: install the portal first, or copy its settings here` | `--portal-settings` without the portal's settings on this machine. | Copy them here, root only, or run it on the portal's machine. |
| The server status shows a machine as **Silent**, or a server is missing | The probe doesn't answer, port 9100 is closed to the console, or the address isn't in the console's `roles.env`. | See [The host probe on every server](monitoring.md#the-host-probe-on-every-server). |
| "Another certificate" for a server | The server was set up again. | **Accept the new certificate** in the console. |

## Firewall and network

| What you see | Why | What to do |
|---|---|---|
| After `academy-network apply`, a new SSH session doesn't connect | The rules don't let your address in (`ADMIN_SSH_FROM`, `SSH_PORT`). | Don't confirm. The rules go away by themselves after 3 minutes; fix `roles.env`, then try again. |
| `… isn't an address (roles.env takes addresses, spaces between them)` | A host name or a typo among the addresses. | Give IP addresses, spaces between them. |
| A server can't reach another after the firewall was loaded | Its address is missing from the role's variable on the receiving server. | Add it there, then `check`, `apply`, `confirm` on that server. |

## Mail, sign-in and uploads

| What you see | Why | What to do |
|---|---|---|
| No sign-in links or invitations arrive | No mail way is set in the console, or it fails. | In the console, **Mail → Sending**; **Send a test to me**; **Mail → Applications** shows when each part last sent and why it failed. |
| `note: SMTP_URL and M365_* in … are no longer read (…): remove those lines` | Old mail settings in the portal's file. | Remove them; mail is set in the console. |
| Uploads fail with `scanner_missing` | No malware scanner on the API's server. | See ClamAV above. |
| Uploads fail with `scan_unavailable` | clamd doesn't answer. | `journalctl -u clamd@scan` (Debian: `-u clamav-daemon`). |
| Every page shows the maintenance page | A maintenance window is locked, or the app behind nginx doesn't answer. | The console's Maintenance page; else `systemctl status Academy-api academy-portal`. |
