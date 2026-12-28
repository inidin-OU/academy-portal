---
title: "Watching the platform"
area: watch
order: 2
---

The Watch area is what the whole watching team keeps an eye on: what needs someone across the
platform, and the state of every server. Global administrators, Operations, Support and Auditors see
it. The pages mostly read; Operations and global administrators can act in three places: **Process
again** on a failed video, **Accept the new certificate** of a server, and the restore check's
settings. What the platform team did is in the [Logs](/logs/platform) area.

## How watching works

Two kinds of watching come together here:

- **The portal's data.** Each time you open [Attention](/attention), the console looks through the
  portal's data for what is wrong or waiting: failed videos, orders and invitations left lying, AI
  budgets running out, the lab, the live servers, the mail queue, maintenance. Nothing is stored: a
  line is there while its cause is, and disappears by itself once the cause is gone.
- **The servers.** Every five minutes the console reads the host probe on each server of the
  installation (the portal's and the console's machine, the database server, each lab node, the live
  servers, the website). It keeps the last answer and a history, and compares the values with fixed
  limits. A value past its limit, a server that doesn't answer or a failed service **opens a ticket**
  in the platform's queue under [Tickets](/tickets); when it is back to normal, the ticket hears it.

The life of a problem on a server:

1. **OK:** every value is well under its limit.
2. **Watch:** a value is past 80 % of its limit. No ticket yet.
3. **Act now:** a value passed its limit, a server doesn't answer, or a service failed. The console
   opens a ticket with the value, the limit and what to look at.
4. Back under the limit: the alert goes, and the ticket gets a note that it is back to normal. Between
   90 % of the limit and the limit, an open alert neither opens nor ends: it waits.

A server whose last answer is older than 15 minutes counts as **Silent**: the console has stopped
reading it.

| Role | Reads | Changes |
| --- | --- | --- |
| Global administrator, Operations | Attention, Server | **Process again**, **Accept the new certificate**, the restore check's settings |
| Support, Auditor | Attention, Server | Nothing |

:::tip
The tickets the console opens are in the platform's queue under [Tickets](/tickets), in the category
for servers. Answer and close them there once the cause is dealt with.
:::

## Attention

**Where:** Watch → Attention



What needs someone across the platform: failures, waiting orders, organisations without an owner,
budgets running out, the lab and the mail queue. When all is well, the page says **Nothing needs
attention.**

