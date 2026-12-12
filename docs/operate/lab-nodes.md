# Add a lab node

A lab node runs learners' code for the portal: every run and every lab session in a container of its own under gVisor, without network. The portal's own server runs no learners' code. A node builds the lab images the admin console assigns to it itself. Everything a node needs is in its own repository, [academy-lab-node](https://github.com/inidin-OU/academy-lab-node); its [README](https://github.com/inidin-OU/academy-lab-node#readme) has the details. The console's side (the Lab nodes page, images) is in the handbook [Administer the server](/en/administer/).

## Before you start

- **The portal has the module `lab`.** Its installer then asked how nodes reach it (`LAB_NODES`):
  - `internal` (the default): nodes in the same private network reach the portal's **lab door**, nginx on the portal's private address, TCP 4443, with TLS. The installer wrote `ACADEMY_LAB_NODES=internal` and `ACADEMY_LAB_DOOR_ADDR=<private address>` to `/etc/academy-portal-deploy.env`; the update made the lab CA and the door. The update's log shows the section "Lab door (nodes in the private network)".
  - `wireguard`: nodes elsewhere, over the internet, through a WireGuard tunnel to the portal (UDP 51820). See [Nodes over the internet](#nodes-over-the-internet).
- **A portal installed without the module `lab`** gets the door later: add the two lines `ACADEMY_LAB_NODES=internal` and `ACADEMY_LAB_DOOR_ADDR=192.0.2.10` (the portal server's private IPv4 address) to `/etc/academy-portal-deploy.env`, then run the portal's update (`sudo /opt/academy/portal/current/deploy/update.sh companions /opt/academy/portal/current` sets up only the services beside the portal).
- **The console knows the door.** After the door is up, run `sudo ./install.sh --portal-settings` in the console's checkout: it copies the door's address and CA into the console's settings, which the pairing needs.
- **The update order was right.** The lab images' templates reach the console with the portal's update, after the console's. If the console's Lab → Images is empty, run the portal's update again.
- **A machine** with AlmaLinux, Rocky or RHEL 9 or 10, Debian 12 or 13, or Ubuntu 24.04, on x86_64 or aarch64, with at least 2 GB of memory and 20 GB of disk. A data disk for the images is better (`DATA_DIR=/data`): without one, the installer warns below 100 GB free in `/var/lib`.
- **In the private network:** its private address, and the portal servers' and the console's. A node over the internet needs none of them ([Nodes over the internet](#nodes-over-the-internet)).

## Install the node

On the node, as root:

```bash
sudo git clone https://github.com/inidin-OU/academy-lab-node.git /srv/Academy-lab-node
cd /srv/Academy-lab-node
sudo ./install.sh
```

It asks:

- how the node reaches the portal (`LAB_NODES`, `internal` by default);
- in the private network: this machine's private address (`THIS_ADDR`) and the portal servers' (`PORTAL_ADDRS`), and the console's private address (`ADMIN_ADDRS`, by default the portal servers'): it pairs the node and reads its status. A node through the tunnel is asked for none: its own address and the hub's come from the tunnel's configuration, `/etc/wireguard/academy-lab.conf`, once it has joined;
- the data folder (`DATA_DIR`);
- where SSH may come from, and its port;
- the console's probe certificate (`HOST_PROBE_CLIENT_CERT`, a copy of the console's `/etc/academy/admin/host-probe/client.crt`), if the node is to show in the server status.

For an unattended run, copy `install.env.example`, fill it in and run `sudo ./install.sh --answers node.env`. `sudo ./install.sh --check` runs only the checks.

The installer then sets up Docker from Docker's repository, Node 26 in `/opt/academy-lab/node`, the agent (built in the checkout, its file in `/opt/academy-lab/releases/<commit>`) and gVisor.

## Prepare connectivity before pairing

Before spending a pairing code, add the node's private address to `LAB_ADDRS` on the portal and console servers, and apply their firewall rules as described in [Open the firewall](#open-the-firewall). Allow the console to reach the node on TCP 7071 and the node to reach the portal's private lab door on TCP 4443. Install `git`, `curl` and CA certificates on a fresh node before cloning or using tunnel mode.

## Pair it with the console

At the end, the installer shows a **pairing code** (`lp1_…`). It works once, for one hour.

1. In the admin console, open **Lab nodes → Add a node** and paste the code.
2. The console checks the node's certificate against the code. Then it hands the node its join token, the portal's door and the lab CA.
3. The node joins by itself and shows under Lab nodes within a few minutes. Follow it with `journalctl -u academy-lab-pair -u academy-lab-agent`.
4. Under **Lab → Images**, choose the images the node is to have. The node builds and tests each one itself; it runs a language only once it has built that image.

The pairing service waits only until the node has paired, and not across a reboot. A code that ran out, or a reboot before pairing: run `sudo ./install.sh` again for a new code.

## Open the firewall

1. **On the node:** `sudo academy-network check`, `apply`, then `confirm` from a new SSH session. It lets the portal servers and the console (`PORTAL_ADDRS` and `ADMIN_ADDRS`) in on the dispatch port 7071, where the console pairs the node and the API sends it work, and the console on the probe's port 9100.
   With firewalld on (AlmaLinux, Rocky and RHEL have it by default) or ufw, the node's installer leaves it on and opens the node's ports there too, since a packet then needs both firewalls: TCP 7071 (and 9100 with a host probe) to `PORTAL_ADDRS` and `ADMIN_ADDRS` only, in firewalld as rich rules in the zone of the node's private interface; through the tunnel on the tunnel's interface only, in a firewalld zone `academy-lab` of its own. `academy-network status` reports active firewalld as an additional firewall. Verify its active zones as well as the academy-network rules.
2. **On the portal's server:** add the node's private address to `LAB_ADDRS` in `/etc/academy/roles.env`, then `sudo academy-network check`, `apply` and `confirm` there. Only addresses in `LAB_ADDRS` reach the lab door.
3. **For the server status:** add the address to `LAB_ADDRS` in the console's `/etc/academy/roles.env` too (on the same machine it is the same file), then run the console's update.

## Update a node

```bash
sudo git -C /srv/Academy-lab-node pull --ff-only
sudo /srv/Academy-lab-node/install.sh
```

The node keeps its token and certificates. The new agent goes to a new release folder; if it doesn't keep running, the installer switches back to the release before. The console shows each node's release and whether its protocol (`NODE_PROTOCOL`) matches the portal's. When the protocol changes, update the portal first: it gives work to nodes from the oldest version it still knows (`NODE_PROTOCOL_OLDEST`) up to its own, so the nodes follow.

Sessions with the **model bridge** (environments whose base has it, such as the workplace lab; ADR 0548) go only to nodes of protocol 2 or later. With only older nodes in the pool, starting one says *lab_node_outdated*: update the nodes. These sessions also need the relay of the newer lab image template: build the relay's new version on the nodes (Admin console → Lab → Images) before the environments that use the bridge.

## Pair again, remove, move over

- **Pair again** (after the node was removed in the console, or for another console): `sudo ./install.sh --pair-again`. The old settings go to `/etc/academy/lab-agent.env.before-pairing`.
- **Remove a node:** **Remove** under Lab nodes in the console, then stop or cancel the server.
- **A node installed from the portal's checkout** (before the node had its own repository): clone the node repository on it and run its `install.sh`. It finds `/etc/academy/lab-agent.env`, keeps the token and the certificates, puts the new agent in place and ends the old self-update. The portal's checkout on the node is no longer needed. On the portal's server, the next update removes the old local agent (`academy-lab-agent`) if one ran there; remove the node `local` under Lab nodes in the console.

## Nodes over the internet

For a node outside the portal's private network (a self-hoster's setup):

1. The portal's installer was answered `LAB_NODES=wireguard`, with the address nodes reach the tunnel by (`LAB_TUNNEL_HOST`): for nodes over the internet the portal server's **public** address, or a DNS name for it, not the private address the installer offers. Nodes get it as the tunnel's endpoint. It wrote `ACADEMY_LAB_TUNNEL=on` and `ACADEMY_LAB_TUNNEL_HOST` to `/etc/academy-portal-deploy.env`; the update sets up the hub (section "Lab tunnel" in its log): the interface `academy-lab` on UDP 51820 and the timer `academy-lab-tunnel-sync`. Let UDP 51820 through any firewall of your provider too.
2. Get a join token in the console under **Lab nodes → Add a node** (`lj_…`, good once).
3. On the node: `sudo ./install.sh --tunnel lj_…` (or with `API_HOST=api.academy.example.com` before it, as the console shows). It asks for the portal API's address, but for no private addresses: the node's and the hub's come from `/etc/wireguard/academy-lab.conf` when it joins, and later runs read them from there. The node opens no port to the internet; with firewalld, TCP 7071 is open in its zone `academy-lab`, on the tunnel's interface only. The portal's update puts the hub's interface into a firewalld zone `academy-lab` too and opens UDP 51820.

**Host probes:** the optional host-probe installer currently supports Debian and Ubuntu only. On Rocky, AlmaLinux or RHEL, leave the probe out; the lab agent remains usable, but these host metrics are unavailable until a supported probe is supplied.

## What is where on a node

| What | Where |
|---|---|
| The agent's releases, the one in use | `/opt/academy-lab/releases/<commit>`, `/opt/academy-lab/current` |
| Its settings and token | `/etc/academy/lab-agent.env` (root only) |
| The lab CA, the dispatch server's certificate and key | `/etc/academy/lab-ca.crt`, `/etc/academy/lab-dispatch.crt`, `/etc/academy/lab-dispatch.key` (the key never leaves the node). ML-DSA-65 (ADR 0624; the lab CA is P-256 while the portal's server has an OpenSSL older than 3.5); on Debian 12 or Ubuntu 24.04 the system's openssl can't read them: `sudo /opt/academy-lab/node/bin/node /opt/academy-lab/lab-cert.mjs fingerprint /etc/academy/lab-dispatch.crt` shows the certificate's SHA-256 |
| The services | `academy-lab-agent`, `academy-lab-pair` (only while pairing), `docker`, `wg-quick@academy-lab` (tunnel nodes only) |
| The firewall's addresses | `/etc/academy/roles.env` |

If something goes wrong: [Troubleshooting](troubleshooting.md#lab-nodes).
