# Role test scenarios

Test scenarios for every role and role combination, covering what the beta does ([features](../features.md)). Most can be clicked through by an agent in a browser (marked **Agent**); the ones marked **Human** need a person, a camera, a phone or a real outside system.

Each scenario names who does it, what to do and what must happen, and, where it matters, who must **not** be able to do it. A refusal is part of the result: a page that sends someone home, a missing menu entry, or an error message instead of a change.

## Contents

1. [Setting up](#setting-up)
2. [The cast](#the-cast)
3. [Why these combinations](#why-these-combinations)
4. [A. Menus](#a-menus): what each account sees
5. [B. Refusals](#b-refusals): pages and actions that must stay closed
6. [C. Organisations by area](#c-organisations-by-area)
7. [D. Free learners](#d-free-learners)
8. [E. The platform team](#e-the-platform-team)
9. [F. Accounts, sign-in and separation](#f-accounts-sign-in-and-separation)
10. [G. Only by a person](#g-only-by-a-person)
11. [Reporting results](#reporting-results)

## Setting up

A local Academy with development sign-in, as in [Local development](../development.md):

```bash
pnpm install
docker compose up -d
pnpm dev                                    # API on :4000 (AUTH_MODE=dev by default), web on :3000
pnpm --filter @academy/api exec tsx --env-file-if-exists=.env scripts/role-test-seed.ts
```

The seed (`apps/api/scripts/role-test-seed.ts`) creates the cast below once; run it again and it changes nothing. It doesn't finish a run that stopped half-way: it then says the cast is incomplete, and only an empty database helps. So run the role tests on a database of their own (a separate PostgreSQL and Redis, or at least a database of its own via `DATABASE_URL`), and start over by emptying just that one. `docker compose down -v` drops the whole development database, not only the cast.

- **Organisation accounts** sign in at http://localhost:3000/login with **development sign-in**: organisation (`rollen` or `zweite`) and email, no password.
- **Platform accounts** (free learners) sign in at the same page with email and the password `Rollen-Test 2026!`.
- **Emails** (invitations, sign-in links, tickets) are printed to the API's log while no mail server is set.
- **AI:** without a key the AI answers with a deterministic stand-in that quotes course passages; that is enough to test who may use what. Scenarios about the quality of answers need a key in `apps/api/.env` and are marked so.
- **AI for learners** is off in a new organisation, and the seed leaves it off; the stand-in doesn't change that. Before AI-2 and AI-3, admin@ switches it on (Organisation → Integrations → AI, "AI for learners"); AI-4 then switches it off again. Staff and free learners use AI either way.
- **Offline:** `pnpm dev` doesn't register the service worker. For COURSE-9 run the web app in production mode (`pnpm --filter @academy/web build && pnpm --filter @academy/web start`) or start it with `NEXT_PUBLIC_ENABLE_SW=1`, in a browser whose network the agent can switch off.
- **Lab:** code runs only on a lab node (ADR 0497): Docker with gVisor's `runsc` and the images assigned to it, installed from the lab node's repository. See LAB-1.
- **Payments:** scenarios marked *Stripe* need the platform's and an organisation's Stripe in test mode. A person enters the test keys (Admin console → Finance → Stripe; Organisation → Sales → Payments); the agent never handles keys. Pay with the card `4242 4242 4242 4242`, any future date, any CVC.
- **Two browsers:** some scenarios need two people at once (live sessions, messages, editing together). Use a second browser profile or a private window.

## The cast

### Organisation "rollen" (Rollen-Test GmbH)

| Account | Roles | Why it is in the cast |
|---|---|---|
| owner@rollen.test | global administrator + trainer | registered the organisation (whoever does also teaches); holds every duty and hands out accounting and HR |
| global-admin@rollen.test | global administrator | every duty without teaching: the global administrator alone |
| admin@rollen.test | administrator | runs the organisation, does not teach or learn |
| accounting@rollen.test | accounting | the organisation's money only |
| hr@rollen.test | HR | people development, required trainings, employment data |
| trainer@rollen.test | trainer | teaches; owns the course "Rollen-Testkurs", the class "Testklasse" and the live session "Live-Test" |
| mentor@rollen.test | mentor | mentors, no teaching |
| mentee@rollen.test | mentee | learns and books mentors; in the team "Vertrieb", reports to the manager |
| student@rollen.test | student | learns only; in the class and the team, reports to the manager |
| admin-trainer@rollen.test | administrator + trainer | insights move from teaching to running the organisation |
| admin-hr@rollen.test | administrator + HR | employment data appears once, under people |
| admin-accounting@rollen.test | administrator + accounting | learners appear once, under running the organisation |
| admin-student@rollen.test | administrator + student | an administrator who also learns |
| hr-trainer@rollen.test | HR + trainer | reports and compliance move from teaching to people |
| accounting-hr@rollen.test | accounting + HR | two separated duties without administration |
| trainer-mentor@rollen.test | trainer + mentor | teaching and mentoring side by side |
| mentor-mentee@rollen.test | mentor + mentee | both sides of mentoring |
| manager@rollen.test | student | line manager of student@ and mentee@ |
| lead@rollen.test | student | lead of the team "Vertrieb" |

The team "Vertrieb" (student@, mentee@, lead@ as lead) requires the course "Rollen-Testkurs". The trainer also has an unpublished course "Entwurf eines Trainers". "Rollen-Testkurs" is listed in the public catalogue.

### Organisation "zweite"

| Account | Roles | Why |
|---|---|---|
| owner@zweite.test | global administrator + trainer | a second organisation, for separation |
| trainer@rollen.test | trainer | the same email as in "rollen", but a separate account (ADR 0023) |

### Free learners (platform accounts)

| Account | Plan | Why |
|---|---|---|
| frei@lernen.test | free | signed up through the catalogue of "rollen" and took "Rollen-Testkurs" |
| pro@lernen.test | Pro (set by the platform team) | the same, with Pro |

### The platform team

The platform team are the admin console's own accounts, not portal accounts (ADR 0450); the console's `staff-cli` makes them. `neu@lernen.test` is a platform account that starts with `Start-Passwort 2026!`, which must be replaced at the first sign-in.

## Why these combinations

An organisation has eight roles and the platform team seven; together that is 255 and 127 possible combinations. They are not all tested one by one, because roles only add up: each role grants permissions ([`permissions.ts`](../../packages/contracts/src/permissions.ts)), and the API, the MCP server and the menu ask for a permission, never for a role. What a combination may do is what its roles may do together.

So the cast has:

1. **Every role alone**: each permission on its own, and that it opens nothing else. Whoever registers an organisation is global administrator and trainer; global-admin@ is the global administrator alone.
2. **Every pair the code treats differently**: where the menu moves an entry when a second role comes along (insights, reports, compliance, employment data, learners), or where a duty role starts or stops learning.
3. **Relationships that aren't roles**: line manager, team lead, class member, a separate account in a second organisation, free learner, Pro.
4. **Platform pairs** where areas overlap (operations + support), where reading meets writing (support + auditor), and the subject reviewer with and without content.

If a scenario fails for a combination, test the roles of that combination alone too; that shows which one brings the error.

## A. Menus

Sign in as each account and compare the menu on the left with the table. The menu has up to eight areas (Overview, Learning, Exchange, Teaching, People, Organisation, Finance, Platform) and Help at the bottom; an area with nothing in it is missing. Within an area, the entries are sorted alphabetically under their headings, so only check *which* entries are there.

**MENU-1 · Organisation accounts.** Agent. For each account of "rollen", note the areas and their entries. Expected:

| Area | Entries | Who sees it |
|---|---|---|
| Overview | Home | everyone |
| Learning | My courses, My classes, Live, Notes, Downloads, Lab, My skills, My evidence | everyone who has a role besides administrator, accounting and HR: trainer, mentor, mentee, student and every combination with one of them (owner@ too, as a trainer) |
| Learning | Mentors | mentees (mentee@, mentor-mentee@) |
| Learning or Exchange | Creative Space | whoever may take part in or run a Creative room (in Learning for those who learn, otherwise in Exchange) |
| Exchange | Community, Groups, Inbox | everyone |
| Teaching | Author, Classes, Course studio, Evaluations, Studio (with Recordings, Edit, Avatars), Presentations, Translate, Whiteboard, Diagrams | trainers (owner@, trainer@, admin-trainer@, hr-trainer@, trainer-mentor@) |
| Teaching | Insights | trainers who aren't administrators (trainer@, hr-trainer@, trainer-mentor@) |
| Teaching | Reports, Compliance | trainers without HR (trainer@, admin-trainer@, trainer-mentor@) |
| Teaching | Mentoring (under the heading Mentoring) | mentors (mentor@, trainer-mentor@, mentor-mentee@) |
| People | My team | line managers and team leads (manager@, lead@) |
| People | Skills, Review evidence | HR and line managers and team leads (hr@, admin-hr@, hr-trainer@, accounting-hr@, owner@, global-admin@, manager@, lead@) |
| People | Rules, Compliance, Reports | HR (hr@, admin-hr@, hr-trainer@, accounting-hr@, owner@, global-admin@) |
| People | Reports | line managers and team leads who don't teach (manager@, lead@) |
| People | Employment | HR without administration (hr@, hr-trainer@, accounting-hr@) |
| Organisation | People, Learners, Teams, Organisation, Sign-in, Integrations, Security, Retention, Knowledge, Tickets, Insights | administrators (owner@, global-admin@, admin@, admin-trainer@, admin-hr@, admin-accounting@, admin-student@) |
| Finance | Plan, Sales, Mentoring prices | accounting (accounting@, admin-accounting@, accounting-hr@, owner@, global-admin@) |
| Finance | Learners | accounting without administration (accounting@, accounting-hr@) |

Also check:
- admin@, accounting@, hr@ and global-admin@ have **no** Learning area and no Teaching area; admin-student@ has Learning.
- Under Organisation → People, administrators see *Staff* and *Employment*; under Teams, administrators see *Teams* (HR reaches the rules through People → Rules).
- student@ and mentee@ get the slim menu of the student portal: no Teaching, People, Organisation or Finance.
- Nobody in an organisation sees the Platform area.

**MENU-2 · Free learners.** Agent. frei@ and pro@: Overview → My learning; Learning → Find courses, Creative Space (if open to them), Planner, Flashcards, My documents, Lab, My insights; Exchange → Community, Inbox; Finance → Purchases, Pro. While signed in at an organisation whose course they take (both took one of "rollen"), Learning also has Live, Notes and Downloads. No My courses, My classes, Groups, Teaching, People or Organisation.

**MENU-3 · The platform team.** Agent. The platform rail has seven areas; each account sees the pages its roles read. Expected:

| Area | Pages | Who sees them |
|---|---|---|
| Overview | Overview | everyone except a subject reviewer alone |
| Operations | Attention, Server, Log | administrator, operations, support, auditor |
| Operations | Settings, Mail, Slack, Legal texts, Organisations | administrator, operations, auditor |
| Support | People, Tickets, Messages, Community | administrator, support, operations, auditor |
| Courses | Course studio | administrator, content, auditor, subject reviewer |
| AI | AI | administrator, operations, auditor |
| Finance | Learners, Pricing, Finance, Payments, Customers, Organisation plans, Stripe | administrator, accounting, auditor |
| Team | Team | administrator, auditor |

Also check:
- reviewer@ starts on the course studio and sees nothing else.
- operations-support@ sees the union of operations and support.
- The platform team has no learning pages: the team's accounts only run the platform.

## B. Refusals

**DENY-1 · Pages by address.** Agent. Signed in as each account, type the address of a page its menu doesn't show. Either the account is sent home (or to My learning), or the page opens empty and says it isn't theirs; it must never show the data. At least:

| Account | Addresses to try | Expected |
|---|---|---|
| student@ | /author, /classes, /admin/people, /admin/plan, /admin/compliance | back to Home |
| student@ | /people/skills | back to Home, or the page refuses, no data |
| trainer@ | /admin/people, /admin/plan, /admin/compliance, /admin/teams | back to Home |
| admin@ | /author | back to Home |
| admin@ | /admin/plan, /admin/sales, /admin/compliance | the page refuses, no data |
| accounting@ | /author | back to Home |
| accounting@ | /admin/people, /admin/integrations | the page refuses, no data |
| hr@ | /author | back to Home |
| hr@ | /admin/integrations, /admin/plan | the page refuses, no data |
| mentor@ | /author, /admin/people | back to Home |
| frei@ | /author, /admin/people, /classes | back to My learning |
| support@plattform | /operator/team, /operator/finance, /operator/ai | the page is missing from the menu and its data doesn't load |
| reviewer@plattform | /operator, /operator/support | back to the course studio |

**DENY-2 · Actions the role may read but not change.** Agent.
- auditor@plattform opens each platform page: everything is readable; saving, adding, deleting or sending is refused with a message, nothing changes.
- auditor-support@plattform may answer a ticket (support writes) but not change a platform setting (only reads operations).
- accounting@ (organisation) opens Organisation → Learners and Sales: can create a voucher; cannot change a person's roles.
- hr@ can change employment data and rules but not the organisation's sign-in or integrations.

**DENY-3 · Roles someone may hand out.** Agent.
- admin@ invites a person as trainer or student: works. admin@ tries to make someone accounting, HR or global administrator, or to change owner@'s roles: refused.
- owner@ makes someone accounting and HR and takes it back: works.
- Nobody can remove the last global administrator.

**DENY-4 · Data across the line.** Agent.
- trainer@ sees the progress of the class "Testklasse" but not the employment data of its members.
- manager@ sees student@ and mentee@ in My team, nobody else; lead@ sees the team "Vertrieb", nobody else.
- A learner never sees another learner's notes, documents, AI conversations or companion memory.

## C. Organisations by area

### Courses and learning

**COURSE-1 · Building a course.** Agent. trainer@ creates a course with a module, a reading, a quiz with two questions and an assignment, previews it as a learner and publishes it. Before publishing, no learner sees it. A new course is open to everyone in the organisation: once published, student@ finds it in My courses (not started) without being assigned. Then trainer@ sets its access to chosen people only (Author → course → Settings → Access): now student@ sees it only once it is assigned to them or their class.

**COURSE-2 · Versions.** Agent. Learners always see the current course; versions keep the evidence (ADR 0040). student@ starts "Rollen-Testkurs". trainer@ changes a reading: student@ sees the change at once, also before it is published again. trainer@ publishes again: a new version is recorded, student@'s progress stays, and records and certificates already issued still name the version they were earned on (a round that spans two versions is marked so). trainer@ then publishes a change with "Everyone with a valid required training for this course must train again" ticked: everyone in the team "Vertrieb" with a completed round gets a new open round with a due date, and their progress in the course starts over. Learners can't open the list of versions.

**COURSE-3 · Taking a course.** Agent. student@ opens "Rollen-Testkurs" from My courses, reads, answers the quiz (one wrong, one right), sees the explanation, finishes it and gets the certificate as PDF.

**COURSE-4 · Video.** Agent, needs ffmpeg. trainer@ uploads a short video with a WebVTT file to a course; it is processed, plays with captions, the transcript seeks on click. Without captions and without a speech service the video still plays.

**COURSE-5 · Exams and assessed work.** Agent. trainer@ sets a time and attempt limit on a quiz and adds an assignment with a rubric. student@ hits the attempt limit; submits the assignment; trainer@ grades it with the rubric; student@ sees the grade.

**COURSE-6 · Programmes, evaluations, badges.** Agent. trainer@ builds a programme of two courses in order; student@ can't open the second before finishing the first. trainer@ creates an evaluation questionnaire and opens a round for the course (ADR 0056); only those who finish the course after the round opened are invited (on Home and under Evaluations, no email). student@ finishes and fills it in. While the round is open, trainer@ sees no results; after closing it, results appear only with at least the minimum number of answers (5 by default, 5 to 100), otherwise the round shows too few answers. So the positive case needs five learners who finish after the round opened; with student@ alone, check that the results stay hidden. Star ratings of a finished course are a separate feature. The Open Badge can be verified on its public page.

**COURSE-7 · Learning standards.** Agent for SCORM, cmi5, xAPI and H5P with sample packages; Human for LTI with another LMS. trainer@ imports a SCORM 1.2 package; student@ completes it and the progress shows. See [learning standards](../learning-standards.md).

**COURSE-8 · Adaptivity and practice.** Agent. student@ takes a placement check, gets an adaptive path, practises a weak skill and sees mastery change under My skills.

**COURSE-9 · Offline.** Agent. student@ opens a course, the browser goes offline (developer tools), student@ answers a quiz and goes back online; the answers arrive.

### Classes and catalogue

**CLASS-1 · A class.** Agent. trainer@ assigns "Rollen-Testkurs" to "Testklasse" with a due date. student@ and mentee@ see it under My classes; trainer@ sees the progress matrix and opens a learner's page. student@ cannot see the other members' results.

**CLASS-2 · Access kinds.** Agent. trainer@ makes a class public, then private; frei@ joins the public one from the catalogue page `/o/rollen`; nobody joins the private one without being added or invited.

**CLASS-3 · Inviting.** Agent. admin@ invites three people from a spreadsheet with a preview; the invitations appear in the API log; one accepts through its link.

**CLASS-4 · Selling.** Agent, *Stripe*. admin@ lists a course publicly and sets its price (trainers and accounting can't); accounting@ creates a voucher; frei@ buys the course from `/o/rollen` with the voucher and the test card; accounting@ sees the sale and the learner under Learners; frei@ sees it under Purchases with the invoice.

**CLASS-5 · Bundles and subscriptions.** Agent, *Stripe*. accounting@ creates a bundle of two courses; frei@ buys it and gets both.

### Required trainings

**TRAIN-1 · Required training.** Agent. hr@ sees the team "Vertrieb" with its required course. student@ sees it as due on Home. After student@ finishes the course, the round is recorded with date and result; hr@ sees it under People → Compliance. accounting-hr@ and hr-trainer@ see it too; admin@ (no HR, no teaching) doesn't: the page refuses.

**TRAIN-2 · Recurring and reminders.** Agent. hr@ makes the requirement recurring every year and sets reminders; the reminders appear in the API log; overdue rounds escalate to lead@ and then manager@ after the configured days (shorten them for the test).

**TRAIN-3 · Rules.** Agent. hr@ creates a rule "new person in department Vertrieb → add to team Vertrieb, assign the course, notify the manager", previews it, saves it, then admin@ creates a person in Vertrieb: the rule acts once, and its run is listed.

**TRAIN-4 · Evidence.** Agent. student@ adds an external training with a certificate file; manager@ reviews it under Review evidence; hr@ imports historical records from a CSV with a preview.

**TRAIN-5 · Reports.** Agent. hr@ builds a saved report (overdue by department), exports it as CSV, subscribes to it weekly; manager@ sees the same report limited to their people; trainer@ only for their classes.

**TRAIN-6 · Policies and retention.** Agent. admin@ publishes a policy; student@ must acknowledge it; admin@ sees who did. admin@ sets a retention period and confirms the clean-up preview.

**TRAIN-7 · Employment data.** Agent. hr@ changes a person's department and manager; the field's source shows "manual". admin-hr@ sees employment data once, under Organisation → People.

### Live sessions

**LIVE-1 · Scheduling and registering.** Agent. trainer@ makes "Live-Test" public with a place limit; frei@ registers on `/o/rollen`; student@ registers internally; when full, the next goes on the waiting list and moves up when someone cancels.

**LIVE-2 · In the room.** Human, needs LiveKit, two browsers and cameras. trainer@ goes live; student@ joins from the lobby; screen sharing, a poll, a question, chat, breakout rooms with a whiteboard, recording into a course video, the summary afterwards. Attendees may send only their camera; presenters everything.

**LIVE-3 · Attendance.** Agent. After a session, trainer@ confirms attendance; the training record shows it.

**LIVE-4 · Calendars.** Agent for the invitation file and the feed; Human for Outlook through Microsoft Graph. A registered learner gets a calendar invitation; their calendar feed lists the session.

### Presentations

**PRES-1 · Slides.** Agent. trainer@ builds a deck with text appearing line by line, a table, a diagram, a whiteboard and a YouTube film; plays it; the design follows the organisation's default.

**PRES-2 · Slide assistant.** Agent, needs an AI key for useful results. trainer@ asks the assistant for three slides; the preview shows them; accepted slides keep the AI mark permanently.

**PRES-3 · Avatar.** Human, needs LiveAvatar, Synthesia or HeyGen accounts. trainer@ lets the live avatar present a deck, and makes a video of a deck.

### AI

**AI-1 · Whose AI.** Agent. admin@ connects an AI vendor under Organisation → Integrations → AI (a person enters the key), sets a model per role and tests the connection. accounting@ and trainer@ cannot open the page.

**AI-2 · AI mentor.** Agent, an AI key for useful answers. student@ asks the mentor about "Rollen-Testkurs"; the answer cites the reading; in a graded quiz the mentor asks back instead of giving the answer.

**AI-3 · Learning companion.** Agent. student@ opens the companion, plans what to learn, gets courses suggested and a path kept; the companion knows student@'s required training. Its memory is shown to student@, who deletes one entry. admin@ cannot read student@'s conversations or memory.

**AI-4 · AI for learners off.** Agent. admin@ switches AI for learners off for the organisation; student@'s companion and mentor say so; trainer@'s slide assistant still works (it uses the organisation's AI for staff).

### Course factory

**FACT-1 · A course on request.** Agent, an AI key. trainer@ orders a course in the course studio, sees the estimate, starts it. With a hard cap, passing the cost cap (the soft cap) only marks the run, and it goes on. It pauses at the hard cap (a little earlier while it still gathers knowledge, to keep a reserve for writing the course), or at the cost cap when there is no hard cap, and goes on after an administrator raises the cap or trainer@ resumes it with a higher one. Check the mark and the pause separately; trainer@ shares the finished course. student@ orders within the monthly limit admin@ set; beyond it, no further order goes through that month.

**FACT-2 · Reviewing.** Agent. trainer@ revises a lesson of a finished course and starts the acceptance review.

### Creative Space and community

**CREA-1 · Rooms and canvases.** Agent. trainer@ opens the Creative room of "Testklasse" (ways of working: open, closed, groups); student@ adds a picture, a note and a file to their canvas; trainer@ sets up a board and copies it to the class; student@ submits a part; trainer@ gives feedback on the canvas.

**CREA-2 · Canvas assistant.** Agent. trainer@ uses the assistant on a canvas (the organisation's AI); student@ uses it within the organisation's quota; frei@ (free plan) sees it greyed out; pro@ within Pro's quota. AI-made tiles keep their mark.

**CREA-3 · Community.** Agent. student@ posts to the organisation's board with a picture; frei@ cannot see that post; frei@ posts to the platform board; student@ reports a post; admin@ hides it after review.

**CREA-4 · Groups.** Agent, two browsers. student@ creates a group with a document and a whiteboard; mentee@ joins and both edit at the same time; changes arrive on both screens.

**CREA-5 · Material kits.** Agent. trainer@ attaches a material kit to a course; a learner with a kit enters a delivery address, which only those who need it can read.

### Code lab

**LAB-1 · Running code.** Agent, needs Linux (see Setting up). With the process sandbox: student@ runs Python and JavaScript; tests pass or fail visibly; a program that tries the network or runs forever is stopped. With the container sandbox (gVisor) or a lab node, also PHP with a folder, the built-in web server and SQLite. The process sandbox refuses PHP and web servers; that refusal is right, not a failure.

**LAB-2 · Lab tasks.** Agent. trainer@ gives "Testklasse" a coding task; student@ solves it; trainer@ comments on a line; student@ answers in the task's thread.

**LAB-3 · Pro.** Agent. Free learners need Pro for projects of their own: frei@ sees the lab with a Pro offer instead of the form to create one. pro@ creates a project and keeps versions. Signed in with the platform account alone, pro@ can neither share it nor run code or open the terminal (these need an organisation; the API refuses). Signed in at "rollen", whose course pro@ took, pro@ can share it with members of the organisation; running and the terminal stay closed to learners from outside unless the platform allows them (the console's lab policy). An organisation member such as student@ creates projects without Pro.

### Mentoring

**MENT-1 · Booking a mentor.** Agent. mentor@ sets a profile, availability and a package; accounting@ sets the package's price under Mentoring prices; mentee@ finds mentor@ under Mentors, books a slot; both see the booking; after the session mentor@ writes notes only mentor@ and mentee@ can read.

**MENT-2 · Both sides.** Agent. mentor-mentee@ mentors mentee@ and books another mentor at the same time; the two sides don't mix.

**MENT-3 · Mentoring call.** Human, two browsers with cameras. mentee@ calls mentor@ from the workspace; mentor@ accepts; the call opens a private room.

### Organisation knowledge

**KNOW-1 · Knowledge sources.** Agent with a CSV or file-share source on the machine; Human for SharePoint, Google Drive, Confluence and S3. admin@ switches knowledge sources on (once the platform allows them), connects a source, lets it run; documents appear, a confidential one waits for review; personal data is left out.

**KNOW-2 · Search and permissions.** Agent. student@ searches the organisation's knowledge and only finds documents the source lets them see.

**KNOW-3 · Knowledge bot.** Human, needs Teams or Slack. student@ asks the bot in a personal chat.

### HR systems and integrations

**HR-1 · People from a file.** Agent. admin@ connects a CSV source of people; the preview shows new, changed and leaving people without writing anything; after confirming, the people are there with their managers.

**HR-2 · HR systems.** Human, needs vendor accounts: Personio, Factorial, HiBob, Workday, SuccessFactors, the open-source systems, DATEV export, the connector behind the firewall. Each against a sandbox: preview, confirmed sync, field provenance, evidence written back.

**INT-1 · Webhooks.** Agent with a local receiver (for example `npx http-echo-server`). admin@ subscribes to course completions; student@ finishes a course; the receiver gets one signed event; a failing receiver gets retries.

**INT-2 · Integration and automation API.** Agent. admin@ creates a machine client; with its token, the agent lists people and assigns a course through `/v1/integration-api`; the same call with the same idempotency key does it once.

**INT-3 · MCP.** Agent. student@ creates an access token for AI assistants under My account → My AI agents; an MCP client with that token can do what student@ may, nothing more (no admin tools). auditor@plattform's token is always read-only; auditor-support@'s may write.

**INT-4 · Teams and Slack.** Human, needs a tenant and a workspace: channel messages, the Teams app and the Slack app.

### Messages and support

**MSG-1 · Messages.** Agent, two browsers. student@ writes to mentee@ (they share a class); student@ cannot write to someone they share nothing with; mentee@ blocks student@, who can no longer write; a reported message becomes a ticket.

**SUP-1 · Tickets in an organisation.** Agent. student@ opens a ticket under Help → Tickets with an attachment; admin@ answers it under Organisation → Tickets with an internal note student@ doesn't see; admin@ escalates it to the platform; support@plattform answers.

**SUP-2 · Tickets of free learners.** Agent. frei@ opens a ticket; it goes to the platform; support@plattform answers; the answer appears in the API log as an email.

### Organisation settings

**ORG-1 · Branding.** Agent. admin@ sets colours, a logo and a welcome text; every member sees them; the public page `/o/rollen` shows them.

**ORG-2 · Own domain.** Human, needs DNS. admin@ adds an own portal address and proves it.

**ORG-3 · Plan and quotas.** Agent. accounting@ sees the organisation's plan and usage; at 80 % and 100 % of a quota administrators are warned; over a published plan's limit, the action is refused. (The platform team publishes the plans, PLAT-4.)

**ORG-4 · Security log and keys.** Agent. admin@ reads the security log (sign-ins, role changes made in these tests) and rotates the organisation's key.

## D. Free learners

**FREE-1 · Signing up.** Agent. A new person registers for "Rollen-Testkurs" on `/o/rollen` with name, email and password, confirms the email from the API log, and lands in My learning with the course labelled "Rollen-Test GmbH".

**FREE-2 · Learning across organisations.** Agent. frei@ registers for a public course of "zweite" too (have owner@zweite.test publish one); My learning shows both with their organisations. Neither organisation sees frei@'s progress in the other.

**FREE-3 · The organisation's view.** Agent. admin@ and accounting@ of "rollen" see frei@ under Learners, read-only: bookings, payments, nothing to configure; frei@ is not under People.

**FREE-4 · Pro.** Agent. pro@ uses the planner, own documents, flashcards with Anki export and insights; frei@ sees these pages offer Pro. *Stripe:* frei@ starts Pro with the test card, cancels it with the cancellation button, and uses the withdrawal function.

**FREE-5 · AI for free learners.** Agent. frei@ uses the companion and the mentor on the platform's AI (once the platform team has set it, PLAT-3) without paying.

**FREE-6 · Deleting one's account.** Agent. A free learner deletes their own account after confirming; the account is deactivated at once (no sign-in, `account_deletion_pending`), the email's link takes the deletion back within 48 hours, and after them the account is deleted for good and the organisation keeps no personal data of theirs.

## E. The platform team

These run in the admin console, with its own team accounts (one per role); the portal has none (ADR 0450).

**PLAT-1 · Platform team.** Agent. plattform-admin@ adds a member with roles, changes them and removes them; auditor@ can see the team but change nothing.

**PLAT-2 · Start password.** Agent. a new console member signs in with the start password, is sent to choose an own one, then signs in with it.

**PLAT-3 · AI of the platform.** Agent. operations@ sets the platform's AI for free learners and the companion (a person enters the key); content@ can't.

**PLAT-4 · Plans and prices.** Agent. accounting@plattform edits a plan's prices and quotas and publishes it; the public prices page shows it; admin@ of "rollen" sees the new limits.

**PLAT-5 · Support.** Agent. support@ finds a person, helps with access (a sign-in link), answers tickets and messages anyone; support@ cannot see finances.

**PLAT-6 · Operations.** Agent. operations@ reads the server status, the attention list and the log; changes the platform's mail settings; switches knowledge sources on for "rollen".

**PLAT-7 · Course factory.** Agent. content@ starts a course for the platform catalogue; reviewer@ checks claims in the course studio and does nothing else; content-reviewer@ does both.

**PLAT-8 · Finances.** Agent, *Stripe*. accounting@plattform sees the payments ledger from the Stripe webhook; test payments are marked as not live.

**PLAT-9 · Legal texts.** Agent. operations@ links Termly policies; the footer and the Pro terms show them.

**PLAT-10 · Platform learners.** Agent. plattform-admin@ gives frei@ Pro until a date and takes it back.

## F. Accounts, sign-in and separation

**ACC-1 · Two accounts, one email.** Agent. trainer@rollen.test signs in to "rollen" and to "zweite": two accounts, each with its own courses and roles. A course of "rollen" is not visible in "zweite".

**ACC-2 · Switching accounts.** Agent. In one browser, sign in as trainer@ (rollen) and add frei@ with the account switcher; switching changes the menu completely; signing out of one keeps the other.

**ACC-3 · Password rules and sign-in links.** Agent. A platform account changes its password (the rules are listed as a checklist), requests a sign-in link (from the API log) and resets its password.

**ACC-4 · Two-step sign-in.** Human, needs an authenticator app (or Agent, if the agent can compute one-time codes from the secret shown at setup). owner@ sets up two-step sign-in and recovery codes; signs in with a code; with a recovery code.

**ACC-5 · Required two-step for duties.** Human (as ACC-4). The platform requires two-step sign-in for administrators; admin@ sees the banner with the deadline; after the deadline (shorten it), admin@'s administrative pages pause while learning and teaching keep working.

**ACC-6 · Passkeys.** Human, needs a device with a passkey. student@ adds a passkey and signs in with it.

**ACC-7 · Company sign-in.** Human, needs Entra, Google Workspace, an OIDC provider or a SAML IdP. admin@ sets up company sign-in for a proven domain and "company sign-in only"; a person of that domain can no longer use a password. See [company sign-in](../org-sign-in.md).

**ACC-8 · Directories.** Human, needs Entra or Google groups, or a SCIM client. People and groups arrive; teams follow the groups.

**ACC-9 · Export and erasure.** Agent. student@ exports their data; admin@ erases a person; the person's data is gone from reports, and the audit trail keeps that it happened.

**ACC-10 · Languages.** Agent. Switch each account's language to German, French, Spanish and Italian once: the menu, one page per area and one email (in the API log) are in that language, with no English left over.

## G. Only by a person

These need people, devices or outside accounts; the agent prepares them where it can and leaves the rest:

| Scenario | Needs |
|---|---|
| LIVE-2 in the room, MENT-3 mentoring call | LiveKit, two people with cameras |
| LIVE-4 Outlook calendars | a Microsoft 365 tenant |
| PRES-3 avatars | LiveAvatar, Synthesia or HeyGen accounts |
| COURSE-7 LTI | another LMS |
| KNOW-1 remote sources, KNOW-3 knowledge bot | SharePoint, Google Drive, Confluence, S3; Teams or Slack |
| HR-2 HR systems | vendor sandboxes |
| INT-4 Teams and Slack | a tenant and a workspace |
| ORG-2 own domain | DNS |
| ACC-4, ACC-5 two-step, ACC-6 passkeys | an authenticator app, a passkey device |
| ACC-7 company sign-in, ACC-8 directories | an identity provider |
| AI quality (AI-2, PRES-2, FACT-1 with real answers) | an AI key and a person to judge the answers |

## Reporting results

One line per scenario and account it was run with:

| Scenario | Account | Result | Notes |
|---|---|---|---|
| MENU-1 | hr-trainer@rollen.test | fail | Teaching shows Reports; expected under People only |

- **Result:** pass, fail, blocked (something outside the scenario stopped it), or skipped (needs a person or a system the run doesn't have).
- **Notes:** for a failure, what was expected, what happened, and the address of the page. A screenshot for anything visual.
- Each failure becomes an issue in the project's issue tracker with the scenario's ID in its title.
