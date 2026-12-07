# What Academy does

The state of the beta, by area. Every area links the decisions behind it; the ADR index lists them all, and [future features](future-features.md) what is not built yet. Guides for setting things up are linked where they exist.

The interface and all emails are in English, German, French, Spanish and Italian; the language follows the person's account. ADR 0008 Six languages are in use and complete for the portal, the website and the server's messages: English, German, French, Spanish, Italian and Estonian; 22 EU languages are prepared, all but Irish and Maltese, and each can be switched on after its translation run. The platform area stays English. ADR 0236

## Organisations, accounts and roles

- **Two kinds of people:** an organisation's staff have an account in that organisation; free learners sign up on the platform and learn across organisations from the public catalogue. Someone in two organisations has two accounts. ADR 0023
- **Roles apart:** administrators manage, trainers teach, mentors and mentees take part in mentoring; roles combine. Separated duties: global administrator (with two-step sign-in), accounting and HR. ADR 0028, ADR 0135
- **Sign-in:** email and password with password rules, sign-in links by email, Google, Microsoft or GitHub, two-step sign-in with an authenticator app, passkeys. ADR 0012
- **Company sign-in** per organisation with Microsoft Entra, Google Workspace, any OpenID Connect provider or SAML 2.0, for proven email domains; "company sign-in only" if wanted. [Guide](org-sign-in.md), ADR 0014, ADR 0058
- **Directories:** people and groups over SCIM 2.0; teams from Entra or Google Workspace groups; administrators must set up two-step sign-in within 14 days once the platform requires it; people delete their own accounts (company accounts excepted). ADR 0021
- **Own look and domain:** an organisation's colours, logo and its own portal address. [Guide](portal-branding.md), ADR 0066
- **Menu:** eight areas, sorted, showing only what a person's roles allow.

## Courses and learning

- **Courses** of modules and learning objects (readings, videos, quizzes, assignments), with drafts, publishing and **versions**: learners finish the version they started. ADR 0001, ADR 0040
- **Video:** upload with adaptive streaming, transcripts (captions or speech recognition), chapters, a click-to-seek transcript, in-video questions and transcript search. ADR 0002, ADR 0114
- **Exams:** question kinds, question banks, time and attempt limits; **assessed submissions** graded with rubrics. ADR 0050, ADR 0051
- **Adaptivity:** a skill graph, mastery per skill (knowledge tracing, spaced review), an adaptive path, placement checks and practice for weak skills; offline study that syncs later. ADR 0005, ADR 0007
- **Programmes** of several courses in order, **certificates** from templates as PDF, verifiable **Open Badges 3.0**, **course and session evaluations**. ADR 0042, ADR 0055, ADR 0056, ADR 0007
- **Learning standards:** SCORM 1.2 on a content host of its own, cmi5, xAPI and H5P packages, LTI 1.3 both ways (Academy as a tool in another LMS, and other tools inside Academy). [Learning standards](learning-standards.md), ADR 0041, ADR 0071, ADR 0007
- **Practice:** exercises and code tasks per lesson. ADR 0165

## Classes, catalogue and selling

- **Classes** with learners and trainers, assigned courses with due dates, a progress matrix and a page per learner; classes are internal, public or private. ADR 0009, ADR 0085
- **Public catalogue** on the main page and per organisation (`/o/<slug>`): free courses to register for, paid ones through Stripe Checkout; **course bundles and subscriptions** with fixed contents. ADR 0009, ADR 0065
- Invitations by email or from a spreadsheet, with a preview. ADR 0009

## Required trainings and training records

- **Teams** (by hand, from directory groups or HR data) get **required trainings**, mandatory or recommended, once or recurring; every round is recorded with date and result, with reminders and escalations to managers. ADR 0015, ADR 0053
- **Employment data and managers** (manual, CSV, SCIM, Entra or an HR system); managers see their people. ADR 0029, ADR 0046
- **Evidence:** external trainings and historical imports, attendance confirmed by the trainer, waiting lists and resources for live trainings, job profiles with target skills. ADR 0031, ADR 0032, ADR 0069, ADR 0070
- **Reports:** fixed reports by email, saved reports, rules that act on events; **policies** people acknowledge; confirmed **retention** with bounded clean-up. ADR 0030, ADR 0052, ADR 0053, ADR 0054, ADR 0057

## Live sessions

