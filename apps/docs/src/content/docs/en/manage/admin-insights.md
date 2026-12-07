---
title: "Insights for the organisation"
sidebar:
  order: 23
---

**Where:** Menu → Manage → Insights



How learners are doing across your organisation's courses, where they get stuck, and what the AI help costs. Trainers open the same page under Teach → Insights, but they see only the list of courses: the figures at the top and the AI costs are shown to administrators only.

## Fields and buttons

- **Learners, items finished, published courses:** With how many were active in the last 7 days and what was finished in the last 30 days.
- **AI costs (estimate):** An estimate based on how much the AI was used in the last 30 days, also per feature: AI tutor, practice questions and suggested answers in live sessions.
- **How good the AI tutor's answers are:** How often its answers came from your own courses (**Answers based on your course material**), and how often learners rated an answer helpful.
- **Courses:** Choose a course; its page has the tabs “Progress” (who finished, average progress, where learners stop, how well they know each topic), “Videos” (how long people watch), “Questions” (the hardest first), “Learners at risk” (with their chance of finishing and why) and “Ratings”. What each of those figures counts is explained under [Insights for one course](/en/teach/course-insights/).

- **AI costs by feature**, **Estimated cost**, **Questions to the AI** and how many were **Rated helpful by learners**; per course the **Hardest questions**.

## What the figures mean

Every figure is worked out the moment you open the page, from what is recorded then. Nothing waits for a nightly run: reload the page to see newer figures. “The last 7 days” and “the last 30 days” always run back from now.

| Metric | What it counts | Period | Updated | Read it as |
|---|---|---|---|---|
| **Learners** | Everyone in your organisation except trainers and administrators, whether or not they have started a course. | Now | When you open the page | The size of your learner group. |
| “active in the last 7 days” | Of those learners, the people who worked on an item or answered a quiz. | Last 7 days | When you open the page | Compared with **Learners**: how many are learning at the moment. |
| **Items finished** | Items of any course finished for the first time, by anyone in your organisation, trainers and administrators included. Each item counts once per person: repeating it adds nothing. | **Last 30 days** | When you open the page | How much learning got done, not how many people did it: one busy person can finish many items. |
| **Published courses** | Courses that are published now. Drafts and archived courses don't count. | Now | When you open the page | What learners can take at the moment. |
| **AI costs (estimate)** | The estimated cost of all AI calls your organisation's own AI providers served. The line below it counts those calls as questions to the AI. | Last 30 days | When you open the page | A guide to what the AI costs you, not the bill (see Limits). |
| **AI costs by feature** | The same calls split by the feature that made them, the most expensive first: **Feature**, **Questions to the AI**, **Estimated cost**. Besides the AI tutor, practice questions and suggested answers in live sessions, other features that use the AI appear by their internal name. | Last 30 days | When you open the page | Where the money goes. **Questions to the AI** counts every call, also those a feature makes on its own (writing a draft, say), not only questions people typed. |
| **Answers based on your course material** | Of the AI tutor's answers, the share that cited at least one of your sources. Answers in planning conversations are left out. “–” means there were no answers. | The last 30 calendar days, today included (days in your organisation's time zone) | Counted with each answer; the figure is worked out when you open the page | A low share means the tutor often answers from general knowledge: the material may not cover what learners ask. |
| **Rated helpful by learners** | Of the AI tutor's answers that learners rated, the share they rated helpful. Unrated answers don't count; a changed rating replaces the earlier one. A rating counts on the day of the answer. “–” means no answer was rated. | The last 30 calendar days, today included (days in your organisation's time zone) | Counted with each rating; the figure is worked out when you open the page | Few people rate answers, and mostly when an answer stood out: with few ratings, read it as a tendency only. |

## Limits

- **Estimated cost, not the provider's invoice:** Each call is costed at the prices entered for its model under Manage → Integrations → AI → **Prices (optional)**, as they were at the time of the call. For calls recorded without a cost, the prices your organisation now keeps for the model count, or else the platform's. A model without any price adds nothing to the cost, although its calls are counted. The provider bills by its own count and prices: discounts, free allowances, taxes, currency, price changes and any use of the same key outside the academy all make the invoice differ. For your accounts, take the provider's invoice. See [Integrations](/en/manage/integrations/).
- **The platform's AI is not included:** What the platform's own AI answers for free learners is the platform's, not your organisation's, so it is not in these costs or counts.
- **No person behind the AI figures:** The figures on the AI tutor are counted per day for the whole organisation, without who asked, what they asked or who rated.
- **People's own choices:** The counts at the top don't evaluate anyone, so they include people who objected to profiling. Someone who restricted “Your course work” under Your picture → My data → My rights has no progress recorded, so they add nothing to “active” or **Items finished**; someone who restricted “AI processing” makes no AI calls. On a course's own page, people who objected to profiling or restricted “Evaluation and profiling of your learning” are left out completely; in Manage → People they are marked **No profiling**. See [Your rights over your data](/en/learn/my-rights/).
- **A course's figures are estimates in part:** The knowledge per topic and the chance of finishing on a course's page are estimates. They say nothing certain about a person; use them to offer help, not to judge performance. See [Insights for one course](/en/teach/course-insights/#learners-at-risk-how-the-chance-is-worked-out).