Each line names what happened, then the organisation it concerns (or **Platform** when it concerns the
platform as a whole), sometimes a name (the video's title, the node's or the server's name), **since**
when, and, where there is one, the error or reason in small type below.

### What the lines mean, and what to do

| Line | Shows up when | What to do |
| --- | --- | --- |
| **A video failed to process** | An organisation's uploaded video or audio could not be processed; the error is below | **Process again** (see below). If it fails again, the error says why (a broken file: the organisation uploads it again) |
| **… orders waiting for more than a day** | An organisation has orders still pending a day after they were made | Look at the payments under [Payments](/finance/payments); a payment provider may not be telling the portal |
| **… invitations unused for a week** | People were invited more than a week ago and have never signed in or set a password | Usually the organisation's business; if many, check that invitation emails go out ([Mail](/mail)) |
| **No owner** | An organisation has no global administrator | Make someone the organisation's owner under [Organisations](/organisations), on its instruction |
| **AI budget … % used today** | An organisation has used 80 % or more of its daily AI budget in tokens (its own, or the platform's default from [Settings](/settings)) | Raise its own budget under [Organisations](/organisations) if the organisation asks; the count starts again each day (UTC) |
| **Platform AI … % of today's budget** | The platform's own AI (for the learners' companion) has used 80 % or more of its daily budget in euros | Look at [Pro](/finance/premium), where the budget is set, and at [AI providers](/ai) |
| **… lab runs failed today** | Lab runs of an organisation failed in the last 24 hours | Look at the organisation's environments under [Environments](/lab/environments) and at the nodes |
| **… course jobs wait for AI credit** | Course factory jobs can't go on until there is AI credit; the reason is below | Top up the AI provider's credit; the jobs go on by themselves ([Factory jobs](/kits/jobs)) |
| **A lab node is silent** | An active lab node has not reported for two minutes | Look at the node under [Nodes](/lab/nodes) and at its server under [Server](/server) |
| **Lab node disk … % full** | A lab node's disk is more than 80 % full | Clean up or enlarge the disk; see [Nodes](/lab/nodes) |
| **Lab pool memory … % used** | The nodes of one pool (the platform's, or an organisation's own) use more than 70 % of their memory together | Add a node to the pool, or take load off; see [Nodes](/lab/nodes) |
| **… lab starts wait** | In the last hour, lab sessions took more than a minute to be ready | The nodes are too busy or an image is slow to start; see [Nodes](/lab/nodes) and [Images](/lab/images) |
| **A relay node is silent** | A relay node that is switched on has not reported for two minutes | Look at it under [Live](/live) and at its server |
| **A media or TURN server isn't reachable** | A media server or TURN server in use failed its last probe; the error is below | Look at the target under [Live](/live), tab RTC targets |
| **A media or TURN server isn't probed** | The portal has not probed a target in use for five minutes | The portal's API may be down; look at [Server](/server) |
| **… messages wait in the outbox** | Messages have waited more than five minutes to go out | The portal's worker is behind or stopped; look at the portal's server under [Server](/server) |
| **A maintenance window is announced** | A maintenance window starts within the next seven days | Nothing, unless it is wrong: see [Maintenance](/maintenance) |
| **The platform is locked for maintenance** | A maintenance lock is under way | End it under [Maintenance](/maintenance) when the work is done |
| **The platform is locked for maintenance; test accounts are checking it** | The lock is under way and test accounts may sign in to check | End it under [Maintenance](/maintenance) once the check passed |
| **… connections without the post-quantum key exchange** | Connections on [Server](/server), tab **Post-quantum**, need catching up; a notice, never an alarm | Read the reasons there; most wait for the provider (see below) |

### Put a failed video back in the queue

1. Find the line **A video failed to process** with the video's title.
2. Click **Process again** on it (only those who act in Operations see the button).
3. The page says **The video is back in the queue.** The portal processes it again; if it fails, the
   line comes back with the new error.

There is nothing to dismiss: a line goes by itself once its cause is gone.

## Server

**Where:** Watch → Server



Every server of the installation: the console reads each server's host probe every five minutes,
against the limits that open a ticket. A server with no sample for 15 minutes counts as silent. The
search finds the page by words such as backup, restore, disk or uptime, and each of its tabs on its
own.

### The verdict

The coloured box at the top says whether anyone has to act, lists why, and says when it was
**Checked**:

- **All good** (green): every value is well under its limit.
- **Keep an eye on it** (yellow): a value is past 80 % of its limit. Nothing to do yet; if it keeps
  rising, plan for it (a bigger disk, more memory, a second machine).
- **Act now** (red): a value passed its limit, a server doesn't answer or a service failed; the
  console opened a ticket for the platform team. Look at it now.
- **No word from the server** (red): the console has read no server for a while, or none yet. On the
  console's server, check its API (`journalctl -u academy-admin-api`) and its probe certificate.

The reasons it lists:

| Reason | Means |
| --- | --- |
| Load, Memory or Disk *path* on *server*: value (limit …) | That value is past 80 % of its limit, or past the limit |
| *server*: last sample … | The server has not answered for 15 minutes |
| *server* (*address*) doesn't answer since … | The probe doesn't answer |
| *unit* failed on *server* | A service on that server is in the state failed |
| Redis doesn't answer over TLS (*server*) | The database server's Redis is down or its certificate is wrong |
| Data disk *folder* on *server*: only … free | The data disk is nearly full |
| *folder* on *server* isn't on the data disk | A data folder lies on the system disk instead of the data disk |
| Database connections: … (limit …) | The database is near its most connections |
| *service* on *server* since … | A service the portal needs is missing (the malware scanner, for example) |

Below the box, each limit passed is listed in red: the metric, the server, the value, the limit,
since when and the ticket's number.

**The portal warns** (yellow): what the portal's readiness check (`/readyz`, the address of
`FLEET_EXPORTER_READY_URL`) reports while it stays ready. One warning so far: the operator's tables
*names* are in the schemas public and platform at once, so the portal reads the copy in public and the
console the one in platform. Compare both, keep the right rows in platform and drop the copy in public
before the next update. Without `FLEET_EXPORTER_READY_URL`, or when the portal doesn't answer, the box
stays away.

The limits: load 1.5 × the CPUs (the five-minute mean), memory 90 %, each disk 90 %, and database
connections 80 % of the most there can be. Watching starts at 80 % of each.

Below them, seven tabs: **Now**, **Over time**, **Database**, **Restore checks**, **Installed**, **Updates** and
**Post-quantum**. The tab **Now**
shows how many servers there are, marked when one isn't OK.

### Now

**Servers** with their count: one card per server. Its head shows the server's name, its state
(**OK**, **Watch**, **Act now** or **Silent**), its roles (**Portal**, **Console**, **Website**,
**Database**, **Lab node**, **Live**) and when it was **Sampled** (in red, **No sample since** …,
when it is silent). Below that: its address, the lab node's name where it is one, the system, its CPUs,
memory, and how many days it has been up.

Then:

- **Answers** in green, or in red **Doesn't answer since** … with the error and when the values below
  are from.
- **CPU busy over the last five minutes**.
- A bar each for **Load** (the five-minute mean per CPU, with the one-, five- and fifteen-minute
  values), **Memory** (used of the total) and every **Disk** (free of the total). A bar fills up to the
  limit; the small mark shows where watching starts. Green, yellow or red as the state.
- **Data disk** with its free space, and **Data folders**, folded with how many there are and how many
  are not on the data disk: each folder with its size, **on the data disk** or **not on the data
  disk**. A folder not on the data disk turns the server yellow: move it there.
- On the database server: the PostgreSQL version, the size and the connections of the most there can
  be, and **Redis answers over TLS, with the database server's certificate** (or, in red, why not).
- **Services**: each watched unit with its state: **running**, **failed**, **stopped**, **starting**
  or **stopping**. A failed one turns the server red and opens a ticket.
- **Running:** the commit of each of our applications on that server, to see which version runs where.
- **Certificates**, folded with how many and how many end within 14 days: each certificate the server's
  probe names, with its end and the days left. **Host probe** is the probe's own; **Console
  certificates it trusts** are the console's probe client certificates it took; on the lab host
  **Lab CA**, **Lab door** and **Lab dispatch**. Each renews itself (the timers `academy-host-probe-cert`
  and `academy-lab-ca`); one with fewer than 14 days left is red and opens a ticket, as does the
  console's own client certificate. A note in yellow says when the console has a next probe
  certificate that this server's update helper hasn't fetched: install the helper there
  (`deploy/host-probe/host-update.sh --install`) or copy `client-ca.crt` there and run
  `deploy/host-probe/install.sh` again.
- **Updates**, folded with how many **security** updates and how many in all apt offers there, and
  **restart due** when the system asks for a restart: red with a security update waiting, yellow with
  any other update or a restart due. Opened: each package under **Package (source)**, the version under
  **Now → offered**, and where it comes from (**security update** in red). Above them, **Outside Debian**
  names docker, containerd and gVisor where they run. The server writes this list once an hour and soon
  after every package change. A card that says the server **writes no package list yet** has a probe
  from before: run `deploy/host-probe/install.sh` on it again.
- **Logs**, folded with when the server's log shipper last delivered (**Shipper delivered** …, in red
  **Shipper silent since** … after 15 minutes, which also opens a ticket, or **No log shipper yet**).
  Opened: how many lines it sent all together, how many it had to **drop** because the console couldn't be
  reached for long (yellow when any) and how many wait. The shipper sends the server's warnings and errors
  to [Errors and events](/logs/events) every 20 seconds; its info lines stay on the server 30 days.
  **No log shipper yet**: run the host probe's `install.sh` there again with `log-ship.sh` beside it.
- **Fetch log** (global administrators): pick a service or **All of ours** and a period (the last 15
  minutes up to the **Last day**), then **Fetch log**. The server's update helper picks the order up
  within a minute and sends the newest lines that fit in 48 KB, every level, redacted on the server.
  The answer shows below, per line its time, level, part and message (a stack folded). The fetch is in
  the console's log (**Data access**); the lines stay in the console a day. A server busy with an update
  order answers after it; a server whose helper hasn't asked for five minutes can't be asked.

When the database server is on a machine of its own and no probe covers it, a yellow line above the cards
says so: neither its state nor its packages (PostgreSQL, Redis, the system) are watched until it has a probe.

When there are no servers yet, the tab says either **No server has sent a sample yet.**, or, when the
console has no probe client certificate, that its next update makes one and that every server then
needs the probe once.

#### A server that doesn't answer

The card says how to check it: the server itself, port 9100 in its firewall (only from the console's
server) and its probe (`systemctl status prometheus-node-exporter` there). A new server needs the
probe once. These steps happen on the server's shell, not in the console.

If the probe answers with another certificate than the one the console pinned, the card says so:
expected after the server was set up again; otherwise find out why before accepting it. Operations
and global administrators then see **Accept the new certificate**: the next read, within five minutes,
pins the new one. The console's log keeps who accepted it.

:::caution
Accept a new certificate only when you know the server was set up again. A changed certificate on a
server nobody touched may mean that something else answers at its address.
:::

### Over time



**Over time** shows load, memory and disk per server over a **Period**: **24 hours**, **7 days**,
**30 days** or **12 months**. Each chart shows the mean as a line, the peaks as a band, the limit
(dashed) and where watching starts (dotted), with the state beside the metric's name. On the right:
the **Mean**, the **Peak** (with when) and the **Last** value.

With one server its charts show straight away. With more, each server is a folded line with its last
load, memory and disk, coloured when one is near or past its limit: click it to see its charts. A link
ending in `#history/` and the server's name (for example `/server#history/lab-1`) opens its charts
straight away, handy in a ticket. A new
installation fills the longer periods as samples come in; the page says from when samples are kept.
**No samples in this period.** means the console read nothing in that time.

### Database



The **Database** tab shows the database's name, PostgreSQL version and size with its state, and a bar
for **Database connections** (in use of the most there can be). **Largest tables** unfolds the eight
biggest tables of the portal with their size and rows.

### Restore checks



Every month the server brings the newest backup back next to the running Academy, compares it and
deletes it again. Each check has a protocol to download as evidence; it holds counts and yes or no
only, never the data.

**Settings** is a folded line that says **On** or **Off** and the backup system. Unfolded:

- **Check the backups here:** on, every month the server brings the newest backup of the system below
  back, compares it and deletes it again; a failed check, or none passed for 35 days, opens a ticket.
  It says since when it is on. Off, the installation checks its backups its own way: the server runs no
  restore check, and nothing about backups is reported here or by ticket.
- **Backup system**, with what the server's settings file must name for it:
  - **Borg with borgmatic**: borgmatic's own configuration reaches the repository; the settings file
    names where the database dump lies in the archive.
  - **Borg**: Borg 1 on its own; the settings file names the repository, the passphrase and where the
    dump lies.
  - **restic**: the settings file names the repository, the password and where the dump lies in the
    snapshot.
  - **Own commands**: for any other system, the settings file names three commands of it.

Only Operations and global administrators can change them; the change is in the console's log. The
settings file itself is on the server, not in the console.

Below, each check is a line: its state (**Passed**, **Failed** or **Running**), its evidence number
(REST-year-number), when it ran, whether by the **monthly timer** or **started by hand**, the backup's
time, the checks that failed and the ticket's number. **Protocol** downloads it as a file, for an
audit or a customer who asks.

When there is no check yet, the tab says it runs once the server knows how to reach the backups; an
administrator on the server can start one at once. When the portal is too old to keep restore checks,
the tab says to update it first.

### Installed

What is installed where: names and versions only, nothing about anyone. Nobody types it in here. Every
update of the portal, the console and the website reports its server's list when it has gone through, and a
lab node reports an image's list when it builds it. The security watch checks these lists against the known
advisories.

- **Servers**: one line per server and application (**Portal**, **Console**, **Website**), with the
  packages per ecosystem, the release's commit and when it was **reported**. Opened, it shows the
  **Components** the update put on that server (the Node that runs it, and on the portal's server for
  example gVisor, LiveKit, OpenBao or docling-serve) and the **Packages**: the release's production
  packages (npm) and the Python packages of the portal's document reader.
- **Lab images**: one line per lab node and image version, marked **Active** (what the node runs now) or
  **Older version** (built before, still on the node), and **Organisation's image** for an image an
  organisation built for its own nodes. Opened, it shows the image's packages: Debian packages (by their
  source package), PyPI, npm and Go.

