## Images

**Where:** Lab → Images



The images lab sessions and courses run in, as recipes: a Dockerfile, a few small files and a smoke
test. A node builds the version chosen for it, tests it under gVisor without network, and runs it only
once that passed; the version before keeps running until then. Nothing built is kept here, only the
description. **New image** at the top right makes another one. While a build waits or runs, the page
reads itself again every 10 seconds.

The tabs: **Images** (its count: images that failed to build on a node), **Templates** (its count:
images whose template is newer), **Build proxy** and **Running courses**.

### Images tab

After a portal update there is one image per template: cobol, go, java, javascript, php, powershell,
python and relay, each at v1. Each image is one line with its name (and its key in brackets when they differ)
and these marks:

- **v…**: its newest version.
- **newer template**: the portal's update brought a newer template of it (see *Take a newer
  template*).
- **failed on …**: on how many nodes the chosen version failed to build.
- **archived**: it gets no new versions and goes on no node.
- "runs on … of … nodes it is chosen for".

"No images yet. The portal's update makes the first ones from its templates …" means the portal's
update hasn't read them yet. It needs the console's update first; if they were updated the other way
round, run the portal's update again.

### An image's nodes and versions



Click an image's line to open it.

- **New version** opens the newest version's files to change (see *Save a new version*).
- **Take the newer template** (only with **newer template**) makes a new version from the template.
  Nodes keep their version until you choose the new one for them.
- **Archive** asks first: "… gets no new versions and goes on no node. Take it off its nodes first."
  It works only once no node is to have it. **Take out of the archive** brings it back as it was.

**Nodes** lists every node that isn't removed, of every pool (the shared one and organisations' own).
For each:

- The choice **The version … is to have**: **— not on this node**, or a version (v1, v2 …). Choosing a
  version tells the node to build it; choosing **— not on this node** tells it to drop the image.
- Its state for this image:
  - **waiting**: chosen, but the node hasn't started building it yet (it does at its next look).
  - **building**: the node is building it now. A build without an answer for 90 minutes counts as lost
    and is handed out again.
  - **runs**: the chosen version is built, tested and in use.
  - **build failed**: the chosen version failed to build or failed its smoke test. The version before,
    if there is one, keeps running. It isn't tried again by itself.
  - **being dropped**: the node removes it once no container uses it.
