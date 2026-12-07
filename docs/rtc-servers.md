# Media servers (RTC)

Audio, video and screens of live sessions go through LiveKit, the installation's own media server. Where it runs is a setting of the admin console, not of the portal: Operations → Live → RTC targets (ADR 0477, the console's ADR 0010). The portal talks only to the targets listed there. This page covers putting LiveKit on a server of its own, growing it into a cluster, and moving between them (ADR 0480).

## How it fits together

- **A target** is one address that browsers reach with `wss://` and the API with `https://`: a single LiveKit server, or a cluster behind one load balancer. It is `active`, `draining` or `off`.
- **Each live session stays on its target.** The first media token pins it there. New sessions go to the active target with the fewest rooms.
- **A draining target** keeps its running sessions and gets no new ones. That is how a move works without interrupting anyone.
- **The console watches the targets**: the API asks each one for its rooms every minute, and the console shows whether it answers, how fast, and its rooms and participants. A target that fails shows up on the console's attention page.

## As installed today: everything on the portal server

Nothing of this removes or moves anything by itself. An installation with the module `live` keeps LiveKit on the portal's server, beside the API, as before:
- `deploy/update.sh` keeps it at the version of `deploy/install-livekit.sh` on every deploy.
- The console's `install.sh --portal-settings` copies the portal's `LIVEKIT_*`, `TURN_URLS`, `TURN_SECRET` and `ICE_SERVERS` once into RTC targets: `env-livekit`, `env-turn` and `env-ice-…`, each active. These are the same servers. Until that import the portal uses its own settings.
- Live sessions go on as before; no session moves.

The one step the update asks for: where the portal's server has the firewall of `academy-network` (the database on a machine of its own, as with the three servers), run `sudo academy-network check`, `apply` and `confirm` once after the console's and the portal's update. The deploy names the role `rtc` in `/etc/academy/roles.env` once LiveKit runs there. Without that, the firewall lets in only 80 and 443, and live sessions connect without audio or video. On one machine for everything there is no such firewall and nothing to do.

In order, on the portal's server:

1. **The console's update first** (`git pull`, then `sudo deploy/update.sh` in its checkout). It brings an `academy-network` that knows the role `rtc` (version 3 or later).
2. **Then the portal's update.** At its end it says `network: /etc/academy/roles.env names the role rtc (LiveKit runs here): …`.
3. **`sudo academy-network check`.** Its rules must contain these two lines:

   ```
   tcp dport { 7881 } accept
   udp dport { 3478, 50000-60000, 30000-40000 } accept
   ```

   If they are missing, the portal's update said `academy-network … doesn't know its ports yet`: the console's update didn't come first. Run the console's update, then the portal's `sudo deploy/update.sh` once more, then `check` again.
4. **`sudo academy-network apply`**, then **`sudo academy-network confirm` from a new SSH session** within 3 minutes. Without `confirm`, the rules go away again by themselves, so a rule that shuts you out doesn't stay.
5. **Check:** two people in one live session see and hear each other, and the console shows the target `env-livekit` as reachable (Operations → Live → RTC targets).

A media server of its own, a cluster or a TURN server of its own (below) are for later, when the live sessions outgrow the portal's server. Each is a step of its own: install the new server, add it in the console, drain the old target.

## A media server of its own

On a new server with Debian 13 (the roles `rtc` and `turn` run on Debian 13 only; the installer stops on any other system), from a checkout of this repository:

```sh
sudo ./install.sh --roles rtc --answers rtc.env
```

`rtc.env` answers the questions; anything it leaves out is asked.

| Answer | What it is |
|---|---|
| `RTC_HOST` | This server's DNS name, e.g. `rtc-par-1.academy.example.com`. It must point here before the run, for the certificate. |
| `API_HOST` | The portal API's address. LiveKit reports joins and leaves there (attendance). |
| `CERT_EMAIL` | For Let's Encrypt. |
| `RTC_NODE_IP` | The public address, when it isn't the one `RTC_HOST` points at (behind NAT, or in a cluster). Empty: found through STUN. |
| `THIS_ADDR`, `PORTAL_ADDRS` | The private addresses for the firewall, as on a lab node. |

The installer:
1. installs nginx, certbot and nftables (no Node, no database clients);
2. sets LiveKit's memory limit (`deploy/sizing.sh --roles rtc`: most of the machine);
3. runs `deploy/install-rtc-node.sh`, which:
   - makes a key and a secret (`/etc/academy/livekit-keys`, root only);
   - writes `/etc/academy/livekit.yaml` with the webhook to `https://$API_HOST/v1/livekit/webhook`;
   - installs the pinned LiveKit (`deploy/install-livekit.sh`);
   - serves `https://$RTC_HOST` through nginx with a certificate;
