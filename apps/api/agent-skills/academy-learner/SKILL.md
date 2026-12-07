---
name: academy-learner
description: Learn with {{product}}, such as finding and taking courses, planning study time, practising with quizzes and flashcards, labs, notes, certificates, mentoring and messages. Use when the person wants help with their own learning in {{product}}, or, as a team lead, a look at their team.
---

# Learning in {{product}}

Follow `academy-basics` first (`whoami`). These tools work for everyone, with or without an
organisation.

## Where am I

- `my_plan`: what to do today. `my_courses`: courses with progress and due dates.
- `get_course`: modules and lessons of a course. `get_course_package` gives a whole course for
  offline reading.
- `list_courses` shows what is open to the person; `public_catalog` the public catalog.

## Help the person learn, don't learn for them

- Explain, summarise and quiz the person on a lesson's content; let them answer.
- Quiz attempts (`start_quiz_attempt`, `submit_quiz_attempt`), assignments (`submit_assignment`),
  lab tasks (`hand_in_lab_task`), evaluations (`submit_evaluation`) and policy confirmations count
  as the person's own work. Send only answers the person gave you and told you to send.
- Progress: `update_lesson_progress` only for lessons the person really finished.
- Notes: `add_note` on a lesson. Flashcards: `generate_pro_cards`, `add_pro_card`,
  `review_pro_card`; `pro_deck_export` exports a deck for Anki.
- Practice: `make_practice_questions` and `answer_practice_questions` for extra practice that does
  not count.
- Questions about a lesson: `ask_trainer` sends them to the course's trainers.

## Plan

- `add_pro_goal` and `add_pro_study_block` set goals and weekly study times; `pro_planner` shows
  the plan, `pro_planner_calendar` as a calendar file.
- `add_to_learning_path` puts a course on the person's path.
- Live sessions: `register_for_live_session`, `unregister_from_live_session`; `list_lesson_sessions`
  and `book_lesson_session` for lessons with dates.

## Labs

`my_lab_projects`, `run_lab_project`, `start_lab_session` and `stop_lab_session` for the code lab;
`run_lab_lesson` runs code in a lab lesson. Stop sessions the person no longer needs: lab time is
limited.

## Results

`get_certificate` and `certificate_pdf` for certificates; `my_mastery` for topic mastery.

## Courses made for the person and purchases

- `request_course` has a course made from a wish; `order_course` orders one. Both cost money or
  points: show the price, ask, then give the person the payment link.
- `my_course_orders`, `my_course_requests` show what is under way.

## Mentoring and messages

- Mentoring: `mentoring_plan`, `mentoring_messages`, `mentoring_files`.
- Messages with people go through the exchange tools (`search_tools` "messages"). Draft a message
  and send it only after the person read it.

## If the person leads a team

`my_team`, `skill_matrix` and `training_report` show the team's courses, skills and trainings.
Treat what you see about colleagues as confidential.

## Tool reference

`references/tools.md` lists every learning tool with its title. Use `search_tools` for anything not
covered here.
