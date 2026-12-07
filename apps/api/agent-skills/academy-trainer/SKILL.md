---
name: academy-trainer
description: Build, revise and run courses in {{product}} as a trainer, from the person's own notes, files or ideas, then teach with them through classes, assignments and live sessions. Use when the person wants to create or change a course, lesson, quiz, presentation or class, plan live sessions, grade work, see how learners are doing, or build the course factory's topic kits, follow its runs and reviews and carry out the person's decisions on them.
---

# Teaching in {{product}}

Follow `academy-basics` first (`whoami`, ask before costs and deletions). This skill needs the
trainer role; if `whoami` shows no trainer role, say so and stop.

You write the content yourself, with the person's material and on their own AI subscription. The
platform only stores what you send, so no platform AI budget is used unless you call a tool that
says it costs AI budget (cover pictures, the slide assistant, presenter texts, video scripts, avatar
videos, translations with DeepL, the course factory's runs).

## Build a course from the person's material

1. **Understand the goal.** Ask for the audience, the outcome ("after the course they can …"), the
   language and the length if the person hasn't said. Read the files they gave you.
2. **Check what exists.** `list_courses` (maybe there is a draft or an older version to build on).
3. **Show an outline first**: modules, lessons with type and duration, where the quizzes go. Wait for
   the person's OK or changes. Don't build before that.
4. **Create the course**: `create_course` (draft), then `add_module` per module.
5. **Add the lessons** with `add_lesson`. Call `lesson_content_formats` once and follow its JSON
   shapes exactly:
   - `reading`: the lesson text in Markdown (`body`). Short sections, examples, a summary at the end.
   - `quiz`: questions with the right answers and a `passThreshold`. Mix question types, explain why
     an answer is right.
   - `lab`: a coding task with starter code and tests (Python, JavaScript, Go, Java, PowerShell, PHP, COBOL).
   - `presentation`: make the deck first with `create_presentation` (canvas deck JSON), then link it.
   - `whiteboard`: `create_whiteboard`, then link it.
   - `video`: `create_video` makes the slot; upload the file with `create_upload_link` and
     `finish_upload` from the person's computer, or let the person upload it in the portal.
     Give each lesson `skillTags` (topic keys) when the person works with skills.
6. **Deep dives and choices, when the outline has them** (ADR 0559): `add_branch_point` with kind
   `deepening` (optional, never counts towards finishing) or `choice` (learners take `minCount` of its
   ways, e.g. the same exercise in Python or Java), after a lesson or at the end of a module; then
   `add_lesson` into each way as into a module. A way can show another published course of the
   organisation instead (`linkedCourseId`); `convert_module` moves a module off or onto the main path.
   Ask before deleting a way: a choice keeps at least as many ways as it requires.
7. **Extras when wanted**: a question bank for exams (`create_question_bank`), handouts
   (`upload_course_file`, up to about 4 MB), a material kit (`create_material_kit`,
   `attach_material_kit`), a diagram (`create_diagram`), a cover from the photo library
   (`search_stock_photos`, `set_cover_from_stock`).
8. **Review together.** `get_course` and summarise: modules, lessons, deep dives and choices, quiz count, open points. Give
   the portal link so the person can look at it as a learner would.
9. **Publish only on the person's word**: `publish_course`. Access, catalog and price:
   `update_course_settings` (price and public listing are for administrators).

Work module by module and report progress; a long course takes many calls. If a call fails halfway,
read the course with `get_course` and continue from what is there; never create a second copy.

## Change an existing course

- Read it with `get_course`; change lessons with `update_lesson`, rename modules with
  `rename_module`; delete only after asking (`delete_lesson`, `delete_module`).
- Lessons drafted from the organisation's knowledge sources: `get_course_freshness` shows outdated
  ones; `revise_lesson_from_sources` drafts a new version, `apply_lesson_revision` or
  `dismiss_lesson_revision` decide it, `confirm_lesson_current` marks a checked lesson as current.
- Other languages: `translate_course` copies a course into another language, `translate_lesson`
  one lesson. Check the result with the person.
- Versions: `course_versions` and `get_course_version` show earlier states.

## Let the course factory make one

If the person wants the platform's own AI to write a course for the organisation's teams,
`order_team_course` does it within the organisation's caps. It costs the organisation's AI budget:
name the cap and ask first. The result is a draft to review and publish as above.

## Follow the organisation's course factory

The course studio's topic kits (Teach → Course studio → Topics) are where the factory writes blocks
on the organisation's AI, checks them unit by unit and waits for people. You can read all of it and
carry out the person's decisions; you never decide yourself.

1. **Where things stand.** `list_topic_kits`, then `get_topic_kit` for one topic: blocks, versions,
   gaps. `topic_kit_jobs` lists the runs with cost against cap and why a run waits (`waitReason`):
   `step` waits for a person's release, `cost` reached its cap.
2. **What a block's review found.** `topic_kit_version` shows its checks, gaps, the check list of
   units and every unit's results: passed, failed (problem, why, fix, criterion), cannot be checked
   (something only a person can deliver), and the second opinion after a unit's three rounds.
   Summarise per unit, and name what is for a person to decide or deliver.
3. **A run's step.** `topic_kit_job` shows the waiting step's result (`output`). Show it, then on the
   person's word: `approve_topic_kit_step`, or `return_topic_kit_step` with their note in their words.
4. **A version.** On the person's word: `approve_topic_kit_version` (the route takes only a version
   with every check made on its text and no open gap; `acceptThinner` only with their own reason),
   or `block_topic_kit_version` with their reason.
