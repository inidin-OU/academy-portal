# The host probe

Every server of the installation shows in the admin console's server status as its own entry. The console reads each server's host probe every five minutes with its own client certificate (ADR 0001 here; the portal's ADR 0446 and 0449). The portal reads no probe and shows no server status.

## What runs on a server

- **Debian's `prometheus-node-exporter`**, set up by `deploy/host-probe/install.sh`:
  - It listens on the server's private address, port 9100 (on one machine for everything: 127.0.0.1).
  - TLS 1.3 only.
  - It answers only the console's probe client certificate.
- **A timer, `academy-host-probe-facts`**: it writes the commit of every `/opt/academy/<repo>/current`, nothing else.

The probe sends nothing by itself and takes no commands.

The probe reads:
- load, CPU, memory and uptime;
- every disk mount (not tmpfs, not containers');
- the state of these units: ours (`academy-*`, `Academy*`), `postgresql@*`, `redis-server`, `nginx`, `livekit`, `coturn`, `docker`, `containerd`, `clamav-daemon`, `ssh` and the probe itself;
- every `*.prom` file in `/var/lib/prometheus/node-exporter`, among them the data folders of `deploy/data-dir.sh` (`academy_data_dir_size_bytes`, `academy_data_dir_free_bytes`, `academy_data_folder_bytes`, `academy_data_folder_on_data_dir`).

## Setting it up

The script is the console's (`deploy/host-probe/install.sh`; it moved here from the portal with the console installed first, the portal's ADR 0449). The console's `install.sh` sets the probe up on its own machine after the first update; on every other server it is the same script.

1. **The console's client certificate:** the console's `deploy/update.sh` makes it in `/etc/academy/admin/host-probe/client.crt`. It holds nothing secret.
2. **On each server**, with that certificate and this script copied there:

   ```bash
   sudo bash install.sh --client-cert client.crt --listen <this server's private address>
   ```

   - Where `/etc/academy/roles.env` exists, `--listen` defaults to its `THIS_ADDR`.
   - A copy with the certificate in its `CLIENT_CERT_B64=""` line needs no `--client-cert`.
   - **Lab nodes** have only the lab node's checkout ([`academy-lab-node`](https://github.com/example-org/academy-lab-node)), **media and TURN servers** only the portal's. Both keep a byte-for-byte copy of this script. Their installers (the lab node's `install.sh`, the portal's `install.sh --roles rtc|turn`) run it when they get `HOST_PROBE_CLIENT_CERT=<the copied client.crt>` (the portal's ADR 0484 and 0497).
3. **Port 9100, for the console's servers only:**
   - `academy-network` does it on the servers it manages: `ADMIN_ADDRS`, or `PORTAL_ADDRS` while the console shares the portal's machine.
   - On the database server, add `ip saddr <the console's address> tcp dport 9100 accept` to `/etc/nftables.conf`.

**Which servers the console reads:** the console's update writes `HOST_PROBES` from `roles.env`. The variables there and the roles they give:

| Variable | Role |
|---|---|
| `PORTAL_ADDRS` | portal |
| `ADMIN_ADDRS` | admin |
| `WEB_ADDRS` | web |
| `DB_ADDRS` | db |
| `LAB_ADDRS` | lab |
| `LIVE_ADDRS` | live (media servers and TURN servers of their own; LiveKit, the relay and coturn running show it too) |
| `MONITOR_SERVERS` (`role[,role]@address`) | any other server |

Lab nodes show by their address in `lab_nodes`.

A server added later: its address into `LIVE_ADDRS` (or the variable of its role) in the console's `/etc/academy/roles.env`, then `sudo deploy/update.sh` in the console's checkout writes `HOST_PROBES` anew.

## Its certificate

- The probe makes its own self-signed certificate once and keeps it.
- The console pins it at first contact.
- After a server was set up again, its probe has a new certificate, and the console shows "another certificate". **Accept the new certificate** there removes the pin.

## Not Debian

Install node_exporter 1.x yourself with:
- the arguments of `args()` in `deploy/host-probe/install.sh`;
- the `web.yml` of `web_yml()`;
- the facts script.

## Removing it

```bash
sudo bash install.sh --remove
```

This removes the package, the settings and the timer.
