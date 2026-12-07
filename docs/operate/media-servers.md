# Media, TURN and relay servers

Three kinds of server carry the live parts of Academy. All of them can start on the portal's server and move to machines of their own later.

| Server | What it carries | Where it starts |
|---|---|---|
| **LiveKit** (media server) | audio, video and screens of live sessions; the video of live avatars | beside the portal, with the module `live` |
| **TURN server** (coturn) | live rooms without a media server, peer to peer, relayed so nobody sees another's address | only on a machine of its own |
| **Relay node** | live conversations (speech to speech), real-time recognition and live avatars: the browser talks to the node, the node to the AI provider | beside the portal, with the module `relay` |

Which media and TURN servers the portal uses is set in the admin console, under **Operations → Live → RTC targets**; the relay nodes under **Live → Relay nodes**. See the handbook [Administer the server](/en/administer/).

## LiveKit beside the portal

With the module `live`, the portal's update sets LiveKit up by itself:

1. **DNS:** `rtc.academy.example.com` pointing at the portal's server.
2. **The update** makes a key and a secret, writes `/etc/academy/livekit.yaml`, adds the `LIVEKIT_*` settings to the API's settings, installs the pinned LiveKit (`livekit.service`) and serves `https://rtc.academy.example.com` through nginx with a certificate. As long as that address doesn't answer, it switches `LIVEKIT_URL` off and live sessions run peer to peer.
3. **The firewall:** once LiveKit runs, the update adds the role `rtc` to `/etc/academy/roles.env` and says so. Then run `sudo academy-network check`, `apply` and `confirm` on the portal's server. Without it, live sessions connect but carry no audio or video. The ports: TCP 7881; UDP 3478, 50000–60000 and 30000–40000, open to everyone.
4. **The console:** its `sudo ./install.sh --portal-settings` copies these settings once into the RTC targets (`env-livekit`); from then on the portal uses the console's targets.

Check: `curl https://rtc.academy.example.com` answers `OK`; `journalctl -u livekit -f` shows people joining and leaving. The details: [Services and modules](../deploy.md#live-sessions-livekit-media-server).

## A media server of its own

On the new machine, with Debian 13 (the roles `rtc` and `turn` run on Debian 13 only), from a checkout of the **portal's** repository:

```bash
sudo ./install.sh --roles rtc
```

It asks for this server's DNS name (`RTC_HOST`, e.g. `rtc-par-1.academy.example.com`, pointing here first), the portal API's address, an email for Let's Encrypt, the public address if it is behind NAT, the private addresses for the firewall, the console's probe certificate, and, for a cluster, the cluster's own Redis.

Then:

1. **The firewall:** `sudo academy-network check`, `apply`, `confirm` from a new SSH session.
2. **The console:** add a LiveKit target with `wss://<RTC_HOST>` and the key and secret from `sudo cat /etc/academy/livekit-keys`; set it to active.
3. **Moving from LiveKit beside the portal:** set the old target to **Drain**. Its running sessions stay, new ones go to the new server. Once it has no rooms left, switch it off.
4. **The server status:** add the server's private address to `LIVE_ADDRS` in the console's `/etc/academy/roles.env`, then run the console's update.

A **cluster** is several such servers behind one address, sharing the first server's key and a Redis of their own (never the platform's). The whole way: [rtc-servers.md](../rtc-servers.md).

## A TURN server of its own

On a machine of its own with Debian 13 (never beside LiveKit: both need UDP 3478):

```bash
sudo ./install.sh --roles turn
```

It asks for its DNS name (`TURN_HOST`, e.g. `turn.academy.example.com`), an email for Let's Encrypt and its public address if it is behind NAT. Then:

1. **The firewall:** `sudo academy-network check`, `apply`, `confirm`. It opens TCP 80, 3478 and 5349 and UDP 3478 and 49152–65535 to everyone.
2. **The console:** add a TURN server with `turns:<TURN_HOST>:5349?transport=tcp,turn:<TURN_HOST>:3478?transport=udp` and the secret from `sudo cat /etc/academy/turn-secret`; set it to active.

## Updating media and TURN servers

On each one, in its checkout of the portal's repository: `sudo git pull --ff-only`, then the installer again with the same answers (`sudo ./install.sh --roles rtc --answers …`). Keys, secrets and settings stay. A restart of LiveKit ends the rooms on that server: do it between sessions, or drain its target first.

## Relay nodes

The portal's update sets up one relay node on the portal's server (`academy-relay`, `relay.academy.example.com`, settings in `/etc/academy/relay.env`):

- **The database on its own server** (the usual case): the portal's installer writes `/etc/academy/relay.env` when the module `relay` was chosen, from the relay's database address that `deploy/db/setup.sh` made. The update then sets up the unit and the site. To add the relay later: remove `#RELAY_NODE=` from the API's settings, run `sudo ./install.sh --db-setup` (it writes the missing `relay.env`), then the update.
- **DNS:** `relay.academy.example.com` pointing at the portal's server, before the update.
- **Check:** `journalctl -u academy-relay` says "relay node listening"; the node shows under **Live → Relay nodes** in the console with a fresh report.

Without a healthy relay node, the live modes aren't offered and conversations go turn by turn.

**More relay nodes** on other servers are set up by hand: the console's handbook has the steps (**Runbooks → Relay nodes on more servers**). How the node and the API work together: [Relay nodes](../relay-nodes.md).

If something goes wrong: [Troubleshooting](troubleshooting.md#live-sessions-media-and-relay).
