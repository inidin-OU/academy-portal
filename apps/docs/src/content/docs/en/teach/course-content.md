---
title: "Course editor: Content"
sidebar:
  order: 4
---

**Where:** Course editor → “Content” tab



A course has a main path of **Modules** (numbered 1, 2, 3 … as learners see them), and each module has items (lessons, numbered 3.1, 3.2 …). Off the main path, a module can hold **deep dives** and **choices** (see below). Change titles and structure here. The tab has three parts: **Outline** (the modules, each folded with how many lessons and minutes it holds and how many branches hang at it; modules whose lessons need a look are open), **Handouts** and **Topic graph**.

## How to

1. Under “Outline”, click “+ Add module” and give it a name (**Module title**, e.g. “Getting started”; until then it is called **New module**).
2. In the module, click “+ Add item”: a window opens where you choose its kind and fill it in.
3. “Rename” changes a module's name. Click a lesson (or its “Edit”) to open it in a window with the parts **Content**, **Video** (for videos: captions, transcripts, checkpoints) and **Sources**. “Delete” moves it to the trash: it leaves the course at once, learners' progress on it is kept. You restore it under Learn → Trash for 30 days, your organisation's administrators for 60 (see [Trash](/en/learn/trash/)). Then it is deleted for good, with learners' progress on it.
4. In the part “Handouts”, add files to download (PDF, Office files, pictures, text, ZIP; up to 100 MB). Everyone who may take the course finds them on the course page and under Downloads.

## The lesson's Video part

For a video lesson, the part **Video** of the lesson's window holds:

- **Video file:** **Upload video** (the **Upload progress** shows how far it is), or a recording from the Studio. **Hide preview** folds the player.
- **Spoken language:** the language spoken in the video, for the transcript.
- **Subtitles (optional):** **Add subtitles** (later **Replace subtitles**): a .vtt or .srt file. It is also used as the written version of the video.
- **Add question to video:** a question that stops the video at a moment; learners answer it before they go on.

## Topic graph

The part **Topics and order** sets which topics build on others. The topics come from the course's items. **Learners see these topics first:** lists the starting topics. For each topic, **Must know first…** chooses the topics it needs; **Nothing needs to come first** marks a starting topic.

## Lessons whose sources changed

A lesson drafted from your organisation's documents, or made by the course factory from them ([Topic kit in detail](/en/teach/topic-kit/#your-organisations-documents)), is marked when a source changed (**Source changed since:** or **Source no longer available:** with the source). **Draft again from the sources**; when the new draft is there, the lesson shows **Revision ready**: **Show draft** / **Hide draft** to compare, then apply or dismiss it.

## Deep dives and choices

The main path is what every learner goes through. At any lesson, or at the end of a module, you can let the course branch off:

- A **deep dive** is voluntary. Learners are offered it where it branches off, may take it, and then go on with the next lesson of the main path. It **never counts** for the course's progress, its completion, certificates or required trainings. Use it for background, a practical case or more depth.
- A **choice** offers two **ways** or more, for example the same exercise in Python or in Java. You set how many of them a learner must complete (**Ways required**, 1 by default, e.g. 2 of 4). Only the ways a learner takes count, and the course is complete only when they finished that many at every choice. Nothing is locked: learners can go on with the main path and come back to the choice.

**Add one:** in a module, click **+ Deep dive** or **+ Choice** (it then branches off at the end of the module), or click **Branch off** beside a lesson (it branches off after that lesson). The window **New deep dive** / **New choice** asks:

- **Branches off:** after which lesson, or at the end of which module, learners are offered it. Afterwards they go on with the next lesson of the main path.
- For a deep dive: **Name of the deep dive**, an **Invitation** (one or two sentences learners see where it branches off: why it is worth it) and **Highlight it as recommended** (learners then see the offer as **Recommended**).
- For a choice: **Question of the choice** (e.g. “Which language do you work in?”), **Ways required**, and the names of its ways (**Way 1**, **Way 2**; **+ Way** adds another, up to twelve).

In the outline, deep dives and choices appear under the module they branch off, set apart with a coloured line and folded: **Deep dive: …** with “voluntary, never counts”, or **Choice: …** with “required · 2 of 4”, and where they branch off (“after 3.2”, “at the end of module 3”). Inside:

- **+ Add item** adds lessons to a deep dive or to a way of a choice, as in any module. Lessons there can be of any kind: quiz, lab, assignment and so on.
- **+ Way** (choices) adds a **New way** with its **Name of the way**.
- **Change** opens **Change the branch**: where it branches off, its name, invitation and mark, or the number of ways a choice requires.
- **Move to main path** turns a deep dive or a way into a module of the main path, right after the module it branched off. **Make it a deep dive** (on a module of the main path) does the opposite. Both first tell you how many learners have progress in the course and whose completion the move would make or take away; certificates already issued stay.
- **Delete** moves the deep dive or the choice's ways, with their lessons, to the trash; learners' progress is kept, and you restore each way from the trash. A module that deep dives or choices branch off takes them along to the trash and back.

**Proposed deep dives:** a course the course factory drafted from a topic kit can bring deep dives marked **Proposed**, for blocks that teach only what the topic doesn't require. Learners never see them. Check each, then **Take it over** (it stays as a deep dive) or **Throw it away** (it goes to the trash with its lessons). The course is published only once every proposal is decided; until then **Publish** answers that you should decide on the proposed deep dives first.

A choice always keeps as many ways as it requires, in all and in every class: deleting a way or moving it to the main path is refused when fewer would be left. Lower **Ways required** first, or delete the whole choice.

Changing a deep dive never asks for retraining: it doesn't count. Changing the ways or the number a choice requires changes who has completed the course: publish it with a change note, and ask for retraining only if the change needs it ([Versions](/en/teach/course-overview/)).

### Linking another course, copying a deep dive

A deep dive, or a way of a choice, can show **another course of your organisation** instead of lessons of its own. In the window for a new deep dive or a **New way**, choose under **Lessons** either **Lessons of its own** or “Show the course …”. Only a published course without a price and in no offer can be linked (the server refuses others with a reason).

- The way shows that course's main path **frozen on its current version**: learners of your course see and are graded on exactly those lessons, even when the other course changes. Under the way, “Shows … · version 3” says which; when the other course published a newer version, **Take over version 4** asks first how many learners have progress and whose completion it would make or take away, then shows the new version.
- Learners of your course learn these lessons inside your course only. They get no access to the other course itself: it doesn't appear in their courses, gives no certificate or badge, and its own deep dives and choices are not shown.
- If the other course later gets a price, is put into an offer, is withdrawn, or is no longer your organisation's, the way is marked **Not available** at once and learners no longer see it; a choice then counts without it.
- A linked way has no lessons of its own and can't be moved onto the main path.

**Copy to another course** (under a deep dive or a way) copies it into another course of your organisation as a deep dive there: choose the **Course** and where it branches off. Its lessons are copied, videos as copies of their own; SCORM and other packages and live sessions are not copied (the answer says how many) – link the course instead. A linked way is copied as the same link.

