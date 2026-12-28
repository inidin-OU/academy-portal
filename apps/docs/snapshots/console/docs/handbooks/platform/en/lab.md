---
title: "Lab: nodes and images"
area: operations
order: 3.7
---

The lab is where learners' code runs: single runs from an exercise, and lab sessions with an editor, a
terminal, databases and a preview. None of it runs on the portal's servers. It runs on **lab nodes**,
servers of their own that start every run and every session in a container under gVisor, without
network. This page is for Operations: the nodes, the images they build and run, and the cleanup of old
own projects. What courses run in (environments, the catalogue, play-throughs and reference projects)
is the Courses team's part of the lab, on the page "Lab: environments and references" of this
handbook.

## How the lab fits together

### The chain

1. **A lab node** is a server (AlmaLinux, Rocky or RHEL 9 or 10, Debian 12 or 13, or Ubuntu 24.04). It
   is installed from its own repository, `https://github.com/inidin-OU/academy-lab-node`: `git clone`, then `sudo
   ./install.sh` in the checkout. The installer sets up Docker, gVisor and the node's agent, and at the
   end shows a **pairing code**. You paste the code into the console (Lab → Nodes → **+ Add a node**);
   the console hands the node what it needs to join the portal, and the node joins by itself. From
   then on it reports itself every few seconds (its heartbeat): its load, memory, disk, sessions, the
   images it has and the languages it can run.
2. **Each node belongs to a pool.** The **Shared pool** serves everyone: free learners, Pro and every
   organisation without nodes of its own. An organisation can have a pool of its own: nodes paired
   with the organisation as their pool, which it ordered as an add-on or got with its plan. Once an
   organisation has a node of its own, all its sessions go to its own pool, never to the shared one.
3. **Lab images** are what runs and sessions start from. The console keeps them only as recipes: a
   Dockerfile, a few small files and a smoke test, in versions. The first ones come from templates:
   the portal's checkout has a recipe per language in `infra/lab-images/` (cobol, go, java, javascript,
   php, powershell and python, plus relay, the small program a session's preview goes through, and
   workplace, the workplace lab's app). The
   portal's update reads them into the console's database and makes one image from each template,
   once. After that the images are yours: an update only refreshes the templates, and a newer template
   is an offer you take or leave ([Images](/lab/images), tab **Templates**).
4. **Images are chosen per node.** Under [Images](/lab/images) you choose, for each image, which
   version each node is to have. The node builds that version itself, runs its smoke test under gVisor
   without network, and only then uses it; the version before keeps running until then. Built images
   live only on the nodes; nothing is built anywhere else.
5. **A node runs a language** once it has built that language's image (`python` for Python, and so
   on). Its heartbeat then lists the language.
6. **Environments** (Lab → Environments, the Courses team's page) are what a course's code runs in: a
   base from the catalogue (Python 3.12, PHP 8.4 …) with building blocks such as a database, a size and
   a preview. Each environment version has an image of its own, built on top of the language's image
   and the relay. Every node that runs the base's language builds it for itself.
7. **Courses and classes** use environments: the course team picks them for the platform's courses and
   topics, and trainers in the portal pick the platform's templates (or their organisation's own
   environments) for class tasks.

### How a learner's session finds a node

When a learner opens a session in a course or class project, the portal:

1. takes the pool: the organisation's own pool if the project belongs to an organisation that has a
   node of its own, else the shared pool;
2. in the shared pool, checks the organisation's plan and the resource classes its administrators
   allow;
3. picks a node of that pool that is **Active**, is up (a heartbeat in the last 30 seconds), has the
   environment's image and enough free memory: the one with the fewest sessions first;
