---
title: "Deactivating, archiving and deleting a course"
sidebar:
  label: "Deactivate, archive, delete"
  order: 7
---

**Where:** Course editor → “Settings” tab → **Status**; Menu → Teach → Courses → “Archive” tab

A course has a way out in three steps. A trainer takes them for their own courses (the ones they made, or that were made on request for them); for a course another trainer made, the part **Status** says that only its author or an administrator may change it. The organisation's administrators take the steps for every course of the organisation, under Manage → Organisation → Courses on request → **Status & deletion**. Each step asks first.

| | Catalogue, offers, new learners | People already learning | Where you find it |
|---|---|---|---|
| **Deactivated** | Out: nobody new can be assigned, enrol or buy it | Keep learning | “Courses” tab, marked **Deactivated** |
| **Archived** | Out | Can no longer open it | “Archive” tab |
| **Deleted** | Out | Can no longer open it | Trash, then gone |

## How to

1. Open the course, then “Settings” → **Status**. The line under **Status** in the side list says where the course stands: **Active**, **Draft**, **Deactivated** or **Archived**.
2. Choose the step:
   - **Deactivate (pause):** “Deactivate”, then confirm. Only a published course can be deactivated. “Reactivate” ends the pause with one click.
   - **Archive:** “Archive” opens a window with how many people learned in the course; confirm with “Archive”. The course moves to the “Archive” tab.
   - **Delete:** “Delete course” opens a window that lists **What disappears** and **What stays**; confirm with “Delete course”. The course goes to the trash.
3. To bring an archived course back, open Teach → Courses → “Archive” and click “Restore” (or **Restore from the archive** in its settings). It comes back as it was: published or draft, and still deactivated if it was.

## Fields and buttons

- **Deactivate (pause):** The course leaves the public catalogue and marketplace offers. Nobody new can be assigned to it (people, classes, mandatory trainings, mentoring, rules, a learning platform), enrol or buy it. Whoever is already in it keeps learning: people enrolled or assigned before the pause, members of its classes and teams from before, and anyone who has already started it. In the “Courses” tab it carries the badge **Deactivated**; “Show” → **Deactivated** lists only those.
- **Reactivate:** Open to new learners again, and back in the catalogue if it is listed there.
- **Archive:** Out of the main list and closed to learners. In **My courses** learners find it under “Archive”; their notes, certificates and badges stay.
- **Restore:** Takes a course out of the archive. A course that a decision about reported content removed is marked **Removed by a moderation decision** and can't be restored.
- **Delete course:** Into the trash at once: it disappears for everyone. You can restore it from your trash for 30 days, your administrators for 60 (Manage → Trash). Then it is deleted for good.
- **What disappears:** When it is deleted for good: its lessons, sections, deep dives and choices, versions, handouts, pictures in lesson texts, audio version, learners' progress, answers, hand-ins and notes in it, enrolments and class assignments, translations' link to it, and every file of it in storage.
- **What stays:** Rounds of mandatory training with their certificates, badges learners earned, and purchases with their invoices. They keep the course's title, so learners and accounting still have them. Media from your library that lessons showed (videos, presentations, diagrams, whiteboards) stay in the library.

## When it can't be archived or deleted yet

The window lists what holds the course; end that first:

- **A mandatory training requires it (teams):** stop requiring it: “Remove” on the training's line of the team (People → Teams). Completed rounds stay on record.
- **A programme holds it:** take it out of the programme's blocks, or archive the programme.
- **Other courses show it as a deep dive or choice:** remove the way from those courses.
- **A marketplace offer sells it:** archive the offer or take the course out of it.
- **Live sessions belong to it** (only for deleting): delete them or move them to another course first; without the course they would be open to every member.
- **A purchase of it is not paid yet** (only for deleting): wait until it is paid or has expired.

A deactivated course can always be deactivated and reactivated: the pause lets everything that runs keep running.

## For AI agents (MCP)

Agents use the same steps: `course_removal` (what goes, what stays, what stops it), `deactivate_course`, `reactivate_course`, `archive_course`, `unarchive_course`, `delete_course` and `list_archived_courses`. They ask you before each change.
