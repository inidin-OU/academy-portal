---
title: "Insights for one course"
sidebar:
  order: 30
---

**Where:** Menu → Teach → Insights → click a course



How a course is going: how many learners it has, how many finished, and where they get stuck. You see the insights of the courses you teach: those you made and those assigned to a class you teach. Administrators see every course. Three figures sit at the top: **Learners**, the share who **Finished the course** and the **Average progress**. The tabs below go into detail.

## Fields and buttons

- **Progress:** “Where learners stop” shows, item by item in course order, how many learners started and finished it (**Item**, **Started**, **Finished**); big drops show where people give up. “How well learners know each topic” shows the average for each topic and how many know it well (**Topic**, **Learners**, **Average**, **Know it well**). With deep dives or choices, “Deep dives and choices” shows each way (**Way**, **Started**, **Finished**, **Chosen**).
- **Videos:** For each video of the course, how many people were still watching at each point of it (**From**, **Viewers**).
- **Questions:** The **Hardest questions**: the ten questions answered correctly least often come first, with the number of **Answers** and the share **Correct**.
- **Learners at risk:** People who are likely not to finish, with how far they are, their chance of finishing and why: e.g. not active for some days, less than a quarter of the course done, a low average quiz score or failed attempts. Each is marked “Needs help”, “Keep an eye on” or “On track”.
- **Ratings:** The stars and comments learners gave the course: the average, how many gave each number of stars, and the comments, shown without names.
- **Show chart / Show table:** Switches a figure between its chart and a table.
- **← Insights:** Back to the list of courses.

## What the figures mean

Every figure is worked out the moment you open the page, from what is recorded then. Nothing waits for a nightly run: reload the page to see newer figures. Unless the table names a period, a figure covers everything since the course began.

“Learners” on this page means the people who have started at least one item of this course or answered one of its questions. Trainers and administrators are not counted, even when they take the course themselves, and neither are the people left out under Limits. Someone assigned to the course who hasn't opened anything yet is not counted.

| Metric | What it counts | Period | Updated | Read it as |
|---|---|---|---|---|
| **Learners** | The people who have started this course (a lesson or a quiz), without its trainers and administrators. | Since the course began | When you open the page | How many people actually began. Compare it with the people you assigned to see who hasn't started. |
| **Finished the course** | The share of learners who finished every item of the course as it is now. An item counts once per person, however often they repeat it. | Since the course began | When you open the page | Items you add later lower it: someone who had finished counts as unfinished until they do the new item. |
| **Average progress** | For each learner, the items they finished divided by all items of the course; then the average over all learners. Someone with nothing finished counts as 0 %. | Since the course began | When you open the page | A low average next to a fair share who finished means many people stopped early. |
| **Where learners stop** | Per item: **Started** is the learners who opened it, **Finished** those who finished it. Each person counts once per item. | Since the course began | When you open the page | A drop from one item to the next shows where people give up. Many who started an item but didn't finish it point to an item that is hard, long or unclear. |
| **Deep dives and choices** | Per deep dive and per way of a choice: **Started** is the learners who opened one of its lessons, **Finished** those who did all of them, **Chosen** (choices only) those who chose the way, by hand or by learning in it. A way that shows another course counts only what learners did through this course, not that course's own learners. | Since the course began | When you open the page | Deep dives are optional and never count towards finishing the course; few starts mean few learners took the offer, not that they gave up. |
| **How well learners know each topic** | Per topic of the course: **Learners** is those with an estimate for it, **Average** their average estimated mastery, **Know it well** the share whose estimate is at least 95 %. Only evidence that no AI wrote or judged counts: answers to practice questions the AI wrote are left out. | The current estimate | The estimate changes as people answer questions; the figure is worked out when you open the page | An estimate, not a test result. A low average marks a topic worth repeating or explaining another way. |
| **Videos** | Per video: **Viewers** is the learners who watched any part of it. The chart splits the video into 5-second stretches and shows how many of them watched each one; a person who watches a stretch twice counts once. | Since the course began | Recorded while people watch; the figure is worked out when you open the page | A curve that falls early means people leave early. A bump means people go back and watch that part again. |
| **Hardest questions** | Per question in the course's quizzes and video checkpoints: **Answers** is how often it was answered, every attempt counted, repeats too; **Correct** is the share of those answers that were right. The ten with the lowest share are shown. A question nobody has answered yet doesn't appear. | The latest 20,000 quiz answers of the course | When you open the page | A low share may mean a hard question, but also unclear wording or a wrong answer key: check the question first. |
| **Learners at risk** | Up to 20 learners who haven't finished, the lowest chance of finishing first, each with how much is done, the reasons and the chance. | The current state; failed attempts of the last 14 days | When you open the page | An estimate of where a word from you may help, see below. |
| **Ratings** | One rating per person who finished the course; a changed rating replaces the earlier one. The average is rounded to one decimal; the latest 200 comments are shown. | Since the course began | As soon as someone rates | With few ratings, a single one moves the average a lot. |

### Learners at risk: how the chance is worked out

The chance of finishing is a simple, open calculation from four signals, not a trained model:

- how much of the course is done (this weighs most),
- the days since the person last did something in this course (worked on an item or answered a quiz), counted up to 30 days,
- their average quiz score over all attempts at the course's quizzes (60 % is assumed while they have taken none),
- their failed attempts in the last 14 days, counted up to 10.

Under 30 % shows as **Needs help**, from 30 % to under 60 % as **Keep an eye on**, and 60 % or more as **On track**. A reason is listed when someone has not been active for 7 days or more, has done less than a quarter of the course, has an average quiz score under 60 %, or failed 2 or more attempts in the last 14 days. “Nobody needs attention right now.” means every learner has finished.

Read it as a hint, not a verdict. The calculation knows nothing about holidays, illness, a busy week or learning done elsewhere, and someone who has only just started has little done, so they show as **Needs help** until they get going. A good next step is a supportive one: ask whether they need anything, point them to the item where they stopped, or offer a short session. Don't use it to judge someone's performance or for decisions about their work.

## Limits

- **People left out by their own choice:** Someone who objected to profiling, or restricted “Evaluation and profiling of your learning”, under Your picture → My data → My rights, is in none of the figures on this page, not even in the counts. With that restriction, which videos they watch is not recorded at all. Someone who restricted “Your course work” has no progress or answers recorded, so they don't appear either. The page doesn't say how many people are left out. See [Your rights over your data](/en/learn/my-rights/).
- **Topics only when your organisation allows it:** “How well learners know each topic” is filled only while **Learning estimates in the skill matrix** is on and an administrator or HR has confirmed that your organisation doesn't use it to evaluate people's performance. Otherwise the chart shows a note instead of figures. See [AI functions and system cards](/en/manage/ai-functions/#learning-estimates-in-the-skill-matrix).
- **Estimates are not certainties:** The knowledge per topic and the chance of finishing are both estimates. Neither says anything certain about a person.
- **Changes to the course:** Progress is measured against the items the course has now. A deleted item drops out of every figure; a new item counts as not finished for everyone.
- **Very large courses:** For the hardest questions, the average quiz score and the failed attempts, only the latest 20,000 quiz answers of the course are read.