4. writes `roles.env` with the role `rtc` and puts the firewall tool in place.

The summary names the next steps:

1. **Firewall**: `sudo academy-network check`, then `apply`, then `confirm` from a new SSH session. The role `rtc` opens 80 and 443, TCP 7881 and UDP 3478, 50000–60000 and 30000–40000 to everyone. That is LiveKit's media; browsers send to it directly. Nothing else is open.
2. **Console**: add a LiveKit target with `wss://$RTC_HOST` and API address `https://$RTC_HOST`. Enter the key and the secret from `sudo cat /etc/academy/livekit-keys`, then set the state to active.

**Updates:** `git pull`, then the installer again with the same answers. LiveKit's version moves with the checkout. Key, secret and settings stay. If the settings changed, LiveKit restarts, which ends the rooms on this server, so do it between sessions or drain the target first.

## Moving to it

1. Install the new server as above and add it in the console as **active**.
2. Set the old target (often LiveKit beside the portal) to **draining**. Running sessions finish there; new ones start on the new server.
3. When the old target shows no rooms in the console, switch it **off**. LiveKit beside the portal can then stay installed, unused, or be stopped (`sudo systemctl disable --now livekit`).

Nothing in the portal changes for this: no deploy, no restart.

## A cluster

Several LiveKit servers share one Redis and one address. LiveKit puts each new room on a server with room to spare. **One room always stays on one server**, so the cluster grows with the number of rooms, not with the size of one room.

1. **Its own Redis.** Never the platform's: that one holds sign-ins and sessions, and a media server has no business reaching it. The installer refuses the database server's platform Redis port (`REDIS_TLS_PORT` of `roles.env`, default 6380).
   - The simplest place is a second Redis on the database server, with TLS and the database server's CA, on a port of its own (e.g. 6381) and with a password of its own.
   - On the database server, `roles.env` then names `RTC_REDIS_PORT=6381` and the media servers' private addresses in `RTC_ADDRS`. `academy-network` opens that port to those addresses only.
