---
title: "Lab: environments and references"
area: courses
order: 6.5
---

The Courses team's part of the lab: the environments the platform's courses run their code in, the
catalogue they are made from, and the reference projects with their play-throughs, which check a
course's project path before learners meet it. Global administrators and Courses change these pages;
Auditors read them, with the buttons greyed out. The lab nodes and their images are Operations' part,
on the page "Lab: nodes and images" of this handbook.

## From environment to course

### The chain

1. **The catalogue** ([Catalogue](/lab/catalog)) holds what environments are made from: **bases** (a
   language and its version on top of a lab image, such as PHP 8.4 or Python 3.12), **building
   blocks** (databases, tools, extensions), **resource classes** (S, M, L) and **earlier names** of
   bases. The portal's update brings the stock once; from then on it is kept here.
2. **An environment** ([Environments](/lab/environments)) is a choice from the catalogue: one base,
   building blocks that fit it, a size, how it runs (sessions or single runs), a preview and the kinds
   of tests its milestones may use. The console turns the choice into an image's recipe: the base's
   image, the blocks' lines in the catalogue's order, and the relay for the preview. The same choice is
   always the same image.
3. **Versions:** a changed choice is a new version. Courses and tasks that pinned an earlier version
   keep it, so a change never breaks a running course.
4. **The image is built on the nodes.** Every lab node that runs the base's language builds the
   version's image for itself. That needs the language's lab image and the relay on the node, which
   Operations chooses under Lab → Images. The environment's image is **Image built** once one node has
   built it, and **Image failed** while none has and one failed.
5. **Courses use it.**
   - The platform's courses and topics: a topic of the course factory names its lab environment
     ([Topic kits](/kits), part *Lab environment*).
   - **Templates** (environments marked **A template others start from**) are what organisations
     start from: their trainers pick them for class tasks, and new lab projects can be made in them,
     once their image is built. Organisations make their own environments from them in the portal.
6. **A learner's session** then runs on a node of the learner's pool that has the environment's image
   (the page "Lab: nodes and images" explains how a session finds its node).
7. **Reference projects** ([Reference projects](/lab/references)) are projects with milestones
   that reference authors build in the portal's lab. **Play-throughs**
   ([Play-throughs](/lab/playthroughs)) run over them: a control run checks each milestone's
   reference solution, an agent run lets a language model work through the milestones as a learner
   would.

### An environment's image, step by step

