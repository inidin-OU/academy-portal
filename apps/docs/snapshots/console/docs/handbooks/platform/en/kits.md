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

[A topic's page](kits.a-topic-s-page.section.md)

[Source register](kits.source-register.section.md)