2. **The first server**: the installer as above, plus `RTC_REDIS_ADDRESS=192.0.2.20:6381` and `RTC_REDIS_PASSWORD_FILE` (a file with the password, or it is asked for hidden). Add `RTC_REDIS_CA_FILE` (the database server's CA) when it isn't a public one. Name `RTC_NODE_IP` (each server's own public address).
3. **Every further server**: the same answers, its own `RTC_HOST` and `RTC_NODE_IP`, and `RTC_KEYS_FILE` = a copy of the first server's `/etc/academy/livekit-keys` (copy it with `scp`, then delete the copy). All servers of a cluster share key and secret, because a token of the API must hold on any of them.
4. **The address in front**: a load balancer (your hosting provider's, or one of your own) with a certificate for e.g. `rtc.academy.example.com`, forwarding 443 to the servers' own `https://$RTC_HOST`. Signalling goes through it; media go to each server's own address, so the UDP and TCP media ports stay open on every server.
5. **Console**: one LiveKit target with the load balancer's address and the cluster's key and secret.

The console's probe asks the address in front. A single server of the cluster that fails shows in its own `journalctl -u livekit` and in the load balancer's health checks.

## A TURN server of its own

Rooms without the media server (peer to peer) relay through the installation's own TURN server only. LiveKit brings its own TURN and doesn't need this one. A machine of its own with Debian 13, never beside LiveKit (both take UDP 3478) (ADR 0484):

```sh
sudo ./install.sh --roles turn --answers turn.env
```

| Answer | What it is |
|---|---|
| `TURN_HOST` | This server's DNS name, e.g. `turn.academy.example.com`. It must point here, for the certificate. |
| `CERT_EMAIL` | For Let's Encrypt. |
| `TURN_PUBLIC_IP` | The public address, when it isn't on one of its interfaces (behind NAT). |
| `THIS_ADDR`, `PORTAL_ADDRS` | The private addresses for the firewall. |

The installer:
- installs coturn and certbot;
- makes the secret (`/etc/academy/turn-secret`, root only);
- writes `/etc/academy/turnserver.conf`: TURN on 3478, TURN over TLS on 5349, relays 49152–65535, only the API's short-lived credentials, no relay into private or reserved networks;
- gets the certificate on port 80 (renewed by itself; the renewal restarts coturn).

Then:
1. **Firewall**: `sudo academy-network check`, `apply`, `confirm`. The role `turn` opens TCP 80, 3478 and 5349 and UDP 3478 and 49152–65535.
2. **Console**: add a TURN server with `turns:$TURN_HOST:5349?transport=tcp,turn:$TURN_HOST:3478?transport=udp` and the secret from `sudo cat /etc/academy/turn-secret`, then set it active.
3. **Check**, on the TURN server:

   ```sh
   TURN_HOST=turn.academy.example.com                 # this server's name
   systemctl is-active coturn                         # active
   sudo ss -lntup | grep turnserver                   # 3478 (udp and tcp) and 5349 (tcp)
   openssl s_client -connect "$TURN_HOST:5349" -servername "$TURN_HOST" </dev/null 2>/dev/null | grep -E '^(subject|issuer)='
   # A relay with a credential made as the API makes it (valid 10 minutes), through the public name:
   u="$(( $(date +%s) + 600 )):check"
   p=$(printf %s "$u" | openssl dgst -sha1 -hmac "$(sudo cat /etc/academy/turn-secret)" -binary | base64)
   turnutils_uclient -t -n 5 -m 1 -u "$u" -w "$p" -y "$TURN_HOST"
   ```

   The certificate's issuer is Let's Encrypt. `turnutils_uclient` ends with `Total lost packets 0 (0.000000%)`; without `-t` it does the same over UDP. A `channel bind: error 403 (Forbidden IP)` there means the relay address is a private one: `TURN_PUBLIC_IP` is missing (behind NAT). Against `127.0.0.1` instead of the name, the 403 is right: no relay into the server's own or private networks.

**Updates**: `git pull`, then the installer again; the secret stays.

## In the server status

Media and TURN servers show in the console's server status like every other server (load, memory, disks, whether LiveKit or coturn runs). They need the console's host probe:

1. Copy the console's `/etc/academy/admin/host-probe/client.crt` to the server (it holds nothing secret).
2. Give the installer `HOST_PROBE_CLIENT_CERT=<that file>`, and `ADMIN_ADDRS` when the console isn't on the portal's server. It sets the probe up on `THIS_ADDR:9100`, which `academy-network` opens to the console only. A server installed before runs the installer again with it.
3. On the console's server, add the server's private address to `LIVE_ADDRS` in `/etc/academy/roles.env`, then run `sudo deploy/update.sh` there. The console reads it from then on.

The probe's script knows Debian and Ubuntu; media and TURN servers run on Debian 13 only. Lab nodes take the same `HOST_PROBE_CLIENT_CERT` (a lab node on AlmaLinux/RHEL sets node_exporter up by hand, the console's `docs/host-probe.md`).