- **Live video** through a self-hosted LiveKit media server: hosts, presenters and attendees, a lobby, screen sharing, moderation, breakout rooms with whiteboards, polls, questions, chat, private notes, recording into a course video and a summary afterwards. ADR 0003, ADR 0011
- **Sessions as events:** internal, public or invite-only, places, registration and paid booking; calendar invitations and entries in Outlook calendars. ADR 0003, ADR 0091
- **Live captions** from speech recognition. ADR 0114
- **A live AI avatar** can present a canvas presentation. ADR 0170
- **AI-made media say so themselves:** pictures, speech and videos the AI functions make carry Content Credentials (C2PA): a provider's own are passed on unchanged, else the portal signs. Whoever uploads a file says whether a model made it; uploads are read for credentials, signed where the format allows, and shown as AI-generated wherever they appear. What the portal makes from such a file (a cut, a frame) is signed again. ADR 0290, ADR 0295, ADR 0317

## Presentations

- **Slides** own their content: clicks, sounds, films (also YouTube and Vimeo), whiteboards, diagrams and tables; texts appear line by line; slide designs per person and organisation. ADR 0108, ADR 0113, ADR 0116, ADR 0121, ADR 0136
- **The slide assistant** works on the deck in a conversation with the organisation's AI; AI-made slides keep a permanent mark. ADR 0119, ADR 0136
- **A presentation as an avatar video** through Synthesia or HeyGen. ADR 0171

## AI

- **Whose AI:** every organisation connects its own AI vendors and models (Anthropic, OpenAI, Google Gemini, Mistral or any OpenAI-compatible server), with a model per role and fallbacks; organisations pay their vendor directly. The platform's own AI serves free learners. ADR 0109, ADR 0110, ADR 0156
- **AI is free for every learner;** Pro sells functions, not AI. ADR 0095
- **AI mentor** grounded in the learner's courses, with citations to the exact reading, video moment or session answer; Socratic mode on graded quizzes. ADR 0004
- **AI learning companion** (an overlay on every page): plans what to learn in a short workshop, finds courses, keeps a path, speaks up when something fits (course radar), remembers the person under the person's own control, and inside an organisation knows the role, target role and required trainings. What a person writes with it belongs to that person alone. ADR 0138, ADR 0139, ADR 0142, ADR 0144, ADR 0145, ADR 0146
- **Speech:** recognition and output as roles of AI vendors; a voice is speaker, language and mood. ADR 0114, ADR 0118

## Course factory

One course factory for the platform's catalogue, for a person (Pro) and for an organisation's staff, with a work path per case. ADR 0242, ADR 0253

- **Topic kits:** a topic's competencies, modules and checked building blocks, made by a design agent step by step and checked stage by stage, composed into courses. ADR 0179, ADR 0185, ADR 0221, ADR 0224, ADR 0246
- **Sources without copying:** a register of sources with their address, an own-words summary and their licence, vetted by a source agent; on the public path nothing is copied, not even a structure. ADR 0228, ADR 0231, ADR 0233, ADR 0244
- **Work paths:** an organisation's internal courses may quote its own knowledge with citations; its public courses follow the platform's rules. ADR 0245
- **Module profiles** in the catalogue for reuse: minutes, competencies, prerequisites, practice. ADR 0247
- **Cost control:** an estimate first, soft and hard caps where a job pauses for approval. ADR 0141
- **Languages:** a glossary per field and language, official versions where they exist. ADR 0163
- **Media:** narration, free pictures (with credits) and avatar videos for the lessons; a slide with the sources at the end of each deck. ADR 0164, ADR 0167
- **Courses on request:** a person orders a course for themselves (course points or a single purchase), staff at their organisation within a monthly limit, trainers for their teams; the factory reuses a fitting kit and makes the course. ADR 0159, ADR 0251, ADR 0252

## Pro for learners and plans for organisations

- **Pro** (a subscription for free learners): planner, own documents, flashcards with Anki export, insights, the code lab; under Estonian and EU consumer law, with a cancellation button and a withdrawal function; legal texts from Termly. ADR 0089, ADR 0092, ADR 0094, ADR 0100, ADR 0107
- **Plans for organisations:** prices and quotas in the database, managed by the platform team; usage is metered, administrators are warned at 80 % and 100 %, published plans are enforced; subscriptions through Stripe. ADR 0096, ADR 0098

## Creative Space and community

- **Rooms per class** with ways of working per project (open, closed, groups); a member's identity is explicit. ADR 0035, ADR 0084
- **An endless canvas** per person, group and class: pictures, notes, files, diagrams and code as tiles, templates, kept states, boards a trainer sets up, copying between canvases; submissions and feedback straight from the canvas. ADR 0093, ADR 0097, ADR 0099, ADR 0101, ADR 0103, ADR 0106, ADR 0111, ADR 0112, ADR 0115, ADR 0117
- **The canvas assistant** with a preview, rules for who may use it, and lasting AI marks. ADR 0120, ADR 0122
- **Material kits** as a bill of materials, a work log, and an encrypted address in the profile. ADR 0086
- **The community board** of the portal with rich posts, pictures and attachments, in three closed audiences: the platform's members, an organisation, a class. ADR 0082, ADR 0083, ADR 0105
- **Collaboration hubs:** documents, whiteboards and shared code edited together in real time. ADR 0006