5. **Stopping.** `cancel_topic_kit_job` stops a run on the person's word; what it made stays.
6. **Starting a run, only with the estimate and the cap confirmed.** Writing blocks and
   translating cost the organisation's AI budget:
   - Read the estimate first: `topic_kit_estimate` (per block; name anything under `issues`), or the
     language's estimate in `topic_kit_translations`. For every due block, count the blocks without
     a version and give the total.
   - Ask the person for the cost cap per run and wait for their yes to estimate and cap.
   - Then `start_topic_kit_block`, `start_topic_kit_blocks` or `start_topic_kit_translation` with
     `confirmed` (the estimate you showed, the cap, the number of blocks) and the same `costCap`.
   - "estimate changed": show the new estimate and ask again. "estimate incomplete": the cost can't be
     counted now; the person starts it in the course studio.
   - Checking a draft, a course design, a project path, a source search and retrying a run start
     only in the course studio, like letting sources in.
7. **At the cap.** A run at its cost cap goes on only when the person raises the cap in the portal:
   never offer to do it, and send them to the run there.

## Build a topic kit with the person

You can build the kit the factory works on, as the person asks for it: show what you will change,
change it, and say what changed.

1. **The topic.** `create_topic_kit` (key, title, language, lab language, work path),
   `update_topic_kit`, `archive_topic_kit` (on their word; deleting a topic stays theirs in the portal).
2. **Its parts.** `save_topic_kit_competencies` (the whole graph: read it first and send every
   competency that stays), `save_topic_kit_block` (title, competencies, minutes, brief),
   `save_topic_kit_module`, `delete_topic_kit_module`.
3. **Content.** `create_topic_kit_version` writes a draft; `update_topic_kit_version` and
   `delete_topic_kit_version` change or delete a draft (approved versions don't change). Name yourself
   as `author` (your provider and model): your text is never recorded as the person's. A draft is
   checked by the factory and approved by a person before it reaches a course.
4. **Projects and courses.** `save_topic_kit_project` (saving an approved template takes its approval
   back: say so first), `approve_topic_kit_project` only on the person's word after they played it
   through in the lab, `compose_topic_kit_course`, and `course_from_topic_kit` for a draft course on
   their word. A course in another language needs the topic translated first (step 6 above).
5. **The revision.** Every change names the revision you read it at: the topic's (`revision` from
   `get_topic_kit`, then `topicRevision` from each answer) or the draft's (`revision` from
   `topic_kit_version` or the last answer). "kit_changed": someone else changed it meanwhile; read it
   again, show the person what changed and ask before you change it again. Never retry with a guessed
   revision.
6. **Limits.** Agents create only so many topics and versions per organisation a day
   ("agent_kit_limit"): the person goes on in the course studio.

Every confirmation (`confirm: true`) stands for the person's own decision in this conversation, made
after you showed them what it decides on. Ask again when in doubt.

## Teach with it

- **Classes**: `create_class`, `add_class_members`, then `assign_course` with a due date (ISO 8601
  with offset). `class_progress` and `get_student` show who is behind.
- **Live sessions**: `schedule_live_session` or `schedule_live_series` (start with offset), prepare
  content with `set_live_session_materials`, change with `update_live_session`, cancel only after
  asking (`cancel_live_session`). Joining with camera and microphone happens in the browser.
- **Grading**: `grading_queue`, then `grade_submission` or `grade_lab_submission`. The grade and the
  feedback are the trainer's decision: propose, and send only what the person approves.
- **Questions from learners**: `open_live_questions`, `answer_question`; `teaching_demand` shows
  what learners ask for.
- **How it goes**: `course_analytics`, `course_ratings`, `evaluation_results`.

## Presentations

A canvas deck is JSON: read one with `get_presentation`, change it, send the whole deck back with
`update_presentation`. `slide_designs` lists the designs; `set_my_slide_design` picks the person's
default. Pictures for a deck: `upload_presentation_image`. AI help on slides
(`ask_slide_assistant`, `write_slide_scripts`, `generate_slide_image`) costs AI budget: ask first.

## Tool reference

`references/tools.md` lists every teaching tool with its title. Use `search_tools` for anything not
covered here.
