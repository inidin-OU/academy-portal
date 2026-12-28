## A topic's page

**Where:** Courses → Topic kits → a topic's title



Everything about one course. Beside the title a badge shows its phase (**Design**, **Write blocks**,
**Review**, **Publish**) or **Paused**, and **Archived** for an archived topic. The line below sums the
course up: who it is for, its hours, its blocks and modules, or "No design yet" when it has none. While the
factory works on the course, the page loads itself again every ten seconds.

**Pause course** (Admin, Content; shown while something of the course runs) halts everything of this
course at once: no job of it starts, and work in progress stops before its next AI call, keeping what it
has. A call already sent to a provider still finishes. **Resume course** lets it go on exactly where it
stopped.

### The status band

The band above the tabs says where the course stands:

- The four phases, the current one marked, and a sentence on what happens now.
- **Ready**: blocks approved or waiting for approval, of all blocks.
- **Time left**: about how long the work in progress still takes, from how long this course's finished
  blocks took and how many jobs run at once; "not known yet" before the first block is finished.
- **Spent**: what the course spent of its budget, or that no budget is set.
- A bar: green for ready blocks, blue for blocks at work or in line, red for failed or stopped ones.

Under **At work now** come the pieces of work a worker has right now (a block shows its step, "step 5 of
7"; course-wide work shows as **Designing the course**, **Searching for sources**, **Translating**,
**Planning a project path**, **Checking statements** or **A person's order**), and how many more are in
line. Writers can **Stop** each one: it asks first, then the work stops before its next AI call; a block
keeps its last version. Start it again with **Write this block again**.

Below comes the one next step to start (writers only):

1. **Set a budget for the course first.** A course without a budget can't start anything. See the
   [Settings tab](/help#the-settings-tab).
2. **Design the course**: opens the **Settings** tab with the design.
3. **Write the remaining … blocks**: starts a writing job for every block without a version. Below it the
   console says how long a block takes, how many run at once, and what a block costs about with the
   current models and effort ("a first guess" while too few blocks are written; "A task without a model or
   price is left out" when the set-up is incomplete). **Before a run starts: …** in amber lists what would
   hold the run up: a task with no model set, a model with no price (its cost isn't counted, so the
   course's cap can't hold it), or fewer providers set for "third review" than a statement without a
   source needs to agree (such statements would all stay open for a person). Set these up in
   [AI](/ai) before you start.



When something waits for a person, the band has an amber border and a box **Needs you** with a count.
Each item has its one action:

- "… blocks wait for your approval" → **Review** opens the **Review** tab.
- "… blocks have gaps to look at" → **Open** opens the **Review** tab.
- "… blocks stopped at a cost limit" → **Let this block go on (+0 €)** for each block, and the budget's
  field with **Raise budget**. "The budget is used up" means nothing more runs until you raise it.
- "… couldn't be finished" → **Try again** runs the step that failed once more, with three fresh attempts.
- "… waits for you at a step" → **Open** opens the **Activity** tab, where the step waits. A block names
  itself ("2.1 Variables waits for you at a step"); course-wide work names its kind ("Designing the course
  waits for you at a step").

### The Blocks tab

The course's blocks in its order, module by module (**Module 1 · …**), each module with how many of its
blocks are ready and what it cost; blocks that are in no module come last under **Other blocks**. A line
above says what was spent on the modules and on the course's own work (design, sources, translations). A
module whose blocks aren't all ready is unfolded.

Beside each module:

- **Finish this module** (writers): finishes this module before the rest of the course. It writes the
  module's missing blocks, runs failed ones again, lets stopped ones go on and has drafts checked where a
  check can close the gap, and puts all of them first in line. What only a person can decide (statements
  nothing proved, a thinner version) stays for you. The console then says what it started, ran again, let
  go on and is checking, and how many blocks wait for you. Refused while the course's budget is used up.
- **Read the module** shows the module as a learner would meet it, block after block: the goals, the
  explanation, **Examples** with their code and **Output**, **Exercises**, **Common mistakes** and
  **Questions** (the right answers ticked). It takes each block's newest version, whatever its state, so
  a module can serve as the reference before it is approved; a version not approved yet is marked
  **Draft, not approved yet** with its gaps. **Close the module** folds it again.



Each block is one line with its number, title, state and what it cost. Its state is one of these:

| State | What it means |
| --- | --- |
| **Approved** | A reviewer approved this version. Courses use it. |
| **Waits for approval** | Written and every check passed. Read it and approve it, or block it with a reason. |
| **Has gaps** | Written, but not every check passed; the gaps say what is missing. |
| **Blocked** | A reviewer blocked this version; courses don't use it. |
| At work ("Second opinion · step 7 of 9") | The factory works on it right now. |
| **In line** | Waits for a free worker; the number is its place in the line. |
| **Trying again soon** | A step failed; the factory tries again by itself. |
| **Stopped at a cost limit** | It reached the course's budget or its own limit. |
| **Waits for you** | The factory stopped at a step for a person to approve or send back (see **Activity**). |
| **Couldn't be finished** | The factory gave up after three attempts. |
| **Not written yet** | No version yet. |

Click a block to open it. It says what its state means, shows the error of a failed step and the gaps,
and offers what makes sense now:

- **Open the version**: the newest version in a dialog (see the next section).
- **Try again** for a block that couldn't be finished.
- **Write this block again** (writers): writes a new version from scratch; the current one stays until
  the new one is approved. Not while the block is at work, in line, trying again or waiting.
- For a block **Stopped at a cost limit**: "This block spent … of its own limit …", a field **More for
  this block (€)** (0.5 to 20, 3 by default) and **Let this block go on**. Only this block gets more; the
  course's budget still applies, and when it is used up too the console asks you to raise it first.



### A block's version: approve, block, judge

The version opens in a dialog with the block's number and title.



At the top: who wrote it ("Written by" a provider and model, or **Written by a person**), when and by whom
it was approved, and why it was blocked. Then its checks, each **passed** or **failed** with the provider
that made it: **Run**, **Review**, **Claims**, **Security** and **Copy check**. A check marked **(on an
older text)** was made before the text last changed and doesn't count. **Units** is the check that every
unit of the block's check list is there.

A version written to a check list shows **Units of the check list: n of m passed**. Open it for a table:
each unit (a section, example, exercise, question or medium, and last **The block as a whole**) with its
result and the next step.

| Result | Next step |
| --- | --- |
| **Passed** | **Keep**: a later round doesn't review it again while its text stays the same. |
| **Not passed**, with what is wrong, the fix asked and "Done when: …" | **Correct this unit**: the factory repairs it. |
| **Can't be checked: something is missing** (a screenshot, a dated source) | **A person decides or delivers**. No repair can give it. |
| **For a person to deliver** (a screenshot or diagram) | **A person decides or delivers**. |
| **Missing from the block** | **Write it**: the factory adds it in a repair. |
| **Not reviewed in its round** or **Not reviewed yet** | **Review it**: the next round does. |

"(n rounds)" says how often the unit was reviewed. A unit that still doesn't pass after three rounds
shows **A person decides or delivers** instead of another correction, with the second opinion below it:
**the finding holds, a person decides**, or **the finding doesn't hold, the unit counts as passed**. Below come its counts of examples, exercises,
questions, claims and sources, its learning goals and its text.

To approve a draft (Admin, Content, Reviewer):

1. Read the text and look at the checks.
2. Click **Approve**. The button works only when the version has no gaps. If the draft changed in the
   meantime, the console says so: open it again and read it as it is now.
3. The version is approved and goes into the module catalogue; the block shows **Approved**, and the next
   **Make a draft course** takes it.

**A thinner version.** When a draft has less than the approved version it would replace, an amber box says
what it lost. If that is the only gap and you want it all the same, write **Why take it anyway**, click
**Approve anyway** and confirm. Your reason is kept with the version ("Approved although thinner …") for
every course of the topic.



**Statements nothing could prove.** When the factory found no usable source for a statement and the models
couldn't agree, the draft lists these statements, with their kind and why the factory left them open. A
reviewer who knows the answer judges each one:

1. Choose **Right**, **Wrong** or **Leave open**.
2. For **Right** or **Wrong**, write **Why (kept with the block)**, at least three characters.
3. A statement about the law can be judged right only with its source: give the **Source address (needed
   for law)**.
4. Click **Save judgement**. A statement judged right counts as proven; once every statement is proven,
   the gap goes and the draft can be approved. A statement judged wrong stays open: write the block again
   so the factory corrects it.

To block a version for a critical mistake (Admin, Content, Reviewer): write **Why it is blocked**, click
**Block** and confirm. Its variants are blocked with it, courses using it show it as blocked, and it can't
be used in a course again.

:::caution
The console has no way to unblock a version. To replace it, use **Write this block again**; the new
version goes through the checks and the review like any other.
:::

Writers can also **Delete the draft** of a draft version. That can't be undone, and it is refused while
variants are based on the draft.

### The Review tab

The blocks that wait for a person, with their count on the tab: those that wait for approval and those
that have gaps. Click one to open its version in the same dialog. "Nothing waits for review." when the
list is empty.

### The Sources tab



Where this course's knowledge comes from. The first line says when the source agent last scouted the
topic (**Last scouted …**). Writers find two controls there:

- **Build only from the given sources**: ticked, the topic is built only from the sources given to it
  below, and the source agent never scouts it.
- **Scout now (up to 0 €)**: the source agent searches for sources for this course now, at most 0 € of AI
  and searches. Not shown while the topic is built only from its given sources.

**Given:** lists the sources given to the topic, each with how much was given (**this page** or **this
page and those below it**, with how many pages were found below), its state, and **Take off**, which takes
it off the topic again (it stays in the register).

To give the topic a source (Admin, Content):

1. Click **+ Give the topic this source**.
2. Enter its **Address** (http or https), choose under **How much** **this page** or **this page and those
   below it**, and write **Why the platform may use it**.
3. Click **Give the topic this source** and confirm that you answer for the platform's right to use it.
   The source goes into the shared register as let in by a person, and is given to this topic.



**+ The platform's own files** opens the same upload as on the [Source register](/help#the-platform-s-own-files);
files uploaded there are given to this topic.

Then come the register's sources this topic uses (from its research, its given sources and its approved
blocks), each with its state, licence, use, who let it in and how many statements rest on it, and **Take
out of use** to withdraw it from the whole register. The last line counts the topic's approved blocks in
the catalogue and the statements that wait for a person.

:::caution
A source you give or let in is not checked: you answer for the platform's right to use it, and the
console asks you to confirm that.
:::

### The Languages tab



Where the course stands in each of the other languages (`en`, `de`, `fr`, `es`, `it`, `et`, except the
one it is written in and, for a language course, the one it teaches). The sentence on top says how it is
translated: for an ordinary topic DeepL translates the blocks with an approved version and a model checks
the sense; for a language course a model writes the explanations anew in the other language, and the
language taught stays. Without a DeepL key ([DeepL](/ai/deepl)) nothing can be translated.

Each language is one row: **Language**; **Blocks** as current, drafts, out of date and missing; **Topic
texts** (the topic's, its modules' and projects' own texts) as current, out of date and missing; and
**About**, what translating what is missing costs.

To translate (Admin, Content), click **Translate** in the language's row. The job may spend twice the
estimate, at least 0 € and at most 0 €, within the course's budget. While it runs, the row says **Being
translated**.

### The Activity tab



Everything the factory did for this course, for whoever wants to look into it: first the course-wide work
under **The whole course** (design, source searches, translations, project paths, orders), then each
module's blocks in the course's order, each group with its number of jobs and their cost.

Each entry names the block or the work, the kind of job (**Write**, **Check**, **Course design**,
**Project path**, **Verification**, **Source search**, **Translation**, **A person's order**), its state
(**Done**, **Failed**, **Cancelled**, **Stopped at a cost limit**, **Waits for you**, **At work**,
**Trying again soon**, **In line**), its cost and when. Open an entry for:

- **Task**: what the job had to do, with the block's brief and its minutes.
- **Result**: what came of it, for example the version it made and its state, how many repair rounds
  the checks took, what is still missing, "Every check passed: ready for approval", or why it failed. A job
  that waits at a step says "Stopped after the step … for you to approve it or send it back (the buttons
  below)."
- **Try again** and **Stop** where they make sense (writers). A person's order is stopped only on
  [Factory jobs](/kits/jobs), with **Cancel the order**.
- For a course design, its job card with the step that waits for you: **Approve the step** or **Send
  back** (see [Factory jobs](/help#factory-jobs)).
- **Technical log (for troubleshooting)**: the block's key, the job's id, its attempts, the models it
  used with their calls and cost, the full error, and the log of its steps.

At the bottom, **Research** lists the questions the factory searched, with the step that asked and the
answer. Once every block of the topic is approved, only the question and the addresses are kept;
"Nothing usable was found." when the search found nothing.

### The Settings tab



**Budget for this course** (Admin, Content): what the whole course may spend on AI.

1. Enter the **Budget (€)**, 1 to 10,000. The field suggests a figure above what is spent; the console
   also says what writing the remaining blocks costs about.
2. Click **Set budget** (or **Raise budget**). Jobs waiting at the course's budget go on at once while
   there is room ("… blocks go on."). A lower budget makes nothing go on.

**Design the course** (or **Design the course again** when there is a design) shows the design's goal,
level, hours and when it was designed.

To design the course (Admin, Content; a budget must be set):

1. Click **Design the course** (or **Design it anew**).
2. Fill in **What the course leads to**, **Who it is for**, the **Target level** (**Beginner**,
   **Intermediate**, **Advanced** or **Expert**; the dialog starts on **Advanced**), the **Hours** (4 to
   200, 30 by default) and optional **Notes**.
3. Leave **Stop after every step** ticked to look at each step of the design before it goes on (you
   approve or send back each step under **Activity** or on [Factory jobs](/kits/jobs)).
4. Click **Design the course** (or **Design it anew**). The design job may spend up to 0 € of the course's
   budget. While it runs, the page says **A design is in work: see its job.**

Designing anew plans goals, modules and blocks again; blocks already written stay and new ones are added.



**Lab environment**: the lab environment the topic's code runs in, with its image state (**image not
built yet**, **image being built**, **image ready**, **image failed**), or **No lab environment.** When the
design chose an environment ("The design chose: …"), writers can click **Use the design's environment**
to set it on the topic. Environments themselves are managed on [Environments](/lab/environments). "Base version not fixed yet: …" while no lab node runs its base yet; the portal fixes it at its next
refresh (see [Environments](/lab/environments)).

**Project templates** (when the topic has any): each template with its key, state, number of milestones
and when it changed. Click one to see its summary, what it still lacks, its milestones with their tests
("lesson" where a milestone has its lesson), and the courses made from it ("Courses: #2 (Current), #1
(Superseded)"). A template lacks something when **a milestone has no tests**, when **who wrote the tests
isn't known**, or when it has **tests by the code's provider** (tests must come from another provider
than the code). To approve one (Admin, Content, Reviewer), open it and click **Approve the template**; it
works only when it lacks nothing. Templates and project paths are made through the console's
[MCP access](/mcp), not on this page.

**Archive or delete** (Admin, Content):

- **Make a draft course** builds a draft course in the platform's academy from the topic's approved
  blocks, in the order of its modules. The message says how many lessons it made and which blocks it left
  out because they have no approved version. Each click makes another draft.
- **Archive** takes the topic out of the list; it stays as it is. **Restore** brings it back.
- **Delete** removes the topic with its blocks, versions, projects, jobs and research. It can't be undone,
  and it is refused while a job of the topic is queued or running.

## Factory jobs

**Where:** Courses → Topic kits → Factory jobs



What the course factory works on now, across all the platform's topics. Each course with active or failed
jobs is one line: how many are **at work**, **in line**, **wait for you** and **failed**, and **Open
course**, which opens its page. "The factory works on no course right now." when nothing runs.

Every job on its own is folded below under **Every single job (for looking into details)**, with the state
shown and how many. Click it to open the list. **State** filters them: **All**, **Active** (queued, running or
waiting; the page starts on it), **Queued**, **Running**, **Waiting**, **Done**, **Failed** or
**Cancelled**. The newest hundred are shown.



The same jobs are also on the course's own page: a design waiting at a step has its job card on the
**Activity** tab, and a block's job is handled with the block's own buttons on the **Blocks** tab (**Let
this block go on**, **Try again**, **Write this block again**) or **Stop** in the status band.



Each job shows its topic, its kind with the block or project it is about, its state, its step ("step:
…"), what it spent of its limit ("0 € / 0 €") and when it started. It may also say **waits at its
cost cap**, **waits for a person at its step**, **hangs: no worker took it** (due for more than five
minutes while no worker works on anything), or show its error with its attempt count and when it **tries
again**. Click a job for the models it used, what its step made (**What the step … made**) and its log.

What writers (Admin, Content) can do, depending on the job's state:

- **Go on**: for a job at its cost cap, set a new **Cap (€)** above what it spent (the field suggests twice
  the old cap, at most 0 €) and let it continue. This spends more of the platform's AI budget.
- **Approve the step**: the step's output is fine; the job goes on with the next step.
- **Send back**: write **What should change** and send the step back. A writing or planning step runs
  again with your note; a block's check sends it to a repair.
- **Start again**: for a failed, cancelled or hanging job, or one waiting to try again; it runs its step
  again with fresh attempts. A course design can also start again **From a step** it already reached
  (**From understand**, **From objectives**, **From structure**, **From didactics**, **From critique**),
  also while it waits at a step; for a failed or cancelled design, **This step** starts the step it stopped at.
- **Cancel**: stops a job that is queued, running or waiting. What it made so far stays.

:::caution
A job of the kind **A person's order** is someone's paid course order. **Cancel the order** makes the
portal cancel it, refund what was paid and tell the person. It can't be undone.
:::
