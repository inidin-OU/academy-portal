---
title: "Run a server"
sidebar:
  order: 0
  label: "Overview"
---

This handbook is for whoever installs and runs Academy on their own servers. It assumes you know Linux and SSH, but nothing about Academy. Every command runs as root (`sudo`) on the server named. The day-to-day work in the admin console (settings, mail, maintenance windows, lab nodes) is in the handbook [Administer the server](/en/administer/).

## What an installation is made of

| Part | What it does | Where it comes from |
|---|---|---|
| **Admin console** | The platform team's program: settings, mail, legal texts, prices, organisations, lab nodes, maintenance windows, server status. It makes the database, the schemas `admin` and `platform`, and the keys the other parts share. | Its own repository (`Academy-admin`) and `install.sh`. Services `academy-admin-api` and `academy-admin`, host `admin.` |
| **Portal** | The learning platform: the API and the web app. | Its own repository (`Academy-portal`) and `install.sh`. Services `Academy-api` (port 4000) and `academy-portal` (port 3001), hosts `api.` and `portal.` |
| **Services beside the portal** | Set up by the portal's update on the portal's server: nginx and certificates, the docs site (`docs.`), the content host for SCORM and similar packages (`content.`), the document reader, the malware scanner, the Content Credentials signer, the connector host, the Git area (`git.`), lab previews (`*.preview.`) and the lab door. | The portal's repository |
| **Website** (optional) | The marketing site. It is private: it isn't published with the other repositories. An installation runs without it. | Its own repository and `install.sh`. Service `Academy` |
| **Docs site** | These handbooks, as static pages. | Built by the portal's update, served at `docs.` |
| **Database server** | PostgreSQL 18 with pgvector, and Redis (or Valkey) over TLS. You provide it: nothing of Academy is installed there. Each installer sets up its own roles and schema over the network. | Yours |
| **Lab nodes** | Run learners' code, each run in a container under gVisor without network. They build their own lab images. | Their own repository (`Academy-lab-node`) and `install.sh`. Service `academy-lab-agent` |
| **Relay node** | Carries live conversations and real-time recognition, so browsers talk only to your servers. One runs beside the portal. | The portal's update (`academy-relay`, host `relay.`) |
| **LiveKit media server** | Audio, video and screens of live sessions. Beside the portal, or on servers of its own. A TURN server of its own is optional. | The portal's update, or the portal's `install.sh --roles rtc` / `--roles turn` on another server. Host `rtc.` |
| **Host probe** | A small exporter on every server, which the console reads for its server status. | The console's script, also copied into the other repositories |

## Which part runs where

The smallest native installation has two machines: one for the console, the portal and the website, and the database server. Docker puts everything, the database included, on one machine (see [Install the portal](/en/operate/install/)).

The layout we run, on Debian 13:

- **web**: the console, the portal with its services, the website, LiveKit and the relay node;
- **db**: PostgreSQL 18 with pgvector, and Redis with TLS;
- **lab**: one or more lab nodes, in the same private network.

Media servers and a TURN server can go on machines of their own later.

The installers of the console, the portal and the lab node accept AlmaLinux, Rocky or RHEL 9 or 10, Debian 12 or 13, and Ubuntu 24.04. The post-quantum key exchange needs OpenSSL 3.5 or newer on the server (Debian 13 has it); an older system works without it, and the installer and every update say so. Lab nodes need x86_64 or aarch64. The host probe's script sets itself up only on Debian and Ubuntu, and media and TURN servers run on Debian 13 only: the portal's installer stops on any other system for them.

## The order of installation

1. **The database server**, as a provision: PostgreSQL 18 with pgvector, Redis with TLS, an admin user.
2. **The admin console**: [its install guide](/en/operate/console-install/). It makes the database, its schemas, the shared keys in `/etc/academy/keys/`, `/etc/academy/roles.env` and the firewall tool `academy-network`.
3. **The portal**: [Install the portal](/en/operate/install/). It stops when the console's keys and schema are missing.
4. **The console again**, in its checkout: `sudo ./install.sh --db-setup` (its rights on the portal's tables, which exist now), then `sudo ./install.sh --portal-settings` (the portal's addresses and the lab door).
5. **The website**, if you want it, from its own checkout.
6. **Lab nodes**: [Add a lab node](/en/operate/lab-nodes/).
7. **Media, TURN and more relay servers**, when the live sessions need them: [Media, TURN and relay servers](/en/operate/media-servers/).

Updates go in the same order: the console first, then the portal ([Update](/en/operate/updates/)).

## The pages of this handbook

**Getting started**

- [Plan the servers](/en/operate/planning/): sizes, DNS names, ports, outgoing connections, the private addresses in `roles.env`, the firewall and the data folder.

**Installing**

- [The admin console](/en/operate/console-install/): the console's own install guide.
- [Install the portal](/en/operate/install/): the portal, natively or with Docker, and what to do after it.
- [Add a lab node](/en/operate/lab-nodes/): install a node, pair it, give it images.
- [Media, TURN and relay servers](/en/operate/media-servers/): LiveKit, a TURN server and relay nodes.
- [The lab node repository](/en/operate/lab-node/): the node's own README.

**Running**

- [Update](/en/operate/updates/): pulling and updating each part, the order, maintenance windows, going back.
- [Backups and restore](/en/operate/backups/): what to keep, the keys you must save, the backups the updates make.
- [Monitoring and logs](/en/operate/monitoring/): the server status, the host probe, services and logs.
- [The host probe](/en/operate/host-probe/): the console's probe on every server.
- [Move an installation](/en/operate/moving/): moving the data to new servers, new host names, a data disk.
- [Answers by email](/en/operate/answers-by-email/): how answers to tickets reach the console.

**Troubleshooting**

- [Troubleshooting](/en/operate/troubleshooting/): what you see, why, and what to do, with the messages the scripts print.

**Reference**

- [Services and modules](/en/operate/deploy/): what runs on the portal's server and how each module is set up.
- [Configuration](/en/operate/configuration/): every setting of the portal's API, generated from the code.
- [The console's settings](/en/operate/console-configuration/).
- [Relay nodes](/en/operate/relay-nodes/), [Retention](/en/operate/retention/), [Mascot](/en/operate/mascot/).

These pages come from the repositories' own documents. Each page links its source under "Edit page".
