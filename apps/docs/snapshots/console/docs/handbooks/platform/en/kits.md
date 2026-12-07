---
title: "The course factory"
area: kits
order: 5
---

The course factory writes the platform's own courses from checked building blocks. You describe a course;
the factory designs it, writes every block, runs its code, has a second AI model review it, checks its
statements against sources and fixes what the checks find. A person then approves each block or blocks
it, and the approved blocks become courses in the portal. The console starts, steers, pays for and
approves this work; the portal's workers do the AI work itself.

Three pages make up the area, under **Courses** in the menu: **Topic kits** (the courses and everything
in them), **Factory jobs** (what the factory works on now) and **Source register** (what the factory may
read). The content team (roles Admin and Content) works here; reviewers approve and block; auditors read
along.

## How it fits together

### The chain in plain words

1. **Sources.** The factory may only read sources in the [Source register](/kits/sources): web pages and
   files whose licence or owner allows the platform to use them. It keeps their address, licence and
   rules, never their text.
2. **Topic.** A topic is one subject the platform teaches, for example "PHP for web developers": a title,
   a key, the language it is written in and, for code, the lab language and runtime. You create it on
   [Topic kits](/kits).
3. **Topic kit.** Everything the factory knows and makes for a topic is its topic kit: the course design
   (goal, audience, level, hours), the modules, the blocks in each module, their versions, the topic's
   competencies, project templates, research, translations and the sources it rests on. In the console a
   topic and its kit are one page, and the page calls it the course.
4. **Jobs.** Every piece of work is a factory job: designing the course, writing or checking one block,
   searching for sources, translating, planning a project path, checking statements again, or building a
   person's ordered course. A job runs through steps, can wait for a person, and spends AI money up to
   its limits. See [Factory jobs](/kits/jobs).
5. **Review.** A written block is a draft version. Only a draft whose every check passed on its current
   text can be approved; a person with the Admin, Content or Reviewer role approves it or blocks it.
6. **Course.** Approved blocks go into the module catalogue. **Make a draft course** builds a course in
   the platform's academy from them, and the portal builds people's ordered courses from them.

### Topics, blocks and versions

A topic's **design** sets what the course leads to, who it is for, its target level and its hours. The
design job turns that into modules (with a goal each) and blocks (3 to 60 minutes of learning each). Each
block has a fixed anatomy: learning goals, an explanation, examples with their code and expected output,
exercises with tests, common mistakes, questions, and statements that can be checked (the "claims"), with
the sources they rest on.

A block is written in **versions**. Each new writing makes a new version number; the newest version is
what the console shows. A version is in one of three states:

| State | What it means | What can happen to it |
| --- | --- | --- |
| **Draft** | Written by the factory (or by a person through MCP), not approved yet. | Checked again, approved, blocked or deleted. |
| **Approved** | A reviewer approved it; it is in the module catalogue and courses use it. | Blocked. A newer version replaces it in the catalogue once that one is approved. |
| **Blocked** | A reviewer stopped it for a critical mistake. | Nothing: it is never used again, and the console can't unblock it. |

An approved version is never silently replaced by a worse one: a draft that has less than the approved
version it would replace (fewer goals, examples, exercises, questions, mistakes or statements, or an
explanation more than a fifth shorter) needs **Approve anyway** with a reason. Writing a block again never
removes the current version: it stays until the new one is approved.

A topic that teaches through a project has project templates: a sequence of milestones, each with tests a
learner's code must pass. A template is **Draft** or **Approved**, and courses composed from it are
numbered, the newest **Current**, older ones **Superseded**.

### Where the knowledge comes from

The factory writes only from sources in the shared [Source register](/kits/sources), and in its own
words. A source gets into the register in one of four ways:

- **let in by the check**: the portal's source agent found it, and its licence (public domain, an official
  work, CC0, CC BY, CC BY-SA, open documentation) or its site's terms clearly allow the use;
