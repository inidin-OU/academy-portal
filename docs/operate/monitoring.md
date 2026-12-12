# Monitoring and logs

How to see whether an installation is well: the admin console's server status, the host probe on every server, the health addresses, the services and their logs, and how long logs are kept.

## The console's server status

**Watch → Server** in the admin console shows the machines the portal runs on: load, memory and every disk, sampled every five minutes, against the limits that open a ticket (load 1.5 × the CPUs, memory 90 %, each disk 90 %, database connections 80 % of the most there can be). A machine without a sample for 15 minutes counts as silent. The tabs **Over time**, **Database** and **Restore checks** show the history, the database's size and connections, and the monthly restore checks. The console's **Watch → Attention** lists what needs someone. The pages are described in the handbook [Administer the server](/en/administer/).

## The host probe on every server

Every server shows in the server status as its own entry through its host probe: node_exporter (the pinned upstream build, Go 1.27) on the server's private address, port 9100, TLS 1.3, answering only the console's client certificate. A timer, `academy-host-probe-facts`, adds the commit each part runs. The probe sends nothing by itself. The full description: [The host probe](/en/operate/host-probe/).

- **The console's machine** gets it with the console's installer.
- **Lab nodes, media and TURN servers** get it from their installer when you answer `HOST_PROBE_CLIENT_CERT` with a copy of the console's `/etc/academy/admin/host-probe/client.crt` (nothing secret in it).
- **The database server:** run the console's `deploy/host-probe/install.sh --client-cert client.crt --listen <its private address>` there, and open port 9100 to the console in its firewall.
- **Which servers the console reads** comes from its `/etc/academy/roles.env`: `PORTAL_ADDRS`, `ADMIN_ADDRS`, `WEB_ADDRS`, `DB_ADDRS`, `LAB_ADDRS`, `LIVE_ADDRS` (media and TURN servers) and `MONITOR_SERVERS` (`role[,role]@address`). After adding an address there, run the console's update.
- **A server set up again** has a new probe certificate: the console shows "another certificate"; **Accept the new certificate** there.

The script sets itself up on Debian and Ubuntu only. On other systems, install node_exporter by hand as the console's host probe page describes.

## Health addresses

- `https://api.academy.example.com/healthz` answers `{"status":"ok"}` while the API runs. It is open to everyone.
- `/readyz` says whether the API is ready and names the running release (its commit and when it was built). nginx answers it only to the machine itself and to `ADMIN_ADDRS` and `THIS_ADDR` of `/etc/academy/roles.env`; everyone else is refused. On the server: `curl -s http://127.0.0.1:4000/readyz`.
- The updates check `/readyz` of the API and `/` of the web app after every restart, for up to 60 seconds.

## The services

| Server | Services (`systemctl status …`) |
|---|---|
| web: the portal | `Academy-api`, `academy-portal`, `nginx`; with modules: `livekit`, `academy-relay`, `docling`, `docling-large`, `academy-names`, `clamd@scan` (RHEL-like) or `clamav-daemon` (Debian, Ubuntu), `academy-c2pa` (only where the signer runs in a container), `academy-connectors`, `academy-git-gate`, `academy-preview-certs`, `academy-openbao` (only with `KMS=openbao`), `docker` |
| web: the console | `academy-admin-api`, `academy-admin`, the timers `academy-maintenance-state.timer` and `academy-restore-check.timer` |
| web: the website | `Academy` |
| web, tunnel for lab nodes | `wg-quick@academy-lab`, `academy-lab-tunnel-sync.timer` |
| lab node | `academy-lab-agent`, `docker`; `academy-lab-pair` while pairing; `wg-quick@academy-lab` for a tunnel node |
| media server | `livekit`, `nginx` |
| TURN server | `coturn` |
| every server with the host probe | `prometheus-node-exporter`, `academy-host-probe-facts.timer` |

On the portal's, the console's, the media and the TURN servers, the units run in `academy.slice`, with memory limits from `/etc/academy/sizing.env` (`deploy/provision.sh`). When memory runs short, systemd-oomd stops one of them first; sshd is the last thing to go.

## Logs

All services log to the journal:

```bash
journalctl -u Academy-api -u academy-portal          # the portal
journalctl -u academy-admin-api -u academy-admin        # the console
journalctl -u academy-lab-agent -u academy-lab-pair     # a lab node
journalctl -u livekit -f                                # LiveKit, following
journalctl -u academy-relay                             # the relay node
```

- **An update's output** is printed where you run it. Lines starting with `!!` are failures or warnings; `== ` starts a section. Keep the output when you ask for help (it holds no secrets).
- **nginx** logs to `/var/log/nginx/`; certbot to `/var/log/letsencrypt/`.
- **Docker installation:** `docker compose -f deploy/docker/compose.yml logs` in the portal's checkout.

**How long:** the admin console's update sets the journal and nginx's logs on its machine to 30 days ([Retention](../retention.md#server-logs)). On servers without the console (lab nodes, media and TURN servers), the system's own defaults apply: set them to the same 30 days yourself.

## The data folder and the disks

- `sudo academy-data-dir status`: each data folder, where it is, its size, and the free space.
- Every hour the sizes go to the host probe as `academy_data_dirs.prom`, so the server status shows a disk filling up.
- The lab images take a few GB per language on each node; the installer warns when a node has less than 100 GB free without a data folder.

## Other checks

- `sudo academy-network check`: the firewall's rules, checked, without changing anything.
- `dnf needs-restarting -r` (RHEL-like) or `ls /var/run/reboot-required` (Debian, Ubuntu): a reboot is due after the daily security updates.
- `sudo academy-maintenance list`: the maintenance backups on this server.
- **The fleet export** is the console's side of a managed operation by a service provider; it is not needed to run an installation yourself (not described here).

If something looks wrong: [Troubleshooting](troubleshooting.md).