| State | What it means | What to do |
| --- | --- | --- |
| **Image waiting to be built** | The version is new; no node has taken its image yet. | Wait. If it stays, the nodes may lack the base's language (ask Operations). |
| **Image being built** | A node builds it now. | Wait. |
| **Image built** | At least one node built and tested it; courses can run in it. | Nothing. |
| **Image failed** | It failed on a node and no node has built it. The error shows when you open the environment. | Fix the cause (the catalogue, or the node's build proxy with Operations), then **Build again**. |

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Global administrator, Courses | Environments, Catalogue, Play-throughs, Reference projects | Creates environments and versions, asks for rebuilds, edits the catalogue, starts and stops play-throughs, names reference authors |
| Auditor | All four pages | Nothing |
| Operations | Not these pages | Pairs the nodes and puts the lab images on them (Lab → Nodes, Lab → Images) |

## Environments

**Where:** Lab → Environments



**Lab environments**: "What courses' code runs in: a base image, building blocks, a size, a preview. A
changed choice is a new version; courses that pinned an earlier one keep it. A node builds each new
image." The page shows the platform's own environments; organisations' own ones stay with them.

### The list

Above the list:

- the search field **Find an environment**, which finds environments by title, key, description, base
  or building block;
- the chips **Template**: **All**, **Templates** (only those marked as templates) or **Not templates**;
- the count of environments shown, and **+ New environment**.

Templates come first, then by title. Each environment is one line: its title, its key, **Template**
if it is one, and "Version …" (with "… versions" when there are more), followed by its image's state:
**Image waiting to be built**, **Image being built**, **Image built** or **Image failed**. "No
environments yet." while there are none.

Click a line to see its choice (base + blocks · size · preview), its description, the image's error
after a failure, and when it last changed.

An environment's image builds on a fixed version of its base: the one a lab node runs when the version is
made (the portal's ADR 0517). Courses that started on it keep it, also when a newer base comes. While no
node runs the base yet, the line says "Base version not fixed yet: …": the portal fixes it at its next
refresh, as a new version of the environment, and nothing is needed from you.

The buttons on a line:

- **Change** edits the title, the description and the template mark in place (no new version).
- **Save as a new version** opens the choice with the latest version filled in.
- **Build again** (after **Image failed**) asks the nodes for the image again.
- **Build the built image again** (after **Image built**) rebuilds an image that is built: on purpose
  only, e.g. once a fix in the catalogue's recipe should reach it. Both set the image back to **Image
  waiting to be built** and clear what each node had of it, so every node that runs the base builds it
  anew, those that had it built too.

### Create an environment



1. Click **+ New environment** above the list. The pop-up **New environment** opens.
2. Enter the **Key**: lower-case letters, digits and hyphens, at most 60; it can't change later. Enter
   the **Title** and, if you want, a **Description**.
3. Tick **A template others start from** if organisations should be able to start from it (see *The
   chain*). Leave it off for an environment only the platform's courses use.
4. Choose the **Base image**: the bases of the catalogue (PHP 8.4, Python 3.12, Node.js 26, Go 1.25,
   Java 25, PowerShell 7.4 in the stock).
5. Choose the **Size**, shown as "key: CPUs, memory": in the stock **S** (1 CPU, 1024 MB), **M** (2
   CPUs, 2048 MB) and **L** (2 CPUs, 4096 MB). A session takes places on a node: one for S or M, two for
   L, and more when its databases need more memory than an M has.
6. Choose how it **Runs as**:
   - **A session on demand**: the learner opens a session with an editor and terminal that stays until
     it is idle.
   - **Single runs only**: each run starts, runs the program and ends. A development server or a
     database needs a session.
7. Choose the **Preview**, what the learner sees of the program besides the editor:
   - **Output only**: only what the program prints.
   - **Web server per request**: a web server answers each page request (PHP's built-in server in the
     PHP base). Give its **Port** (1024–65535; empty takes the base's, else 8080).
   - **Development server**: a server that keeps running in the session, such as a Node.js development
     server, on its **Port**. Needs **A session on demand**.
   - **Built files**: the files the project builds, shown as pages.
   - **Terminal**: a terminal.
8. Tick the **Building blocks**: only those that work with the chosen base are offered (MariaDB,
   PostgreSQL, Redis, SQLite, Git and, for PHP, Composer, PHPUnit, Xdebug and PHP intl, for Python,
   pytest, in the stock). The order you tick them in doesn't matter.
9. Tick the **Tests** the course's milestones may use: `io` (the program's output for an input), `http`
   (requests to the preview), `unit-junit` (unit tests with JUnit reports), `browser-e2e` (tests in a
   browser) and `static` (checks of the files).
10. Click **Check the choice**: "Needs … MB, … places. Image academy-env/…:latest." or what is wrong.
11. Click **Create**. Version 1 is saved, and its image waits for a node.

### Change an environment's choice

1. Click **Save as a new version** on its line. The pop-up of the same name opens with the latest
   choice filled in.
2. Change the base, size, preview, blocks or tests, and use **Check the choice** if you like.
3. Click **Save as a new version**. If the choice resolves to the latest version's image, no version
   is made and the pop-up says "Nothing changed: the latest version already is this choice."
4. Courses and tasks that pinned the earlier version keep it; choose the new one there where it should
   apply.

To change only the words, click **Change**: the pop-up has the **Title**, **A template others start
from** and the **Description**, and **Save**.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "There is an environment with this key already." | The key is taken. | Choose another key. |
| "A building block doesn't work with this base image." | A ticked block doesn't list this base. | Untick it, or add the base to the block in the catalogue. |
| "Two of the building blocks can't be combined." | Two blocks conflict. | Choose one of them. |
| "A development server or a database needs a session, not single runs." | **Single runs only** with **Development server** or a database. | Choose **A session on demand**. |
| "The preview's port is taken by a service." | The preview's port is a database's port. | Choose another **Port**. |
| "There is no such base image." / "There is no such building block." | It was archived in the catalogue meanwhile. | Choose another, or take it out of the archive. |
| "The image is built already." | **Build again** on a built image without meaning it. | Use **Build the built image again** if you mean it. |
| **Image waiting to be built** for long | No node runs the base's language. | Ask Operations to put the language's image and the relay on a node (Lab → Images). |
| **Image failed** | The build or its smoke test failed on a node; the error shows when you open the line. | Fix the cause, then **Build again**. |

## Catalogue

**Where:** Lab → Catalogue



**Environment catalogue**: "What new lab environments are made from: bases, building blocks, resource
classes and earlier names of bases. The portal's update brings the stock once; from then on it is kept
here. A change applies to environments made after it; those made before keep theirs." The portal
reads the catalogue again within about 30 seconds of a change: for new environments and versions, the
organisations' own environments, the course factory's checks and its course planner.

**New entry** at the top right adds an entry of the tab that is open. The tabs, each with a count of
offers (newer templates, and templates not in the catalogue):

- **Bases**: "A base: the lab image it builds on (from), its language and version, its preview,
  actions, tests, editor modes and its smoke test."
- **Building blocks**: "A building block: its Dockerfile lines per base (or * for every base it works
  with), the bases it works with, its services and its smoke test. The position is the order blocks
  are applied in."
- **Resource classes**: "The sizes of a session class (S, M, L): CPUs, memory, disk and how many places
  it takes."
- **Earlier names**: "An earlier key of a base, so environments stored with it still find it." The
  stock has one: `node-22` → `node-26`.

### The entries



Each entry is one line: its key and title (for an earlier name, "→" and the key it points to), the
marks **newer template** and **archived**, and "position … · changed …". "No entries of this kind yet.
The portal's update writes the stock after the console's update …" means the portal's update hasn't
run since the console's; run it again.

- **Edit** opens the entry as JSON (below).
- **Take the newer template** (with **newer template**): the portal's update brought a changed stock
  entry; this replaces the entry's data and position with the template's.
- **Archive** asks first: "New environments can't use … any more; those made with it keep theirs."
  **Take out of the archive** brings it back.
- **Templates not in the catalogue**: stock entries the catalogue lacks, each with **Add … from its
  template**.

### Edit or add an entry



1. Click **Edit** on the entry, or **New entry** for a new one on the open tab. The pop-up says "The
   entry as JSON. It is checked by its kind, and every base must still resolve with it."
2. For a new entry, enter the **Key** (letters, digits, dots and hyphens, at most 60; bases and blocks
   in lower case, and the same key as inside the JSON).
3. Set the **Position**: the catalogue's order, 0 to 10000 (new: 1000). Blocks are applied in it, so it
   is part of each environment image's recipe.
4. Change the **Entry (JSON)**. What it holds, by kind:
   - a base: `key`, `title`, `language` (python, javascript, go, java, powershell, php, cobol or
     workplace), `version`, `preview` (`kind` and `port`), `actions` (name → command, e.g. `run`), `tests`,
     `editor` (the editor's modes), `from` (the lab image it builds on, e.g. `academy-lab/php:latest`) and
     `smoke`; optionally `services` (as a block's, started before the blocks' services; the workplace lab's
     app) and `modelBridge` (`true`: sessions reach the AI model through the relay, see the lab handbook's
     "The workplace lab");
   - a block: `key`, `title`, `kind` (service, tool or extension), `bases`, `conflicts`, `memoryMb`,
     `recipe` (Dockerfile lines per base key, or `*` for all), optional `services` (name, port and
     the commands to init, start, check, dump and restore it) and `smoke`;
   - a resource class: `cpus`, `memoryMb`, `diskMb` and `places` (only the keys S, M and L are used);
   - an earlier name: `{"to": "<key now>"}`.
5. Click **Save**. Environments made before keep their image; only new environments and versions
   use the change.

:::caution
A base's `from` must name a lab image the nodes have. A changed block or position gives every new
version that uses it a new image, which each node then builds.
:::

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "That isn't valid JSON." | The text isn't JSON. | Fix the commas, quotes and brackets. |
| "The entry doesn't fit its kind." | A field is missing, unknown or out of range. | Compare with an entry of the same kind. |
| "The entry's key and the key in its JSON differ." | `key` in the JSON isn't the entry's key. | Make them the same. |
| "With this change a base wouldn't resolve any more." | The change (or archiving) breaks a base, e.g. a block's lines for it. | Undo that part, or change the base too. |
| "There is no template for this entry." | The stock has no such entry. | Nothing to take. |

## Play-throughs

**Where:** Lab → Play-throughs



"Control and agent runs over the course team's reference projects, and how each milestone went: start
one, let it go on past its cost cap, or stop it." The list shows the newest 50 runs. Opened from a
project's **Play-throughs** link under [Reference projects](/lab/references), it shows only that
project's newest 20: "Only the runs of … (the newest 20)." with **Show every run** to see all again.

- **Control run**: each milestone's reference solution must fail before and pass after it. It shows
  that the milestone's tests check what they should.
- **Agent run**: a language model works through the milestones, with some tries per milestone. It shows
  whether the milestones can be done from what they say. It spends the platform's AI up to its cost
  cap.

### The list

Above the list, the chips **Status**: **All**, **Under way** (queued, running or waiting), **Passed**,
**Failed** and **Cancelled**, each with its count, and **+ Start a play-through**.

Each run is one line: the project's title, its status (**Queued**, **Running**, **Waiting**,
**Passed**, **Failed** or **Cancelled**), the run's kind, "… € of … €" (spent of its cap), "Started …"
and "finished …". Why a run waits, or its error, shows in amber below. "No play-throughs yet." while
there are none.

- **Waiting** at its cap: enter a **New cost cap (€)** above what it spent (at most 20; it starts at
  twice the old cap) and click **Go on**. The run is queued again.
- **Stop** cancels a run that is queued, running or waiting.

Click a run to see its **Milestones**, each **passed**, **not passed** or **open**, and its log.

### Start a play-through



1. Click **+ Start a play-through** above the list. The pop-up says "The portal runs it in a copy of
   the project, as the project's owner. An agent run spends the platform's AI up to its cap."
2. Choose the **Project** from those the list already shows, or enter **Or another project's id**
   (**The project's id** while the list is empty). Each reference project's id is on its line under
   [Reference projects](/lab/references).
3. Choose the **Run**: **Control run** or **Agent run**.
4. For an **Agent run**, set the **Tries per milestone** (1 to 5, 3 at first) and the **Cost cap (€)**
   (0.1 to 20, 2 at first), and tick "Start an agent run? It may spend up to … € of the platform's AI."
5. Click **Start a play-through**. While the portal sets it up the button says "Starting…"; then the
   run shows in the list.

The original project stays as it is: the run works in a copy.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "The project has no lab environment." | The reference project has no environment. | Its author chooses one in the portal's lab. |
| "The project has no milestones to play through." | It has no milestones. | Its author adds them. |
| "A play-through of this project is running already." | One project runs one play-through at a time. | Wait, or **Stop** the other. |
| "That is gone." | No project has that id. | Copy the id from [Reference projects](/lab/references). |
| "The new cost cap must be above what the run has spent." | **New cost cap (€)** isn't above the spent amount. | Enter more. |
| "The play-through isn't waiting." / "The play-through is finished already." | It moved on meanwhile. | Reload the page. |
| "The portal hasn't finished yet. It goes on; look again in a while." | The portal took longer to start it. | Look at the list again later. |

## Reference projects

**Where:** Lab → Reference projects



"The lab's reference projects, which play-throughs check before learners meet a course's project path.
The reference authors build them in the portal's lab (the lab without Pro): platform accounts named
here. The console's people have no portal account." The tabs **Projects** and **Authors** show their
counts.

### Projects tab

Each reference author's projects (not those in the bin), the newest first, at most 200: the title, its
language, "… milestones", the environment it runs in (or "no environment"), "by …" and when it
changed, a link **Play-throughs** that opens [Play-throughs](/lab/playthroughs) with only this
project's runs, and the project's id. Copy the
id into **Or another project's id** when you start a play-through for it. "No reference projects yet."
while there are none.

### Authors tab



The reference authors: name, email, "… projects" and "since …". "No reference authors yet." while there
are none.

To name a reference author:

1. Make sure the person has a platform account (one without an organisation) with a second step (an
   authenticator app or a passkey). They set that up in the portal under My account.
2. On the **Authors** tab, enter the account's email in **Email of a platform account** and click
   **Add**.
3. The account can now build reference projects in the portal's lab, sessions included, without Pro.

**Remove** asks first ("Take … out of the reference authors? Their projects stay theirs.") and takes
the account off the list; its projects then no longer count as reference projects.

| What you see | Why | What to do |
| --- | --- | --- |
| "No platform account has this email. …" | The email has no account, or the account belongs to an organisation. | Ask the person for the email of their platform account. |
| "This account has no second step yet (authenticator app or passkey). …" | The role needs a second step. | The person sets one up under My account in the portal; then add them again. |
