---
title: "Lab tasks for a class"
sidebar:
  order: 28
---

**Where:** Menu → Teach → Classes → a class → “Lab tasks” tab



Give the class a task in the lab: each learner works on their own copy, hands it in, and you decide. Learners find the task on their class's page.

Only the class's own trainers see its lab tasks, the learners' copies and what they hand in: whoever made the class and every trainer added to it as a teacher. Other trainers of the organisation don't see them; add them to the class as a teacher when they should.

## How to

1. Click “New lab task”. A large window opens above the task list; enter a title and choose the language (or an environment, see below).
2. Write the instructions in Markdown: what learners should do, and what counts as done.
3. Prepare the starting files. Each learner's copy starts with them.
4. Add hidden checks if you like, choose who decides and, optionally, a due date. Click “Save task”; the window closes. “Edit” on a task opens the same window (**Edit lab task**).
5. “Overview” shows every learner with their state (**Not started**, **Working on it**, handed in, decided), tests and when they last worked. “View” opens the submission in a window.
6. In that window, add line comments, write feedback and choose “Passed”, “Not passed” or “Return for changes” at the bottom; the window closes. A returned submission can be handed in again. The learner gets your decision in their messages and under News for you on their Overview.

## Fields and buttons

- **Environment:** “None (an exercise)” runs the program in the lab as an exercise. With an environment, learners work in a session of their own, with services, a command line and a preview. Choosing an environment sets the task's language.
- **Compose a new one:** Opens **Compose an environment**: a template (or **Start without a template**) or a base, a resource class and building blocks. Give it a name and click “Save and build”; **Save as an organisation template** offers it to the other trainers too. **The organisation's environments** lists those already built. Its state shows beside it; “Test the environment” and “Build again” are there once it is chosen. “Test the environment” opens a project of your own in it, started from the task's starting files (for a workplace lab task: its scenario).
- **Kind of lab:** For a task in the workplace lab, the language field is called **Kind of lab** and shows the workplace lab; it comes with the environment. Such a task has no hidden checks, no time limit and no test-decided review: the trainer decides, and the scenario's checks show in **Workplace lab of the class**.
- **Hidden checks:** Unit tests in Python (def test_…(): functions with assert) and JavaScript (test("name", () => …) calls). Input/output tests work in every language: the program gets the input and must print exactly the expected output.
- **Time limit per run (seconds):** How long a single run may take.
- **Who decides:** “The tests decide”, “The trainer decides”, or “Tests check first, the trainer decides”. For a web page the trainer always decides.
- **Comments on lines:** In a submission, add a comment to a file and line. The learner sees it with their submission.
- **Lab hours per participant:** A folded part above the tasks, shown once a task uses an environment; its line says the hours set. Open it to change how many hours each participant has for the class's tasks in a lab environment. Empty means no limit.
- **AI costs in the workplace lab:** A folded part beside the lab hours, shown once a task uses an environment; its line says the limits that apply. In a workplace lab the AI agent runs on your organisation's AI. **Per session (€)** limits what one session's agent may cost, **Per learner and day (€)** what one learner's agent may cost in a day (in the learner's own time zone). Leave a field empty for the defaults: 0 € per session and 0 € per learner and day. Your organisation's daily AI budget applies on top. Choose **Save**.
- **Workplace lab of the class:** A folded part beside the lab hours, shown once the class has a task in the workplace lab; its line says how many copies there are and how many sessions run. Only the class's teachers see it (ADR 0554).
  - **Learners:** each learner's copy with **Session running** or **No session**, and the newest stored check below the name (**Last check** *date*: **2 of 3 passed**, or **couldn't be read**). **Check all now** reads the scenario's checks in every running session at once (a few at a time; it may take a moment) and shows per learner how many passed (**2 of 3 checks passed**) and which; **Checked** says when. **Check now** in a row reads only that learner's checks (only while their session runs). A session that can't answer says why. **2 events waiting** means two class events wait for that learner's next session. Every check is kept (ADR 0557).
  - **Details** opens the learner's part below the row, **Hide details** closes it, with two tabs:
    - **History:** every stored check of the learner, newest first: when, what started it (**Check of the whole class**, **Check of this learner**, or **Milestone** *key* when the learner checked a milestone), **by** whom, and how many passed. Below each check, what changed since the check before: ↑ *check* **now passed**, ↓ *check* **now not passed**, or **No change since the check before**. **All checks** opens the full list of that check. **Older checks** loads more. A check that **Couldn't be read** says why (mostly: the workplace app wasn't up yet). The newest 200 checks of a copy are kept; they go with the copy. **No checks stored yet.** shows before the first one. Above the checks, **Events kept for the next session** lists the events kept for this learner with their state: **waiting** (**until** *date*), **sent**, **failed**, **dropped: no longer in the scenario**, **expired** or **not sent: withdrawn**. **Don't send** withdraws a waiting one (you confirm first).
    - **AI log:** that learner's AI log.
  - **Events:** the scenario's manual events, read from a running session, with how many sessions run now. With no session running, the events last read from a session of the class are shown (**Events as last read from a session of the class:** *date*; kept 7 days). **Send to the class** fires the event in every running workplace session of the class at once, for example a new mail arriving; you confirm first, with the event and the number of sessions. Tick **Also for learners without a running session** to keep it for the others: they get it right after their next session start, once the workplace app is up. It waits up to 7 days, then expires; it is dropped if their scenario no longer has the event; withdraw it in the learner's **History** (**Don't send**). With the box ticked you can send while no session runs; you then confirm keeping it for the class's learners. Afterwards each learner's result shows: **sent**, **no session running**, **failed** with why, **waits for the next session** or **already waiting** (it was kept before and is still waiting). Each sending is kept in the audit log, with counts only.
- **AI log of a learner's copy:** In the window of a learner's submission (**View**), **AI log** shows each call their workplace lab agent made to the model: what it sent, the tool calls and the answer, with tokens and cost. While the part is open it reads new calls by itself, so a running session's calls show without reloading the page. Read-only; only the learner, the project's editors and the class's trainers see it.
- **Open the task as learners see it:** At the bottom of the submission window; shows the task from the learners' side.
- **Edit and Archive:** Changed starting files reach only copies made afterwards. Archived tasks are no longer shown to learners.
- **The environment's version:** A task keeps the version of its environment it was given, with its learners' copies, while it runs (until it is archived, or 30 days after its due date): a newer version of the platform's base doesn't change it. When the platform moves the running courses to the newest version for a security fix, you find “*task* now runs in the newest version of its lab environment” under News for you, and the learners' copies move with the task. Their files stay as they are.
