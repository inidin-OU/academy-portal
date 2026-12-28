## Source register

**Where:** Courses → Topic kits → Source register



What the course factory may read, shared by all the platform's topics: a whitelist. Each entry keeps the
address, the licence and what it allows, who let it in and why, and how many statements of approved blocks
rest on it. No page's text is kept. The portal checks every source again each month; each entry shows its
next check.

The chips above the list filter by state, with their counts:

| State | What it means |
| --- | --- |
| **Not checked yet** | Found, not checked: never used until the portal's check lets it in or drops it. |
| **In use** | Checked and allowed, or let in by a person: the factory may read it. |
| **Changed** | Its text changed since the last check; statements on it are up for review. |
| **Withdrawn** | Taken out of use by a person, or its use is no longer clearly allowed. |
| **Gone** | The page is no longer there. |

**All** shows every state. The search beside the chips finds a source by its name, address or file name.

Each source is one folded line: its name (a link to the page) or "File: …", its licence code (for example
`cc_by`, `cc_by_sa`, `official_work`, `public_domain`, `copyrighted`, `unknown`), its use, who let it in
and **… statements rest on it**, with its state and **Take out of use**. Open it for why it may be used and
the portal's note, its next check and when and by whom it was let in.

### Let a source in

Admin and Content only.



1. Click **+ Let a source in**.
2. Enter its **Address** (http or https only), a **Name (optional)** and **Why the platform may use it**
   (for example the licence or the permission you have).
3. Click **Let it in** and confirm that you answer for it.

The source is **In use** at once, let in by a person, with its use **facts only** until the portal's
monthly check reads its licence. If the address is in the register already, your reason replaces the old
one.

### The platform's own files

Admin and Content only. Files the platform owns or holds a licence for (a bought standard, its own
material) come in with **+ Upload files**; the dialog **The platform's own files** holds the upload.



1. Choose the **Files** (several at once; at most 16 MB each; no recordings).
2. Under **What is the material?** choose one of three:
   - **For analysis only – deleted after approval**: material the platform may only evaluate, such as a
     bought standard. Courses take its facts in their own words; its text goes once its topics are
     approved, after 90 days at the latest.
   - **Permanent – the platform's own material**: it stays until the entry is withdrawn or a new version
     is uploaded. Courses may quote it.
   - **Permanent – the licence allows keeping it**: licensed material whose licence allows keeping and
     evaluating it; it stays like own material. Say what proves the licence under **Licence proof**.
3. For the two permanent kinds, tick the confirmation that the material belongs to the platform or that it
   holds the licence. The platform is responsible for this.
4. Click **Upload … file(s)**.

The portal checks each file (its type by content, active content, the malware scan), reads it as text and
deletes the file; what was read stays sealed for the course factory as long as what the file is allows.
Each file then says "read (… characters), the file deleted". When its text seems to address an AI, the
console says so: check the file before it is used.

Each upload runs as a platform job of the kind `kit_source_file`. Its page (from [Platform
jobs](/logs/jobs)) shows its kind, status, **Asked by** (the team member who uploaded), when it was asked,
started and finished, and its result or error. Cancelling a person's order runs the same way, as a platform
job of the kind `kit_order_cancel`.

An uploaded file's line shows its file name, size, whether its text is kept (**text kept**, kept until a
date, or **text deleted**), its **Licence proof** and what was **Declared**. A new version of a file is
uploaded inside the file's opened line, under **Upload the new version**.



### Take a source out of use