Each list shows its first 200 lines; **Filter packages** finds any by **Name**, **Version** or
**Ecosystem**. "No server has reported yet" means no update has run since this came; it fills with the
next update. A lab image that was built before has no list until it is built again.

### Updates

Updates a person chooses and sends: nothing here happens by itself, and nothing is installed without an
administrator's order. Each server's update helper (installed with its host probe) asks the console once a minute
for the next order, does only that and answers; the console never connects to a server for it (ADR 0029).
Everyone watching reads this tab; only administrators send orders.

One line per server, with how many updates apt offers there and how many are security updates, and how many
open findings of the [Security](/security) watch they fix. Opened, it shows:

- whether its update helper asks ("Update helper asks · last …"). A server whose helper never asked needs its
  probe installed again; an order to a silent server waits until it asks, and expires after 30 minutes.
- **Updates offered**: each package with its version now and the one offered, where it comes from, and the
  advisories its update fixes. **Pick** a package with its box, or **Pick the security updates** (**Pick none**
  clears them). **Preview** asks the server what apt would do with the packages picked: nothing is installed.
- **What installing would do**: the preview's answer, every package apt would change. **Install these**
  installs exactly these versions; if apt would do anything else by then (remove a package, take another
  version), the server refuses the order. A preview is good for 30 minutes.
