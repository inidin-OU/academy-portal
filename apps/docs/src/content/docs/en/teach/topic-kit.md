---
title: "Topic kit in detail"
sidebar:
  order: 27
---

**Where:** Menu → Teach → Course studio → tab “Topics” → a topic kit

A topic kit is everything the course factory knows and has made for one topic: its design, its blocks, its sources, projects and translations. This page goes through the kit tab by tab. How to start one and have a course made: [Course studio](/en/teach/course-studio/).

Your own AI agent (Claude, Codex) can read a topic kit and carry out your decisions on it: release or return a step, approve or block a version, stop a run, have blocks written or the topic translated after you said yes to the estimate and the cost cap (such a run's log says “started by an AI agent on the person's word”), and build the kit with you: topics, competencies, blocks, draft versions, module and project templates, compositions and the draft course, naming itself as the author of what it writes ([Building courses with Claude or Codex](/en/teach/agent-courses/#following-the-course-factory)). A change the agent makes on a topic that someone changed since it read it is refused, so it never overwrites your work unseen. Deleting a topic, sources, the other runs and continuing a run at its cost cap happen here, by you.

**All topic kits** at the top takes you back to the list. An archived kit is out of the list and stays as it is; **Back to the active ones** leaves the list of archived kits.

## Next steps

The tab **Next steps** always says what comes next, with a button for it:

1. **Design the course** (tab Course design).
2. **Have the blocks checked**, then **Approve the blocks** (tab Structure and blocks).
3. For a topic with a project: **Plan the project path**, then approve it and play it through in the lab; **Set up the lab environment** where the kit needs one.
4. **Compose and offer the course**: the draft course from the approved blocks. A block that teaches only competencies the topic doesn't require (none of them **mandatory**) doesn't go on the main path: it becomes a **proposed deep dive** at the end of its module, with the block's brief as its invitation. Decide on each in the course editor before publishing ([Deep dives and choices](/en/teach/course-content/#deep-dives-and-choices)). Kits whose competencies are all mandatory make the same course as before.

**To the blocks**, **To the job** and **To the projects** open the tab where the step happens.

Before writing or checking starts, the step says what a block costs about and, under **Before it starts**, what would hold the run up: a task with no model set, a model with no price (its cost isn't counted, so the cap can't hold it), or fewer providers set for the third review than a statement without a source needs (such statements stay open for you). Set these up first under **Manage → Integrations → AI → Providers & tasks**.

## Course design

The design first understands what is asked, then sets learning objectives and assessment, structure and didactics. Another provider critiques it. Any step can ask the research agent.

**Start the design** with the goal, audience, level (e.g. **Intermediate**), **Learning time (hours)** and **Cost cap (€)**: the job stops when it reaches it. **Start a new design** replaces the current one (the old one stays in the history).

The finished design shows, in parts:

- **Approach:** how the course teaches; **Where the topic ends** (what it leaves out) and **Prerequisites**.
- **What it changes in practice:** what learners do differently afterwards.
- Per module: **The module's goal**, its blocks and **The module's closing check**; **Along the way**: the checks between modules (**Milestone checks**).
- **Knowledge check and media:** how knowledge is checked and which media are used.
- The assessment: **Final exam** or **Final task**, with its **Parts and tasks** and the mark it is **Passed from**.
- **Project, competencies and rationale:** for a project, **What runs at the end**; the **Competencies** the course builds; **Research when writing**: what the writers must look up.
- **The critique's verdict:** **Verdict per module** and **Findings on the whole**, with **The critique's points**. A part changed after the critique is marked **Revised**.

### Checks after each stage

Each stage is checked right after its step, the modules one by one: **Is the request understood?**, **Is the goal right?**, **Does the structure fit?**, **Do the modules fit?** Each check shows its **Verdict**, its **Strengths** and its **Open findings**; what was mended shows as **Fixed since the last check**. A finding sends only that stage back, a limited number of times; then you decide. Designs made before these checks show **The critique's history** instead.

### Guided step by step

With “Guide it step by step” the design stops after each stage until you approve it or send it back with a note. A stage you returned shows **Sent back with your note** in the history.

## Structure and blocks

The modules and their blocks. A block outside every module is listed under **Without a module**. A block placed before a block it builds on is marked **Comes before what it needs**: move it, or have the structure redone.

Per block version:

- “Have the block written”, “Have the draft checked”, “Approve version”.
- **Claims needing proof:** statements in the block, with how many are backed by a source.
- Gaps that keep a version from approval, e.g. **AI review missing** or **AI review failed** (have it checked again), or **units of its check list missing** (the check **Units**).
- A new version thinner than the approved one isn't taken by itself: **Approve anyway** with **Why take it anyway** if you want it.
- **Have a new version written** starts a fresh version.
- “Block version” stops a version from being used; give the **Reason for blocking**. It then shows **Blocked because** with your reason.
- Per step: **What the rules find** (fixed checks such as length and structure), **Research in this step** and **Repaired** for what a repair step mended.
- **Three rounds per unit:** every unit of a block (a section, an example, an exercise, a question) gets its first draft and two corrections. A repair may change only the units its findings are about and the units that use them; anything else it gives back is kept as it was. A check whose parts no repair changed is kept, not made again. After the third round, a review's finding goes to a second opinion by another provider: if it doesn't hold, the unit counts as passed; if it holds, you decide. Any other finding still open then is yours to decide, and so is one the review can't check.

## Jobs

Every design, writing and checking job with its steps (stages), cost, models and log.

- **Kinds of job:** **Write block**, **Check block**, **Look for sources**, **Recheck statements**, the design, translation and composing jobs.
- **Stages** a job goes through, depending on its kind: **Understand the request**, **Objectives and assessment**, **Didactics**, **Design the topic**, **Critique**, **Repair**; **Look for sources**, **Read sources**, **Look for a source**, **Check claims against sources**; **Write the blocks**; for a block **Check list** (before writing, the units the block will deliver, each with its criteria) and **Units complete** (after writing and every repair: every unit of the list is there; a missing one is repaired, a screenshot is for a person); **Understand the project**, **Specification**; **What to translate**, **Translate blocks**, **Topic texts**; **Make the course**, **Into the kit**. Tasks within a stage can be **Consensus** (several models compared) or **Repair**.
- **Models per task:** which model did what, with its calls and cost.
- A failed step shows the **Technical message**; **Retry the step now** tries it again. **Start again here** reruns the job from this step; **Or start again from** picks an earlier one.
- A job stopped at its cap goes on with “Let it go on” and a **New cost cap (€)**.

## Projects

For topics with a project: **Plan a project path** for a person's project on this topic.

1. Enter the **Project idea** (what the person wants to build, e.g. “A recipe book with search”) and the **Project key**. The brief asks **How it runs** and the **Level and learning time**.
2. The path is planned: **What it brings the person**, the **Specification** with **Features and acceptance** and **What runs at the end**, the **Files and entry points**, the **Concepts**, **Basics before the project**, **Electives**, **Hints** and the **Learning hours of the project**.
3. Approve it, then **Open the lab project** to play it through and check that the acceptance tests hold.

The lab environment of a topic with code can be set up by hand or with **Take it from the design**.

## Research

The questions the research agent searched, each with **Why it was asked**; **Search the questions** filters them. A source found there that the register doesn't have can be let in by you: **Let it in yourself**.

### Your organisation's documents

When the research reads your organisation's documents, the factory remembers for each block which documents and which passages of them it wrote from. The course made from the kit keeps this per lesson:

- **Who may take the course:** only people who may read every one of those documents, as for a course drafted from documents. The course editor shows them under **Who may take this course**; see [Access areas](/en/manage/knowledge-access/).
- **When a document changes or goes:** the lesson is marked and you get an email, as described in [Lessons whose sources changed](/en/teach/course-content/#lessons-whose-sources-changed). **Draft again from the sources** writes the lesson anew from the current documents, in the kit's language; it is a plain reading lesson without the block's examples, so compare it before you apply it.

A course made before this was in place stands on no documents: compose it again from the kit to link them.

## Sources and catalogue

A course uses only sources from the source register. Only the address, licence and rules are kept, never content; every source is checked monthly.

- **Have sources looked for:** the source agent searches what this course needs and enters only what its licence or terms clearly allow (at most 0 € of AI and searches; it asks first).
- Each source shows **What it offers**, its licence (**CC0**, **CC BY**, **CC BY-SA** and others), **Cautions**, the **Questions it answered**, **What the statements rest on** and the **Material taken** from it (with a warning where the licence doesn't allow it). Its profile says what it **Teaches**, its **Competencies** and what it **Needs first**.
- **Let a source in yourself:** add a source without the agent's check, giving **Why it may be used**; you carry the responsibility.
- **Take as a course source:** use one of your own pages for this course.
- **Take out of use:** removes a source; statements resting on it go to a person to check.

The catalogue lists the approved blocks with their topic and **Competencies**.
