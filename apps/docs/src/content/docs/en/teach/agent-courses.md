---
title: "Building courses with Claude or Codex"
sidebar:
  order: 1
---

**Where:** in your own AI agent (Claude, Claude Code, Codex …), connected to the Academy with the skill **Teaching** installed

Your own AI agent can build a whole course from your notes, slides or documents: modules, lessons, quizzes, presentations, question banks and handouts. It writes with your material on your own AI subscription; the Academy only stores the result as a draft, so no AI budget of the Academy or your organisation is used. You check the draft in the Academy and publish it.

## Before you start

1. Connect your agent ([Connecting your own AI agent](/en/learn/assistants/)).
2. Install the skills from My AI agents → **Skills for your assistant**; as a trainer you get **Teaching** ([Skills for your assistant](/en/learn/assistant-skills/)). The skill tells the agent the order of the steps, the lesson formats and when to ask you.


3. Have your material ready: files on your computer (Claude Code, Codex), uploaded into the chat (claude.ai), or a description of what the course should do.

## Who does what

| Step | Who |
|---|---|
| Goal, audience, length, language | You tell the agent |
| Outline (modules, lessons, quizzes) | The agent proposes, you approve or change |
| Writing lessons, quizzes, decks | The agent, in the Academy as a draft |
| Checking the draft | You, in the Academy (Course → Content, and the learner's view) |
| Publishing, assigning, price | You decide; the agent does it on your word (price and public listing: administrators) |

## Step by step

1. **Say what you need.** For example: “Build a course *Fire safety for the night shift* from the three PDFs in this folder: 45 minutes, German, for new staff. A short quiz after each module, a final test with ten questions.”
2. **Check the outline.** The agent shows modules and lessons with type and duration before it creates anything. Change what you like (“make module 2 shorter, add a lesson on extinguishers”).
3. **Let it build.** It creates the draft course, then the modules and lessons one by one, and tells you how far it is. Lesson types it can make:
   - **Reading:** the lesson text in Markdown.
   - **Quiz:** questions with the right answers, explanations and a pass mark.
   - **Lab:** a coding task with starter code and tests (Python, JavaScript, Go, Java, PowerShell, PHP, COBOL).
   - **Presentation:** a canvas deck in the Academy's slide designs, linked as a lesson.
   - **Whiteboard:** an empty board for the lesson.
   - **Video:** the slot for a video; the agent uploads the file from your computer with a one-time link (Claude Code, Codex), or you upload it in the portal (see below).
4. **Extras on request:** a question bank for exams, handouts up to about 4 MB, a material kit, a diagram, a cover photo from the photo library.
5. **Check the draft** in the Academy: Teach → Courses → the course. Read it as a learner would ([Course content](/en/teach/course-content/)). Ask the agent for changes (“shorten lesson 4”, “one more question on escape routes”).
6. **Publish** when you are happy: tell the agent “publish it”, or click Publish yourself. Then assign it to a class with a due date (“assign it to *Night shift*, due 15 January”).

## What costs money

Writing with your own agent costs nothing in the Academy. These steps use AI or services of the Academy and cost your organisation's AI budget or credits; the agent names the cost and asks you first:

- cover pictures and slide pictures drawn by AI, the slide assistant, presenter texts;
- video scripts, AI avatar videos, audio versions of a course;
- translations with DeepL (documents, captions);
- having the course factory write a course for teams (“Have a course made for teams”), within your organisation's caps;
- having the course factory write blocks of a topic kit or translate a topic: the agent shows you the estimate and the cap first.

## Changing and running courses

The agent also helps after the first version:

- **Revise:** change lessons, rename modules, move content; delete only after it asks you.
- **Outdated lessons:** for courses made from knowledge sources it finds lessons whose sources changed and drafts a new version for you to apply or discard.
- **Translate:** copy a course into another language, or translate one lesson.
- **Classes:** create a class, add people, assign courses with due dates, see who is behind.
- **Live sessions:** plan a session or a series, prepare its content, change or cancel it (it asks first). Presenting with camera and microphone happens in the browser.
- **Grading:** it lists the submissions to grade and proposes grades and feedback; the grade you approve is the one sent.
- **Feedback:** course analytics, ratings, evaluation results and what learners ask for.

## Following the course factory

Your organisation's course factory (Teach → Course studio → Topics) writes blocks on your organisation's AI, checks them unit by unit and stops where a person has to decide. The agent can follow it for you and carry out what you decide:

- **Where a topic stands:** its blocks, versions and gaps, the runs with what they cost so far against their cap, and why a run waits (a step for you to release, or its cost cap).
- **What a review found:** every unit of a block with its result (passed, failed with the fix asked, can't be checked), and the second opinion after a unit's three rounds. The agent tells you what is for you to decide or deliver.
- **Your decisions:** release a run's step or send it back with your note, approve a block version or block it with your reason, stop a run. The agent shows you what you decide on first and acts only on your word; the log names the agent as the way it was done.
- **Starting runs, with your yes to the cost:** the agent can have blocks written (one, or every block that has none yet) and the topic translated into a language. It first shows you the estimate (per block and in total, or the language's) and asks for the cost cap per run; it starts only with your yes, and the Academy checks that the estimate and the cap are the ones you saw. If the estimate changed in between, the agent shows you the new one; if the cost can't be counted (a task without a model or a price), you start it in the course studio. The run's log says it was started by your agent.
- **Building the kit with you:** the agent can create a topic, change it or archive it, save its competencies, blocks, module and project templates, write and change draft versions, compose a course from a project and make a draft course from the topic. It names itself as the author of the texts it writes, so nothing it wrote counts as yours, and every draft is still checked by the factory and approved by a person. Approving a project template (after you played it through in the lab), deleting a draft or a module, archiving and making the draft course need your yes. If someone changed the topic since the agent read it (you in the course studio, or the factory), the Academy refuses the change; the agent reads again and asks you. Agents create at most 20 topics and 300 versions per organisation a day.
- **What stays in the course studio:** deleting a topic, checking a draft, a course design, a project path, a source search, retrying a run, letting sources in or giving a topic sources, publishing the course and **continuing a run at its cost cap**. A run that reached its cap waits for you in the portal; no agent can raise a cap, also not through the API.

## Limits

- **Files over about 4 MB** (videos, big SCORM packages): agents that run on your computer (Claude Code, Codex) upload them with a one-time link ([Large files with an AI agent](/en/teach/large-files-agent/)); in claude.ai or ChatGPT you upload them in the portal ([Upload files](/en/teach/upload-files/)).
- **The course studio's topic kits:** the agent reads them, carries out your decisions and starts the runs that have an estimate (see above); builds the kit with you; the other runs, letting sources in, deleting a topic and continuing a run at its cost cap happen in the course studio ([Topic kit in detail](/en/teach/topic-kit/)).
- **Price and public listing** of a course are set by administrators.
- The agent sees and changes only the courses you may see and change as a trainer.

## When something doesn't work

| What you see | Why | What to do |
|---|---|---|
| The agent says it has no teaching tools | Your account has no trainer role, or the agent was connected with less than everything | Ask an administrator for the trainer role; connect the agent again and allow everything |
| A lesson is refused with “Invalid arguments: …” | The lesson content doesn't match its type | Ask the agent to read the lesson formats again and retry |
| Publishing is refused | The course has no lesson yet | Add at least one lesson |
| The agent stopped halfway | A long course needs many steps; the chat ended or a step failed | Say “continue building the course”: it reads the course and goes on from there, without a second copy |

More in [When your AI agent has problems](/en/learn/assistant-problems/).