- **let in by a person**: someone on the content team let it in on their word, with a reason, and answers
  for it (on the [Source register](/kits/sources) or a topic's **Sources** tab);
- **by contract**: a source the platform bought a licence for;
- **internal**: an organisation's private source; the platform's register never shows these.

What a source allows is its **use**: **facts only** (facts in the course's own words), **free use** (text
and code freely), **with attribution** (naming the author) or **same licence only** (facts only, because
taking text would put the course under the source's licence).

The portal checks every source again each month. A page whose text changed is marked **Changed**, one that
is no longer there **Gone**; the statements resting on it go up for review, and so do those of a source a
person takes out of use (**Withdrawn**). A statement no source proves can still pass when enough AI models
of other providers agree on it (set on [Settings](/settings) under **Course factory** → **Statements
without a source**), never one about the law, which always needs its source.

The source agent also searches on its own, on the platform's AI: scout jobs for topics nobody looked at
for a month and verify jobs for statements without a source. What each may spend a month is set on
[Settings](/settings) under **Source agent**. A topic set to **Build only from the given sources** is never
scouted.

### How the factory builds a topic kit

Once a topic has a budget and a design, the factory writes its blocks. Each block goes through nine
steps, shown as "step n of 9":

1. **Reading sources** from the register and the pages given to the topic;
2. **Making the check list**: before writing, the writer's model lists the units the block will deliver
   (sections of the explanation, examples, exercises, questions, and the screenshots or diagrams it
   needs), each with its task and the criteria a checker tests it by;
3. **Writing** the block to that list;
4. **Checking every unit is there**: the factory compares the block with its list. A missing unit goes
   to a repair; a screenshot or diagram is for a person to deliver. Until every unit is there, the
   version has the gap "units of its check list are missing";
5. **Checking own words**: nothing copied from a source;
6. **Running the code**: every example and exercise runs in the lab;
7. **Second opinion**: a model of another provider than the writer reviews the block;
8. **Checking facts**: every statement against its source, or the models' agreement;
9. **Security check** for statements about security.

When a check finds something, **Fixing findings** repairs the block and the check runs again. A repair
gets only the findings and may change only the units they are about and the units that use them (an
exercise that uses an example's file); whatever else it gives back is refused and kept as it was, and
the job's log says so. A check whose parts no repair changed is kept, not made again ("Kept: … unchanged
since it was made").

Every unit has **three rounds**: its first draft and two corrections. A new finding or another check
doesn't start them again. After the third round an open finding is decided: a finding of the review
goes to a **second opinion** by a provider other than the writer's and the reviewer's. If it doesn't
hold, the unit counts as passed; if it holds, a person decides. Any other open finding (a test that
still fails, a statement still contradicted, a unit still missing) goes to a person straight away, and
so does "can't be checked", without using a round. A design job
has its own steps: **Understanding the goal**, **Learning goals**, **Modules and blocks**, **Teaching
design**, **Critique**, then **Revising** and **Applying** the design to the kit. The other course-wide
work shows its steps too: a project path **Understanding the project**, **Specification**, **Milestones**,
**Project lessons** and **Acceptance tests**; a source search **Looking for sources** (one statement:
**Looking for a source**); a translation **What to translate**, **Translating blocks** and **Topic texts**;
a person's order **Designing the topic**, **Writing the blocks**, **Making the course** and **Finishing**.

The portal runs as many jobs at once as [Settings](/settings) → **Course factory** → **Jobs at once**
allows (1 to 4, two by default). A job is in one of these states:

| State | What it means |
| --- | --- |
| **Queued** | Waits for a free worker (**In line** on a topic's page). |
| **Running** | A worker has it (**At work**); after a failed step it is **Trying again soon**. |
| **Waiting** | Stopped for a person: at its cost limit (**waits at its cost cap**) or at a step of a job started with **Stop after every step** (**waits for a person at its step**). |
| **Done** | Finished. |
| **Failed** | Gave up after three attempts at a step. |
| **Cancelled** | A person stopped it. What it made stays as it was. |

**Money.** Every course has one **budget**: what all its jobs together may spend on AI, the design, every
block with its checks and repairs, and translations. The portal's worker checks it before every paid AI
call; when the next call would go past it, the job waits at its cost limit. Each job also has a small
limit of its own as a safety net, so that one block can't eat the budget (0 € for writing a block and 0 €
for checking one, unless the platform's settings say otherwise). Raising the budget lets the waiting jobs
go on. Nothing is charged to learners: the platform pays.

**Models.** Which AI model does which task is set on [AI providers](/ai) under the course studio's tasks
(**Course studio: writing blocks**, **Course studio: checking blocks (other provider)**, **Course studio:
third review (third provider)** and the planning and review tasks). The prices entered there are not
only for show: they are what the factory records as cost, what the budget and the cost limits count, and
what the estimate "a block costs about …" on a topic's page is made of. Check them against the provider's
list whenever a model is added or changed. A check never runs on the same provider as the writer; when the
set-up leaves no model for a task, the job stops with a message naming the task to set.

### Review: who approves and who blocks

A draft can be approved only when nothing is missing: every check made on the text as it is now, and
passed. What is missing shows as the version's gaps:

| Gap | What it means | What to do |
| --- | --- | --- |
| **examples not run** | The examples haven't run on this text, for example because the lab can't run the topic's language. | Check the topic's lab environment, then **Write this block again**. |
| **examples failed** | An example or exercise failed in the lab. | **Finish this module** (a check repairs it) or **Write this block again**. |
| **no review** | No second model reviewed this text. | **Finish this module**. |
| **reviewed by its own provider** | The review came from the writer's provider. | Set another provider for checking blocks on [AI providers](/ai), then **Finish this module**. |
| **review failed** | The reviewer found problems. | **Finish this module** or **Write this block again**. |
| **claims not proven** | A statement has no source and no agreement. | Judge it in the version (see below), or write the block again. |
| **security not checked** | A statement about security wasn't checked. | **Finish this module**. |
| **copy check missing** | Nothing checked that the text is the factory's own. | **Finish this module**. |
| **copied text found** | Text was taken over from a source. | **Finish this module** (a repair rewrites it) or write the block again. |
| **its base isn't approved** | A variant (for example a translation) whose base version isn't approved. | Approve the base first. |
| **it has less than the approved version** | Thinner than the approved version it would replace. | **Approve anyway** with a reason, or write it again. |

Who may do what:

| Role | Reads | Changes |
| --- | --- | --- |
| Admin, Content | All three pages | Everything: topics, budgets, designs, writing, pausing, sources and files, translations, the jobs' buttons, archiving and deleting; and also approving, blocking and judging statements. |
| Reviewer | All three pages | Only the decisions: **Approve**, **Approve anyway**, **Block**, **Save judgement** on statements and **Approve the template**. No forms, no job buttons. |
| Auditor | All three pages | Nothing. |

Other roles don't see the area. Approving or sending back a job's step (**Approve the step**, **Send
back**) steers the factory, so it belongs to Admin and Content, not to reviewers. Every action is written
to the console's log with the team member's name; the portal itself only shows "the platform team".

### What the portal does with a topic kit

- **The module catalogue.** An approved block goes into the shared module catalogue, with what each of its
  statements rests on. The portal checks those statements again when their source changes.
- **A draft course.** **Make a draft course** on a topic's **Settings** tab makes a draft course in the
  platform's academy in the portal: each module becomes a course module, each approved block a lesson,
  each exercise a lesson of its own, and the questions of a module its quiz. A person checks and publishes
  it in the portal. Blocks without an approved version are left out, and the console names them.
- **A person's order.** People with Pro (and members of organisations, on their organisation's own topics)
  can order a course on a subject in the portal. For a Pro person the portal takes the platform's topic
  that fits best, or creates one, designs and writes what is missing within the order's own limit, and
  builds a course only for that person. Such a job shows here as **A person's order**; cancelling it
  refunds the person (see [Factory jobs](/kits/jobs)).
- **Projects.** Courses composed from a project template keep the block versions they were made from. A
  version blocked later shows as blocked in those courses.
- **Organisations' own topics.** Organisations build their own topic kits in the portal's course studio
  (Teach → Course studio), on their own AI. Those topics never appear in this console, and the platform's
  topics never appear in theirs.

### The life cycle of a course

A topic's page shows the course's phase in its status band:

1. **Design**: no design yet, or the design job is at work. First set a budget, then design the course.
2. **Write blocks**: the factory writes and checks the blocks; some aren't written yet, or are at work, in
   line, stopped or waiting.
3. **Review**: every block is written; some still wait for a person's approval.
4. **Publish**: every block is approved; the course can be made.

Besides, a course can be **Paused** (nothing of it runs) and a topic **Archived** (out of the list).

## Topic kits

**Where:** Courses → Topic kits



The list of the platform's own topics, one line each:

- **Topic**: the title (click it to open the topic's page), with its key and the language it is written
  in below it.
- **Lab and runtime**: the lab language and runtime version, for a language course the language taught
  and its level; "—" for a topic without either.
- **Competencies**: how many competencies the topic's graph has.
- **Blocks**: how many blocks it has.
- **Approved**: how many blocks have an approved version.
- **Changed**: when the topic last changed.

The search above the list finds a topic by its title or key. Archived topics are hidden. As soon as there
are any, a switch beside the search (**Active or archived topics**) shows **Active** or **Archived**, with
the archive's count; choose **Archived** to list them.

### Create a topic

Admin and Content only.



1. Click **+ New topic** at the top right of the list.
2. Fill in the **Title** (2 to 120 characters) and the **Key**: lower-case letters, digits and hyphens,
   e.g. `php`. The key must be new among the platform's topics; the console can't change it later.
3. Choose the language it is **Written in**: `en`, `de`, `fr`, `es`, `it` or `et` (the dialog starts on
   `de`).
4. Choose the **Code lab language** (python, javascript, go, java, powershell, php or cobol), or **No code** for a
   topic without a lab. Give a **Runtime** version if it matters, e.g. `8.4`.
5. Only for a language course: enter the **Language taught** (e.g. `es`) and the **Level (language
   courses)**, A1 to C2. Without a language taught, the level is ignored.
6. Add a **Description** if you like and click **Create topic**. The topic's page opens; nothing runs and
   nothing costs money yet.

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