## Code lab

- **Code runs in containers under gVisor:** Python, JavaScript, Go, Java, PowerShell, PHP (with folders, a web server and SQLite) and COBOL (GnuCOBOL 3.2), with input/output tests. ADR 0102, ADR 0177, ADR 0521
- **Lab projects** with versions, a web lab, coding tasks for classes, a runnable code tile on the canvas; editing together, line comments, task threads and a terminal. ADR 0104, ADR 0107

## Mentoring

- **Human mentoring:** mentor profiles and availability, mentors ranked by how well they cover the learner's weak skills, booking into a private live room, session notes. ADR 0006

## Organisation knowledge

- **Knowledge sources** through connectors (file servers, SharePoint and OneDrive, S3, Google Drive, Confluence), run at the organisation or by the portal; documents are read, analysed and catalogued, documents about people are left out and the people the rest names are removed from it (found by a name finder on the platform's own server, ADR 0470), confidential ones wait for review; the portal keeps what it derives, not the originals. [Connecting sources](connectors.md), ADR 0016, ADR 0019, ADR 0466
- **Files of any size:** read as durable jobs in blocks with a checkpoint and the progress shown; tables by an own reader row by row with a profile per sheet (full text only above 20,000 rows); PDFs 50 pages at a time; uploads and connectors send large files in parts; nothing past a limit is cut silently. ADR 0472, ADR 0473, ADR 0474, ADR 0475
- **Search and courses from it:** the organisation's knowledge is searched by meaning, drafts courses and keeps them current; permissions come from the sources. ADR 0017, ADR 0019, ADR 0020
- **Limits** set by the platform and switched on by the organisation. ADR 0022
- **A knowledge bot** answers from the organisation's sources in a personal chat in Teams and Slack. ADR 0090

## HR systems and integrations

- **HR systems as the source of people:** Personio, Factorial, HiBob, Workday, SAP SuccessFactors, DATEV (export), OrangeHRM, Odoo, Horilla, Frappe HRMS, CSV files over HTTPS or SFTP, a configurable REST source, and a connector behind the firewall; confirmed synchronisation, field provenance, HR-owned identity fields; evidence written back. ADR 0039, ADR 0044, ADR 0045, ADR 0046, ADR 0047, ADR 0048, ADR 0049, ADR 0060, ADR 0061, ADR 0062, ADR 0063, ADR 0064, ADR 0068, ADR 0070, ADR 0074
- **Outgoing webhooks**, messages to Teams and Slack channels, the **Teams app** and the **Slack app**. [Webhooks](webhooks.md), ADR 0033, ADR 0034, ADR 0038, ADR 0065, ADR 0072
- **Integration API** with OpenAPI (`/v1/openapi.json`) and machine identities; an **automation API** for tools such as n8n, Zapier and Make (onboarding, offboarding, course runs, idempotency keys, REST hooks); the **n8n node**. [API](integrations/api-v1.md), [Automation](integrations/automation.md), ADR 0036, ADR 0067
- **MCP server:** assistants such as Claude do what the person may do, with a personal token, by role; read-only tokens, mandatory for auditors. [MCP](mcp.md), ADR 0010, ADR 0175

## Messages and support

- **Messages** between people who share a course, from the platform team to anyone, with blocking and reports; "is typing" and "Read" in every conversation, for its members only. ADR 0027, ADR 0424
- **Support tickets:** members ask their organisation's administrators, administrators and free learners ask the platform; escalation, attachments, notes, answers by email through the platform's own mail server. ADR 0026, ADR 0028, ADR 0030

## Running the platform

- **The operator's side is the admin console's:** its tables in the schema `platform`, its settings in the database instead of the environment, its runbooks in the console's handbook; the portal consumes what it configures. ADR 0449, ADR 0478
- **The platform area by job** (in the admin console since ADR 0264): seven areas and combinable roles (administrators, support, auditors, operations, content, accounting); server status with history and alerts; the platform's finances from its Stripe webhook. ADR 0024, ADR 0028, ADR 0151, ADR 0152
- **Scale and data:** regional cells with their own databases, per-organisation encryption with key rotation and bring-your-own-key, a hash-chained audit trail, GDPR export and erasure. ADR 0007, ADR 0048
- **Licence:** AGPLv3; the website's footer links the source of the running version; the portal's footer shows only imprint, privacy, cookies and terms of use (ADR 0255).
- **Setting up a server:** [deploy](deploy.md), [configuration](configuration.md).