- "a newer version is there" when the node is to have an older version than the image's newest.
- "runs v… · built … · … MB": the version it runs, when it was built, and its size.
- **Build again** builds the chosen version anew on that node: after a failure, or to take a base
  image's fixes. Nothing is built anew by time: a base's security fixes come as a new version, and
  [Security](/security) shows when one is due, and [Newer bases](/lab/images#newer-bases) offers it.
- The last build ("v… built …", "v… failed …" or "v… building since …"): click it for the end of the
  build's log ("No output." when there is none).
- **Kept for running courses**: the older versions of the image the node keeps because running courses
  still build on them (see [Running courses tab](/lab/images#running-courses-tab)). Each with its state
  (**waiting**, **building**, **built** or **build failed**) and "built … · … MB", "ended …" or "since …".
  They go by themselves once no running course holds them. A failed one isn't tried again by itself: open
  **Build log** for the end of its log, fix the cause (often the node's build proxy), then click **Build
  again** beside it, and the node builds that version anew at its next look.

"No lab nodes yet: pair one under Lab nodes." while there are none.

**Versions (…)** lists the image's versions, newest first: its number, its recipe hash, its size in
KB, when it was made, and "from the template" if it came from one. A version never changes. **New
version from this** starts a new version from an older one (to go back to it, for example); for an
archived image the button is **Show** and opens the version read only.

:::note
On the nodes, the platform's images are also named by their key (`academy-lab/python:latest` for
python). A node runs a language only once it has that language's image, and every environment image
is built on top of its language's image and **relay**. Keep these keys, and give every node **relay**
and the languages it is to run.
:::

### Make an image



1. Click **New image** at the top right of the page (or **Make an image from it** on a template, see
   *Templates tab*). The pop-up says: "From a template, as a copy of another image's newest version,
   or with a Dockerfile of its own. It goes on no node until you choose one."
2. Enter the **Key**: a–z, 0–9 and -, at most 40. It names the image on the nodes and can't be changed.
3. Enter the **Name** shown in the console.
4. Choose **Start from**:
   - **A Dockerfile of its own**: write the **Dockerfile** and, if you want one, the **Smoke test**.
   - **the template …**: the template's files and smoke test.
   - **a copy of …**: the newest version of another image.
5. Click **Make the image**. It opens in the list with v1, on no node yet.

The **Smoke test** is a shell line the node runs in the new image under gVisor, without network, as
nobody; exit 0 means it works. Empty: none. Builds may reach the internet (base images, packages); tests
and lab sessions never have network, so everything a course needs must be in the image.

### Save a new version



1. Open the image and click **New version** (or **New version from this** on an older version). The
   pop-up **New version of …** opens: "Based on v…, which stays as it is. Nodes keep theirs until you
   choose the new one for them." While it loads it says "Loading the version…".
2. Change the files. Each has its **File name** and its text; **Remove** takes a file out (not the
   Dockerfile); **Add a file** adds one. A file that isn't text stays as it is ("Not a text file: it
   stays as it is.").
3. Change the **Smoke test** if needed.
4. Click **Save as new version**. A recipe has at most 64 files and 1 MB.
5. Choose the new version for one node first, wait until it **runs** there, then choose it for the
   others.

### Templates tab



**Templates** is what the portal's update read from its checkout: each template's key and "… · … KB ·
read …" (its recipe hash, its size and when the update last read it). An update changes only these: an
image built from one takes a newer template only when you say so (**Take the newer template** on the
image). **Make an image from it** shows on a template no image was made from; it opens **New image**
with that template chosen.

"The portal's update hasn't read its templates yet …" means the same as on the **Images** tab: run the
portal's update after the console's.

### Build proxy tab



**Build proxy**: how a node reaches the internet while it builds (base images, packages). Empty:
directly. Tests and lab sessions never have network. Each node has a field **The build proxy of …**
("directly (no proxy)" while it is empty) and **Save**. A proxy is `http://host:port` or
`https://host:port`, nothing else. The node uses it from its next build on.

### Newer bases

At the top of the **Images** tab, **Newer bases** (ADR 0017): once a month the console looks whether the base an
image's newest version is pinned to (its `FROM` line, by digest) has a newer build under the same tag, at least a
week old. It only reads the registry's description of the image, never the image itself, and only from Docker Hub,
GitHub's, Microsoft's and Quay's registries. There is no mail; the offer waits here.

- "Last looked … at … images." says when it last looked ("Not looked yet." before the first time). **Look now**
  looks at once.
- Each offer names the image, its base with the tag and when the newer build was made ("…: a newer build from …
  (version … builds on the one before)"). **open security finding** marks an image the security watch has an open
  high or critical finding for: take that one first.
- Nothing is taken by itself. **Take the newer base** makes a new version whose `FROM` line names the newer build.
  No node builds it until you choose it for one; the node then builds it and runs its smoke test before it runs
  anything in it, and the version before keeps running until that passed. Choose it for one node first (see [Put an image on a node](/lab/images#put-an-image-on-a-node)), and running courses keep their
  version (see [Running courses tab](/lab/images#running-courses-tab)).
- "Every image builds on its base's newest build." when there is nothing to take.

### Security builds

When the security watch has a finding in a platform image (an old package in it), bring the image up to date
with **Build security state** (ADR 0028). It is on the image (open it under **Images**, section **Security
builds**) and on each of the image's open findings under [Security](/security).

- **Build security state** makes a new version with the recipe of the image's newest version. Each base its
  `FROM` line pins by digest moves to the newest build under the same tag now: the week **Newer bases** waits
  does not apply here. Ask yourself whether the newest build is trustworthy; it can be a day old.
- The nodes that have the image build it **beside** the version they run, **without docker's cache**, so the
  recipe's `apt-get` and `pip` steps fetch today's packages. Nothing is taken on: new courses keep the version
  the nodes run. The card shows per node "waits to build", "building", "built, not taken on" or "build failed". The
  node's list also shows the build under **Kept for running courses**, with **Build again** when it failed.
- As soon as a node reports the build, the security watch checks it at once (not at the next daily run): per
  finding the image had open, **fixed** or "not fixed (still …)", and how many other findings the new version
  has. **Check now** checks again (for example after a failed check, shown in red).
- **Take on all nodes** chooses the new version on every node of the image, as choosing it for one node does
  (see [Put an image on a node](/lab/images#put-an-image-on-a-node)). It asks first. From then on new courses
  start on it.
- Running courses stay on their version until you move them yourself under
  [Running courses tab](/lab/images#running-courses-tab); their trainers get a notification then.
- Building, taking on and moving are three clicks of their own: nothing follows from a finding or a timer.
  On a finding, **Open in Lab → Images** leads to the image's card. Organisations' administrators have the same
  button for their own images in the portal (Manage → Lab images).

### Running courses tab

A course keeps the image version it started with until it ends (ADR 0014). An environment's image
names the version of its base, so a running course starts on the same base on every node, also on one
added later. A new version a node runs gives every environment a new version for new courses; the
running ones stay where they are.

- Running: a class task that isn't archived and at most 30 days past its due date, with its learners'
  copies; a project of its own for 90 days after it took its version. After that it moves to the
  newest at its next session, and its owner gets a notification.
- Nodes keep the older versions running courses use beside the one they run, and drop them once no
  running course uses them. Each image's **Nodes** shows them per node under **Kept for running courses**,
  with **Build again** for one whose build failed.

**Running courses**: for a security fix, move every running course to its environment's newest built
version at once.

1. Click **Show running courses on older versions**. The table lists them with **Organisation**,
   **Class**, **Task** and **Learners' copies**; below it, how many projects of their own are on older
   versions. "Every running course is on its environment's newest version." when there are none.
2. Click **Move running courses to the newest version**, give the reason in **Why (for the log)** and
   confirm. Their next session starts on the newest version; the trainers of each class moved and the
   owners of the projects moved get a notification. It can't be undone.
3. "Moved: … tasks with … copies, … projects of their own." says what moved. "The portal hasn't
   answered yet. Look again in a moment." when the portal is still at it.

Administrators and the operations team move courses; auditors read the page.

### Put an image on a node

1. Open the image on the **Images** tab.
2. Under **Nodes**, choose the version in the node's field. The state turns **waiting**, then
   **building**.
3. Wait for **runs**. On **build failed**, open the last build for its log, fix the recipe in a new
   version (or the node's build proxy), and click **Build again**.

### Take a newer template

1. On **Images**, open an image marked **newer template** and click **Take the newer template**. A new
   version is made from the template.
2. Choose it for one node, check that it **runs**, then choose it for the others.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "A recipe needs a file named Dockerfile." | The files have no `Dockerfile`. | Name the main file `Dockerfile`. |
| "A file is there twice: each file name once." | Two files have the same name. | Rename or remove one. |
| "A recipe is at most 1 MB: fetch large things in the Dockerfile." | The files are too big. | Download large things in the Dockerfile instead. |
| "Choose a template, an image to copy, or write a Dockerfile." | **Start from** gave nothing. | Choose a source or write the Dockerfile. |
| "There is an image with this key already." | The key is taken. | Choose another key. |
| "The image is archived: take it out of the archive first." | New versions and nodes need an image that isn't archived. | **Take out of the archive**. |
| "Take the image off its nodes first." | **Archive** while a node is still to have it. | Choose **— not on this node** on every node, then archive. |
| "A proxy is http://host:port or https://host:port." | The build proxy isn't of that form. | Enter only the scheme, host and port. |
| **build failed**, with "Temporary failure resolving …" in the log | The node can't reach the internet while it builds. | Set its **Build proxy**, then **Build again**. |

## Old own projects

**Where:** Lab → Old own projects



Own lab projects of organisation accounts from before the lab kept to courses, classes and tasks. They
are test data. The portal deletes them with their saved states, which lie in its object store.

The line at the top says how many there are, in how many organisations, their size, and how many a
session uses now ("… projects in … organisations · … · … in a session now"). The table lists the
organisations with the most (at most 50) with **Organisation** and **Projects**. "There are none."
once nothing is left.

To delete them:

1. Click **Delete them** (greyed out while every project is in a session).
2. Confirm: "Delete up to … old own projects in … organisations, with their saved states? This can't
   be undone."
3. The portal deletes them, and the page says "… projects in … organisations deleted." If it takes
   longer, the page says the portal hasn't finished yet; it goes on, so look again later.

Projects a session uses now stay; delete again later for those.

:::caution
Deleting old own projects can't be undone.
:::