4. if there is none, refuses the start ("no lab node has room for a session now; try again in a
   minute") and counts it as a refused start of the pool.

Single runs work the same way: a node takes the oldest waiting run of its pool in a language its
heartbeat lists. Free learners' code runs only on remote nodes of the shared pool, as the lab policy
under [Settings](/settings), tab **Defaults**, allows.

:::caution
An organisation with nodes of its own has no fallback. If its nodes are down, drained or lack the
course's image, its learners' sessions are refused, even when the shared pool has room.
:::

### What a node does with its images

| Step | Who | What happens |
| --- | --- | --- |
| Choose a version | You, under [Images](/lab/images) | The node is to have that version: state **waiting**. |
| Build | The node, at its next look | It builds the version beside the running one, through its build proxy if it has one: **building**. |
| Test | The node | The smoke test runs in the new image under gVisor, without network, as nobody. |
| Use | The node | Passed: the new version **runs**. Failed: **build failed**, and the version before (if any) keeps running. A failed build isn't tried again by itself. |
| Rebuild | You (**Build again**) | The same version is built anew. Nothing is rebuilt by time. |
| Keep for courses | The node | A course keeps the version it started with: the node also keeps, or builds, older versions running courses still use (see [Running courses tab](/lab/images#running-courses-tab)). |
| Drop | You choose **— not on this node** | **being dropped**: the node removes the image once no container uses it. |

### Where organisations meet the lab

- Learners and trainers see sessions and runs, never nodes. A refused start tells them to try again in
  a minute.
- An organisation on Business or Enterprise may order a lab node of its own as an add-on. The order
  waits on the **Ordered** tab of [Nodes](/lab/nodes) until you set up its server.
- An organisation may build its own lab images, for its own nodes only, once you allow it: the switch
  on the organisation's **Lab** tab under [Organisations](/organisations), described in this handbook
  under Organisations → Own lab images. Its administrators then work under **Manage → Lab images** in
  the portal. Its images never show on [Images](/lab/images) and never go on the shared pool's nodes.

### The workplace lab

The workplace lab (the portal's ADR 0549) is an office in a session: mail, a calendar, contacts, files and an
AI assistant whose every step learners see in a log. Mail never leaves the session; what would go outside the
company lands in a folder "External – not delivered". Scenarios are YAML files in the project, written by
trainers. It is meant for **organisations' classes**: trainers use it in class tasks; the platform's own
on-demand courses don't.

It is the catalogue's base **workplace-1** (Lab → Catalogue, Bases tab) on the image **workplace**. Before a
class can use it, Operations and Courses each do their part:

1. **The relay's new version** (Operations): the assistant reaches the model through the relay's listen
   mode (the model bridge, the portal's ADR 0548). Take the newer **relay** template under
   [Images](/lab/images) → **Templates**, and put the new version on every node that is to run the workplace
   lab. On a node with the old relay the session starts, but its assistant reaches no model.
2. **The nodes updated** (Operations): a session with the model bridge goes only to a node that speaks the
   newer protocol (see "Pair a node again, update a node" below). While only older nodes would take it, a
   start is refused with "this environment needs a lab node with the model bridge; its nodes need an update
   first" (`lab_node_outdated`).
3. **The image workplace** (Operations): the portal's update makes it from its template, once, like every
   new template; put it on those nodes. Its smoke test checks the image's example scenarios.
4. **The environment** (Courses): an environment on the base workplace-1 (size M; the preview shows the
   office). Its image builds on the relay version the nodes run when it is made, so make it once the new
   relay is on them.

The assistant uses the AI of whoever runs the class: an organisation's own AI for its classes, with a budget
per session and per learner and day that the course can change. A session without an AI connection still
works; the assistant then says that no AI is connected.

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Global administrator, Operations | Nodes, Images, Old own projects | Pairs, drains and removes nodes; makes images and versions, chooses the version per node, sets build proxies; deletes old own projects |
| Global administrator, Courses | Environments, Catalogue, Play-throughs, Reference projects | Everything on those pages (the Courses part of the lab) |
| Auditor | All lab pages | Nothing: the buttons are greyed out |

Operations doesn't see the Courses pages, and Courses doesn't see these. A new kind of environment
needs both: the language's image on the nodes (Operations) and the environment itself (Courses).

## Nodes

**Where:** Lab → Nodes



The servers lab sessions run on, by pool, and what is needed to add more. The page has three tabs:
**Nodes**, **Ordered** (only once the portal keeps organisations' add-ons) and **Joins**. Beside each
tab's name is a count: the nodes (amber when one of them is down), what waits on **Ordered**, and the
open joins.

### Nodes tab: pools

**Pools** has one line per pool that has nodes: **Shared pool**, or the organisation's name for an
organisation's own pool. The line reads, for example, "2 of 2 nodes up · sessions now: 12 · images
running: 7 · learning hours this month: 56.6 · peak 26 · refused starts: 3 · median start 10 s":

- **nodes up**: of the pool's **Active** nodes (draining ones aren't counted), those with a heartbeat
  in the last 30 seconds.
- **sessions now**: the sessions the up nodes report.
- **images running**: the lab images built and running on the pool's active nodes, each counted once.
- **learning hours this month**: how long sessions on the pool's nodes were open and ready this month,
  added up.
- **peak**: the most sessions at once in the pool this month.
- **refused starts**: starts this month that found no node with room. More than a few mean the pool
  needs another node, or its nodes lack an image.
- **median start**: the middle of the times from asking for a session to its being ready, this month.
  It is left out while there were no sessions.

### Nodes tab: the nodes

Under **Nodes**, each node that isn't removed is one line, the shared pool's first, then by
organisation and name:

- Its name, its status (**Active** or **Draining**; a node set to **Removed** leaves the list) and
  whether it is **Up**, **Silent since** a time (no heartbeat for 30 seconds) or **Never seen**
  (joined, but no heartbeat yet).
- Its pool, and "… % available this month": the share of this month's minutes (or of those since it
  was added) with a heartbeat.
- Its values from the last heartbeat: **CPUs**, **load** (the one-minute load average), **memory %**
  and **disk %** used, **sessions** now, and "images running: … of …": of the images chosen for it under
  **Lab → Images**, those it has built and runs. Then its release (the commit of the lab node's checkout it runs) and its address in the
  private network.
- Its sandbox as it reports it: **gVisor sandbox** with its gVisor release, or **no gVisor sandbox
  (process)**. "Doesn't report its sandbox yet" means its agent is older than 23.11.2026; it updates
  itself within minutes. "The main server's node: its deploy sets it up." marks the old node on the
  portal's main server, from before nodes had their own repository; remove it.
- **Must join again**, in red: a node in the tunnel without its preshared key. Since the post-quantum
  update the portal leaves such a node out of the tunnel, so it gets no work. A red note above the
  list counts them. For each: **Remove** it, add it again under the same name (**+ Add a node**, a new
  join token), and run the join command shown on the node (`sudo ./install.sh --tunnel lj_…`).

Above the list is **+ Add a node** (see *Pair a new node*). Where the portal has no door for lab nodes
yet, a note stands there instead: "The portal has no door for lab nodes in the private network yet:
joins can't be made." (see *When something doesn't work*).

The buttons on a node's line:

- **History** opens the node's details below its line (next section) and closes them again.
- **Drain**: the node takes no new sessions or runs; what runs on it finishes. Use it before
  maintenance or before removing a node. **Bring back** makes a draining node **Active** again.
- **Remove** asks first: "Remove the node …? It gets no more work, and the portal no longer trusts its
  certificate." The node then gets no work, its token stops, its certificate is dropped and a
  self-hoster's node leaves the tunnel. The console can't undo it: to use the server again, pair it
  again (below).

:::tip
Drain a node first and wait until it reports 0 sessions, then remove it: removing doesn't wait for
learners to finish.
:::

### A node's history



**History** shows, for a node in the private network or the tunnel:

- **Images on this node**: each image chosen for it, with its state (**runs**, **waiting to be
  built**, **building**, **build failed**, **being dropped**), "runs v…" for the version it runs, "is
  to have v…" while a newer one waits, and when it was built and how large it is. "keeps v… for
  running courses" names the older versions it keeps for running courses, in amber with "(build failed)"
  after one whose build failed (build it again under **Lab → Images**). An organisation's
  own image says "(the organisation's)". "No image is chosen for this node yet." until you choose one
  under **Lab → Images** (an image → **Nodes**).
- **Read the host now** reads the node's host probe at once instead of at the next five-minute round,
  and its images as they are now. Below the button: when it was read, its CPUs, load (1, 5 and 15
  minutes), memory and uptime, each disk's free space, its services (amber when one isn't active),
  and the commit it runs. "The host probe didn't answer: …" gives the error (often the firewall: port
  9100 from the console's server); without the console's probe certificate (HOST_PROBE_CERT_FILE) or
  a private address only the images are read, and it says so. Sessions and languages come with the
  node's heartbeat every few seconds anyway.
- Where it keeps its images, e.g. "Images in /data/docker: 782.5 GB free of 931.3 GB · 14.5 GB used by
  images". Below 100 GB free the line turns amber and says how to move the images to the data disk:
  "Little room for images: set DATA_DIR to the data disk when installing (an installed node: sudo
  deploy/data-dir.sh move /data)." That is done in the node's shell, not in the console. "Where the
  node keeps its images: not reported yet" means its agent is older than 26.11.2026.
- "Which images the node builds and runs is chosen under **Lab → Images**", with a link there.

Below, choose the period: **24 hours** and **7 days** show the values per minute, **30 days** and **13
months** per hour (the hour's average load and memory, its highest disk use and most sessions). The
table has the columns **When**, **Load**, **Memory %**, **Disk %** and **Sessions**, with at most 48
rows spread evenly over the period. "No values in this period." means the node sent nothing then.

### Ordered tab



**Lab nodes ordered by organisations**: each order waits here for a server of its own, with the
organisation, "ordered …", its price ("… a month" or "… a year") and a link to its ticket (**Ticket
#…**), which opens it under Support. Below each: "Make a join with the pool … for its server." Nothing
is charged yet: the portal starts billing the node once it is active in the organisation's pool. With
nothing waiting: "No lab node waiting."

**Given with a plan set by hand** lists organisations whose plan, set by the platform's team under
[Organisations](/organisations) (its plan), includes lab nodes. No order says so, but each still needs
a server in the organisation's pool. Each line shows "… given, … bought, … in its pool", "plan until …"
when the plan ends, and "… still without a server" (amber) or "all have a server". Bought nodes count
on top of the given ones.

**Ended, server still there** lists add-ons that ended in the last 60 days while their node is still in
the lab: the organisation, the node's name and status, "ended …" and the ticket. Drain the node, remove
it, and give the server back.

### Joins tab



**Joins for new servers**: "Our nodes in the private network join by the pairing code their installer
shows. A self-hoster's node through the tunnel gets a one-time token for the installer instead, good
for 24 hours."

The list shows the open joins: the node's name, its pool and "until …". A join made by pairing is used
by the node within seconds and leaves the list; one that stays was made for the tunnel, or its node
never used it. **Revoke** drops an open join, so its token no longer works. "No open joins." when there
are none.

### Pair a new node



1. On the new server, as root (in the server's shell, not in the console): clone the lab node's
   repository (`git clone <its address> /srv/Academy-lab-node`), go into the checkout and run `sudo
   ./install.sh`. The installer asks for the machine's private address, the portal servers' private
   addresses, the data folder (answer the data disk, e.g. `/data`) and, if you want the server's
   status in the console, the console's probe certificate. At the end it shows a pairing code `lp1_…`,
   good once for an hour.
2. In the console, open [Nodes](/lab/nodes) and click **+ Add a node** (on the **Nodes** or the
   **Joins** tab). The pop-up **Add a node** opens: "Install the node once with sudo ./install.sh from
   the lab node's checkout … At the end it shows a pairing code: paste it here."
3. Paste the whole line into **Pairing code**.
4. Enter the **Node name**: lower-case letters, digits and dashes, at most 40, starting with a letter or
   digit, e.g. `lab-shared-4`. No other node that isn't removed may have it.
5. Choose the **Pool**: **Shared pool**, or the organisation whose own node it is (for an ordered
   add-on, the organisation that ordered it).
6. Click **Pair**. The console connects to the node, checks the node's certificate against the code
   before it sends anything, and hands the node a join token, the door's address and the lab CA. The
   pop-up says "Paired with … The node joins now and shows under Nodes within a few minutes."
7. Wait until the node shows **Up** under **Nodes**. On the server, `journalctl -u academy-lab-pair -u
   academy-lab-agent` shows what it does.
8. Choose its images under [Images](/lab/images): at least **relay** and the languages it is to run. A
   node with no images runs nothing.

If the node can't be reached, refuses, or the code has expired, no join is kept: run the installer
again for a new code. The installer's own questions were not checked against a real server for this
handbook; the README of the lab node's repository is the reference.

### A self-hoster's node through the tunnel

Where lab nodes reach the portal over the internet, they go through a WireGuard tunnel instead. There
is no pairing: the pop-up **Add a node** has only **Node name** and **Pool**, and **Make a join** shows
one command with a one-time token, `sudo API_HOST=… ./install.sh --tunnel lj_…`: "Run this as root on
the new server. It holds the token and is shown only now." Run it in the lab node's checkout on the new
server; the token is good for 24 hours, and its join stays on the **Joins** tab until the node used it.

### Pair a node again, update a node

- **A new certificate, or a node you removed:** run `sudo ./install.sh --pair-again` on it (its old
  settings are kept aside on the server) and pair it with the same name.
- **Update a node:** on the server, `sudo git -C /srv/Academy-lab-node pull --ff-only`, then `sudo
  /srv/Academy-lab-node/install.sh`. The node keeps its token and certificates; a new release that
  doesn't keep running is switched back to the one before. When the portal and the nodes change their
  protocol, the portal is updated first; a node that speaks another version gets no work until it is
  updated too.
- **A node installed from the portal's checkout before:** clone the lab node's repository on it and run
  its `install.sh`. It moves over without pairing again.

### Set up an ordered lab node

1. Set up the server for the organisation (in the provider's dashboard; not part of the console).
2. Pair it (above) with the organisation as its **Pool**.
3. Choose its images under [Images](/lab/images): **relay** and the languages of the organisation's
   courses.
4. Once the node is active in the organisation's pool, the portal adds it to the organisation's
   subscription and charges it from then on, and the order leaves the **Ordered** tab.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "The portal has no door for lab nodes in the private network yet: joins can't be made. …" instead of **+ Add a node** | The console's settings have neither the portal's door for lab nodes (`PORTAL_LAB_DOOR_URL` with `PORTAL_LAB_DOOR_CA_FILE`) nor a tunnel (`PORTAL_LAB_TUNNEL=true`). The console's update copies them from the portal's settings. | The portal's deploy opens the door (`ACADEMY_LAB_NODES=internal`); then run the console's update, which copies the door's address and its lab CA. |
| "That is no pairing code. Copy the whole lp1_… line the node's installer showed." | Part of the line is missing, or it isn't a pairing code. | Copy the whole line again. |
| "The pairing code has expired. Run the installer on the node again for a new one." | The code is older than an hour. | Run `sudo ./install.sh` on the node again. |
| "The node can't be reached. Is its installer still waiting (within the hour), and is port 7071 open to this server?" | The node's pairing service isn't running any more (a reboot, the hour is over), or a firewall blocks the console's server. | Run the installer again; check the node's firewall (`sudo academy-network check`). |
| "The server at that address isn't the node that showed this code: its certificate differs. Nothing was sent." | Another server answers at that address. | Check the address; run the installer on the right server. |
| "The node refused the pairing." | The code was used already, or the node refused it (five wrong tries end its pairing service). | Run the installer again for a new code. |
| "The console doesn't have the door's lab CA yet. …" | `PORTAL_LAB_DOOR_CA_FILE` is missing in the console's settings. | Run the console's update after the portal's. |
| "Pairing works in the private network only; …" | A pairing code was sent where nodes join through the tunnel. | Make a join with its token instead. |
| "The console doesn't know the portal API's address yet." | A tunnel's join needs `PORTAL_API_URL`, which the console's update copies from the portal. | Run the console's update. |
| "There is a lab node with this name already." | A node that isn't removed has this name. | Choose another name, or remove the old node first. |
| A node shows **Silent since …** | No heartbeat: the server is down, its agent stopped, or it lost its network. | Look at the server (`journalctl -u academy-lab-agent`). |
| Many **refused starts** | No node of the pool had room, or none had the course's image. | Add a node, or choose the missing images for the pool's nodes under [Images](/lab/images). |
| "Little room for images …" | Docker keeps the images on the system disk. | Move them to the data disk on the node (`sudo deploy/data-dir.sh move /data`). |

[Images](lab.images.section.md)