- **Services**: the server's services. **Restart chosen services** restarts the ones ticked; **Restart server**
  restarts the whole server, which is away for a few minutes. "The server asks for a restart" shows when an update
  needs one. On the database server both wait for the [maintenance window's](/maintenance) lock.
- **Last orders**: what was sent (**Preview**, **Install**, **Restart services**, **Restart server**), its state (**waiting for the server**, **running**, **done**, **refused**,
  **failed**, **expired**), why it was refused, the services' states after a restart and the **Output**.

On a lab node a box above says whether it takes sessions and how many are open. Installing docker, containerd
or runc, restarting their services or restarting the server ends the learners' sessions on it, so those orders
go only to a drained node: click **Drain node** (it takes no new sessions; the open ones end by themselves), wait
until none is open, send the order, and click **Take sessions again** once the update is in. The same switch is
under [Lab nodes](/lab/nodes).

Installing and restarting need you to confirm it's you again (a passkey, or the password and the code) in the
dialog **Confirm the order**, then **Send the order**; a preview doesn't. One order per server at a time. Every
order is in the audit log and in the server's own log (`/var/log/academy-host-update.log`). The server keeps that log, like its
journal and nginx's logs, 30 days.

**Fix** on a finding in a server's own system ([Security](/security), in the row **Server updates**) opens this tab at that server with the
finding's packages picked.

### Post-quantum

Whether each connection our servers make or accept uses the post-quantum key exchange X25519MLKEM768, so
traffic recorded today can't be opened later with a quantum computer (ADR 0035). Everyone watching reads it;
nothing here changes anything.

Where the console learns it:

- every connection the console, the portal API, the relay, the connector host and the lab nodes open is
  recorded with the key exchange it used (written every five minutes; a connection not seen for 30 days
  drops out);
- once an hour the console tries each endpoint: first with the post-quantum exchange alone, then with the
  classic groups third parties may use, and notes which one the other side chose. The endpoints are the public
  addresses the fleet export watches (`FLEET_EXPORTER_TLS`), the console's own address, its **Update port**
  (`HOST_UPDATE_LISTEN`), every third party seen in the records, and a fixed list of known ones (Microsoft
  sign-in and Graph, the AI providers, DeepL, Termly, Stripe, the OVHcloud KMS and others), so the website's
  providers are covered too.

On top the counts: **post-quantum** (green), **to catch up** (amber) and **unknown** (grey), and when it was
**Checked** (**Not checked yet** for a few minutes after the console starts). Below, three folded sections; one
with something to catch up opens by itself:

- **Internal**: our components to our own servers (private addresses and our own host names): the database,
  Redis, the host probes, the lab nodes.
- **External**: our components to third parties. **Postfix** is outgoing mail: it uses what the receiving
  server offers and is not checked, so it stays **Unknown**.
- **Incoming**: connections to our endpoints: each **Public address**, the **Console**, its **Update port**,
  **LiveKit media**, **TURN** and **SSH** on each server.

Each line has its chip (**Post-quantum**, **Catch up** or **Unknown**), the other side, who connects (**Console**,
**Portal API**, **Relay**, **Connector host**, a lab node), the key exchange used, when it was last seen, and
why:

| Reason | Means | What to do |
| --- | --- | --- |
| Uses the post-quantum key exchange | All good | Nothing |
| The handshakes used *group* | A connection agreed on a classic group | If the other side is ours, check its TLS settings; if a third party, see the next line |
| The peer offers only *group* | The provider can't do the post-quantum exchange yet (Microsoft and OVHcloud offer P-256, for example) | Nothing: it is a warning to catch up on; ask the provider, or wait |
| The check got no answer | The endpoint didn't answer the hourly check (a firewall, a host that serves no HTTPS) | Check the address; a host the console only reached on a mail port stays unknown |
| Live media run over DTLS-SRTP | The media of live sessions have no post-quantum exchange yet | Nothing until LiveKit and the browsers have one |
| The TURN relay passes media … | TURN only relays media that are already encrypted | Nothing |
| sshd offers no post-quantum key exchange | That server's SSH server is older or set without it | Add `mlkem768x25519-sha256` to its `KexAlgorithms` (OpenSSH 9.9 or newer) |
| The server's probe doesn't report sshd's key exchange yet | The server's host probe is older | Update the probe with the next update |

A public address also says that old browsers may still fall back to a classic group: that is information,
not a warning. "The portal doesn't record its handshakes yet" means the portal is older than the console: its
components' connections are missing until it is updated. The connections to catch up also show as one line
on [Attention](/attention).

### Tasks

**Install a security update on a server**

1. Open the tab **Updates** and the server's line (or **Fix** on the finding).
2. Pick the packages, or **Pick the security updates**, and click **Preview**.
3. When the preview is **done**, read **What installing would do**, then click **Install these**.
4. Confirm it's you and click **Send the order**. Within a minute or two the order shows **done**.
5. If a service or the server needs a restart, use **Restart chosen services** or **Restart server** (on the
   database server inside the maintenance window).

**Update docker on a lab node**

1. In the node's line on the tab **Updates**, click **Drain node** and wait until no session is open.
2. Preview and install the docker or containerd packages as above.
3. Click **Take sessions again**.

**Find out why the verdict is red**

1. Read the reasons in the box and the red lines below it: they name the server and the value.
2. Open the ticket the line names under [Tickets](/tickets).
3. On the tab **Now**, look at the server's card; on **Over time**, see since when the value rises.
4. Deal with the cause on the server (outside the console). The verdict and the ticket follow by
   themselves at the next read.

**See which version of a package a server runs**

1. Open the tab **Installed**.
2. Open the server's line and type the package's name into **Filter packages**.

**Get evidence of the last restore check**

1. Open the tab **Restore checks**.
2. On the newest line with **Passed**, click **Protocol**.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **No word from the server** and no servers | The console reads no probe: no client certificate yet, or its API stopped | Check the console's API and its next update, as the box says |
| A server is **Silent** | Its last answer is older than 15 minutes | Check the server, its firewall and its probe |
| **Doesn't answer since** … with a certificate error | The server was set up again with a new probe certificate | If expected, **Accept the new certificate** |
| A server is yellow with **Data folders** | A data folder lies outside the data disk | Move it to the data disk on the server |
| "The portal doesn't keep restore checks yet: update it first" | The portal is older than the console | Update the portal |

## Security

Once a day the console checks every installed package against the known advisories and Node's security
releases: on every server (what each update reported, see **Installed** on the server page), in every
lab image a node built, and in every server's own system: its Debian packages, docker and containerd. For
the system the watch asks only about the packages apt offers an update for, and keeps the advisories that
update fixes (Debian lists many it has not fixed, the kernel alone more than a thousand; none of them can be
acted on). A security update no advisory names yet shows as **Debian security update** with its version.
Such a line reads "server (address) · system". The advisories come from OSV (osv.dev), Node's from nodejs.org. Only package names
and versions leave the console, nothing about anyone. A console that isn't the production one doesn't check
by itself; **Check now** works everywhere.

At the top: when the **Last check** ran, how many packages and advisories it read, and how many findings are
open. A problem of the last check (OSV not reachable, the mail not sent) shows below it in red; the next try
follows an hour later. **Check now** (administrators) runs it at once.

**Open findings**: one line per advisory, package and place, the worst first. The colour is how bad the
advisory says it is: **Critical**, **High**, **Medium**, **Low** or **Unknown** (some sources, such as Go's
or Debian's, give none). Opened, a line shows:

- **Advisory**: its name, linked to its page, and its other names (CVE …);
- **Summary**: what it is about;
- **Fixed in**: the versions that fix it, or **No fixed version named yet**;
- **Ecosystem**: npm, PyPI, Go, Debian, or node for the Node runtime;
- **Found**: when it was first seen, when it was mailed.
- **Security builds** (a finding in a platform lab image): the newest security build's verdict on it ("Security
  build v…: fixed", "not fixed", or how far its nodes are), **Build security state** and **Open in Lab → Images**.
  What these do: [Security builds](/lab/images#security-builds).

A finding the next check no longer sees is resolved by itself: the package was updated (the next update of
the portal, the console or the website, or a new image version built on the node), or the place is gone.
**Resolved in the last 30 days** lists them.

**Who gets the mails**: one address per line; left empty, **Every administrator**. **Save** keeps it.
Only **High** and **Critical** findings are mailed, each once, in one mail per check; a **Critical** one
still open after a week once more. Lower ones are only shown here. The mails go out the way
[Mail](/mail) is set.

Findings in an organisation's own lab images (the ones its administrators build on its own nodes) also go to
that organisation, after each check: its administrators see them under Manage → Lab images in the portal and
get a notification once per image with a new high or critical finding (the portal's ADR 0528). They fix them
there, with a new version; nothing changes on their nodes by itself.

### Tasks

**Deal with a finding**

1. Open the line and read **Fixed in**.
2. On a server's system ("· system"): click **Fix** and install the update from the server page's tab
   **Updates**; where the server's automatic security updates are on, it comes in by itself within a day. On a server's
   application: raise the package or the pin in the repository and update that application. In a lab image:
   take the newer template, or make a new version of the image under [Images](/lab/images), and let the
   node build it.
3. The next check resolves the finding; **Check now** does it at once.

**When the mails don't come**

1. Look at the red line under **Last check**: it names the reason.
2. Check [Mail](/mail) and the addresses under **Who gets the mails**.