Click **Take out of use** in its line (here or on a topic's **Sources** tab). The source is **Withdrawn**
for every topic at once, and the statements resting on it go up for review: they need another source.

:::tip
The number of statements waiting for review shows as **Up for review** on
[Knowledge sources](/knowledge).
:::

## When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "Set a budget for the course first." and nothing to start | A course without a budget starts nothing. | Set the budget on the status band or the **Settings** tab. |
| "There is a topic with this key already." | Keys are unique among the platform's topics. | Choose another key. |
| "A job of the topic is working: cancel it or wait until it stops." | **Delete** is refused while a job runs. | **Cancel** the topic's jobs on [Factory jobs](/kits/jobs), or wait. |
| "A job for this works already." | One job per block (and one design, one scout, one translation per language) at a time. | Wait for it, or stop it first. |
| "The course's budget is used up: raise it first." | **Finish this module** or **Let this block go on** while the budget is spent. | **Raise budget**. |
| "The block isn't stopped at a cost limit." | The block went on or changed state meanwhile. | Load the page again. |
| "Not ready: a check is missing or failed on the text as it is." | **Approve** on a version with gaps. | Look at the gaps; see [Review](/help#review-who-approves-and-who-blocks). |
| "The draft changed meanwhile: open it again and look at its text as it is now." | A check or repair changed the text while you read it. | Open the version again and decide on the new text. |
| "The statements of this text haven't been checked yet: start a check of the block first." | Statements can be judged only on a claims check of the current text. | **Write this block again**. |
| "The version is blocked." | The version or its base is blocked already. | Write the block again. |
| "Only a draft can be changed, checked or deleted." | The version is approved or blocked. | Write a new version. |
| "Variants are based on this draft: delete them first." | **Delete the draft** with translations or variants on it. | Delete the variants first. |
| "Not ready: a milestone lacks tests, or the tests' author isn't another provider." | **Approve the template** while it lacks something. | Have the template completed through MCP. |
| "The job doesn't wait at its cost cap." or "The job waits at a step: approve it or send it back." | **Go on** on a job that isn't at its cap. | Use the button the job offers now. |
| "The job doesn't wait at a step." | The step was approved or sent back meanwhile. | Load the page again. |
| "The job works on its step: it can't start again now." | **Start again** while a worker has the job. | Wait, or **Cancel** it first. |
| "The design hasn't reached that step yet." | **From a step** later than where the design is. | Choose an earlier step. |
| "The job has finished already." | **Cancel** on a done, failed or cancelled job. | Nothing to do. |
| "The design can't go into the kit as it is: send it back or design it anew." | The design step has a structural problem. | **Send back** with what to change, or design it anew. |
| "A person's course order is cancelled with “Cancel the order” …" | A person's order can't be cancelled like other jobs. | Use **Cancel the order**. |
| "The portal is cancelling this order already." | The cancellation was asked once and is under way. | Wait for it. |
| "The topic is built only from its given sources." | **Scout now** on a topic built only from given sources. | Untick **Build only from the given sources** first. |
| "Only http and https addresses." | Another kind of address was given as a source. | Give the page's web address. |
| "No block of the topic's modules has an approved version yet." | **Make a draft course** without approved blocks. | Approve blocks first. |
| "The portal hasn't made the platform's academy yet; it does when it first needs it." | The platform's academy doesn't exist yet in the portal. | Try again later. |
| "The topic's design names no lab environment." | **Use the design's environment** without a choice in the design. | Set the environment on [Environments](/lab/environments). |
| "The environment runs another language than the topic is practised in." | The environment's base doesn't match the topic's lab language. | Choose a matching environment. |
| "A course isn't explained in the language it teaches." | Translating a language course into the language it teaches. | Choose another language. |
| "Choose a file with content to upload." | An empty file. | Choose the right file. |
| A job **hangs: no worker took it** | The portal's workers aren't running. | Ask operations to look at the portal on [Server](/server); **Start again** once it runs. |
| Blocks stay **Trying again soon** with an error starting `ai_resources:`; [Attention](/attention) says "… course jobs wait for AI credit" | The AI provider's credit is used up. | Top up the provider's credit; the jobs go on by themselves. |
| A block **Couldn't be finished** with "… not reachable" | The lab or an AI provider failed three times. | Fix the cause (lab image, provider), then **Try again**. |
| A job stops with a message naming a course studio task | The AI set-up leaves no model, or no independent one, for that task. | Set the task on [AI providers](/ai), then **Start again**. |
| The **Languages** tab says the platform has no DeepL key | DeepL isn't set up. | Enter the key on [DeepL](/ai/deepl). |
