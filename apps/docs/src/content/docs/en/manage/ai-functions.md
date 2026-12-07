---
title: "AI functions and system cards"
sidebar:
  order: 8
---

**Where:** Menu → Manage → Integrations → AI → AI functions

This page lists every AI function of the academy, one system card each: what it is for, who uses it, whose AI answers, what goes in and what comes out, who keeps control, its known limits, and how you switch it off. It ends with how each function is classified under the EU AI Act.

:::caution
This page is a description to help you as an organisation that uses these functions (a "deployer" under the EU AI Act). It is not legal advice. Where the law leaves a question open, the page says so; it doesn't decide it for you.
:::

## Whose AI answers

- **Your organisation's people** (staff, students and mentees with an account of your organisation) use **your organisation's AI providers**: the accounts you add on the sub-tab **Providers & tasks**. Texts go only to the providers you choose for each task, and they bill your organisation.
- **Free learners of the platform** who take your courses use **the platform's AI providers**. Your switches on this page don't apply to them; the platform decides for them.
- Each task asks for a kind of model: a **reasoning model** (planning and checks), a **standard model** (answers and most texts), a **fast model** (short and bulk work), an **embeddings model** (knowledge search), **speech recognition**, **speech output**, **pronunciation assessment** and **speech-to-speech**. Which model of which provider that is, you choose under **Providers & tasks**.

## Switches

Under **AI functions that assess people** you switch three functions on or off for your whole organisation.

- **Placement**: the language trainer's placement conversation, and the placement quiz for a learning wish. On until you switch it off.
- **Learning evidence**: what the language trainer notes a person managed in a practice session. **Off until you switch it on** (see below).
- **Language feedback**: feedback on speaking tasks, on pronunciation and after a language conversation. On until you switch it off.

While a function is off, nobody in your organisation can use it: the portal hides it, and the server refuses it ("Your organisation has switched this AI function off"). With learning evidence off, a practice session still ends with its summary and new words, without evidence. Every change is in the activity log (Security & log), with who made it.

### Switching learning evidence on

Learning evidence evaluates people automatically and over time: that is profiling under the GDPR (Art. 4(4)), even though only the person sees the result. So it is off for every organisation until you switch it on. Ticking it opens the window “Switch learning evidence on”, which asks you to:

1. confirm that your organisation has documented **why** it uses learning evidence (its purpose), on **which legal basis**, and **how it classifies the risk**: whether the EU AI Act counts it as high-risk where you use it (see "Use decides the classification" below), and whether a **data protection impact assessment** (GDPR Art. 35) is needed (the page **Your own data protection impact assessment** helps with it);
2. say in a short note **where** that is documented, for example "Record of processing activities, entry 12; risk assessment of 3 November 2026";
3. click **Switch on** in the window. **Cancel** closes the window and leaves it off.

The confirmation, the note, who gave it and when are kept with the switch, shown next to it, and written to the activity log. Switching it off needs nothing; switching it on again asks for a fresh confirmation.

Even when it is on, evidence is recorded only for people who switch **Record learning evidence** on for themselves in the language trainer, and never for someone who objected to profiling or restricted the evaluation of their learning. Your switch replaces neither the person's choice nor your legal basis.

Only administrators and global administrators can switch, and only when signed in themselves: an access token or an AI assistant connected through MCP can read the switches but not change them.

### Learning estimates in the skill matrix

The adaptive learning path estimates how well each person masters a skill. Others see only the part of that estimate that no AI wrote or judged (ADR 0272): administrators and HR in the **skill matrix** of job profiles, managers for their own people in **skill development**, trainers as an average in a course's **analytics** ("How well learners know each topic"), and your organisation in its **exports**. Under **Learning estimates in the skill matrix** (here, and in the skill matrix itself) you decide whether they see it (ADR 0328):

- It is **on until you switch it off**, but nobody else sees it until an administrator or HR **confirms** that your organisation doesn't use it to evaluate its people's performance or behaviour, or for decisions about their employment. Using it that way would make it a high-risk use under the EU AI Act (Annex III No. 4(b)). The skill matrix asks for this confirmation the first time an administrator or HR opens it; until then it says that estimates aren't shown yet.
- The confirmation, who gave it and when are kept with the switch and written to the activity log.
- **Switched off**, nobody but the person sees it: skill development and the skill matrix show "Not shown", the course analytics show no skills, and both exports (the organisation's and an administrator's export of a person) mark the estimate "not available". The values aren't deleted, and each person's own learning path keeps using them. Switching it on again asks for a fresh confirmation.
- The person always sees their own estimate, in skill development and in their own export.

Administrators, global administrators and HR can decide this, only when signed in themselves: an access token or an AI assistant connected through MCP can read it but not change it.

Other AI functions have switches of their own: **AI for learners** (the AI learning companion, practice questions and the language partner for students and mentees) and **knowledge for learners**, both on the sub-tab **AI for learners**; the **live tutor** per course, the **Teams and Slack** apps, and, for everything else, which tasks your AI providers serve. A task without a provider is off.

## Inform your employees

On the same sub-tab, open the folded section **Inform your employees**: the academy writes a text for your people, in the language of your portal: which AI functions your organisation uses, what each does, whose AI answers, and whom to ask or tell that they object. Under **Functions in the text**, tick the functions you use (switched-off ones are left out), enter the contact under **Whom people can ask, or tell that they object**, click **Copy text** and adapt it. Nothing is stored. Where Art. 26(7) of the EU AI Act applies, it asks you to inform employees and their representatives before a high-risk AI system is used at work; many organisations inform them about every AI function anyway. Your works council or staff representatives may have rights of their own under national law.

For each function the text also lists **what it processes** and **who receives it**, the recipients your people are to be told about (GDPR Art. 13(1)(e)):

- **Data:** for example what the person types or says, the conversation, passages of the course material, the person's voice, quiz answers.
- **Recipients:** the providers you connected for the function's tasks under **Providers & tasks**, by name (for example Anthropic, Mistral AI, or "our own AI server"), and the services you connected that receive its data: DeepL, HeyGen, Synthesia, Black Forest Labs and OpenAI GPT Image on the sub-tab **Other services**; OpenAI Realtime plus HeyGen LiveAvatar for the live tutor/presenter, and the separately configured text provider for moderator-approved live answers; Microsoft Teams or Slack for the knowledge bot. A function with nothing connected says so; the adaptive learning path runs on the academy's server alone.
- **Processor:** a closing line names the company that runs the platform for you as your processor, as the operator entered it in the admin console.

The list follows your connections when you open the page: connect or remove a provider, and the text changes with it. Copy it again after such a change. It describes the academy's functions, not other processing of your organisation; add those yourself.

## System cards

### AI learning companion

- **Purpose:** answers questions about courses and lessons from their material, helps plan what to learn, suggests courses, and keeps a memory the person can see, pause and delete.
- **For:** staff always; students and mentees when **AI for learners** is on.
- **Whose AI:** your organisation's providers (standard model; fast model for the memory); free learners: the platform's.
- **In:** the person's question, the conversation, matching passages of the course material, and the memory the person keeps. Email addresses and phone numbers are masked before the text leaves the academy.
- **Out:** an answer with citations where the material covers the question.
- **Oversight:** the person reads the answer and decides what to do with it. The conversations are the person's alone.
- **Known limits:** it can be wrong or incomplete, also with citations. For people under 18, each sentence is checked before it is shown.
- **Switch:** **AI for learners**; for staff, the provider tasks.

### Practice questions

- **Purpose:** writes practice questions on a person's weak spots from the course material.
- **For:** like the companion.
- **Whose AI:** your organisation's providers (standard model); free learners: the platform's.
- **In:** the person's weak topics and passages of the course material.
- **Out:** questions with answer options and explanations. The answers are checked against the stored solution, not by the AI. The first answers count towards the person's own learning progress.
- **Oversight:** questions are for practice; they don't count for a course's score.
- **Known limits:** a question or its stored solution can be wrong.
- **Switch:** **AI for learners**.

### Language partner

- **Purpose:** practises conversations in a language, in writing or by voice (also speech-to-speech), sets the difficulty from the person's level, and sums up each session with its new words.
- **For:** people who use the language trainer or a language course.
- **Whose AI:** your organisation's providers (standard model, speech recognition, speech output, speech-to-speech); free learners: the platform's.
- **In:** what the person types or says, the session's goal and level.
- **Out:** the partner's answers, spoken or written, and a summary.
- **Oversight:** the person leads the conversation and can stop it at any time.
- **Known limits:** speech recognition mishears; the partner can make mistakes in the language. It is told to judge only the language, never the person's voice, mood or confidence; no function is built to recognise emotions.
- **Switch:** **AI for learners**; speech-to-speech is never open to people under 18.

### Placement

- **Purpose:** estimates a person's language level per skill (CEFR) from a short placement conversation, and their level for a learning wish from a short quiz on sources of the source register.
- **For:** the person themselves, to start practice at a fitting level.
- **Whose AI:** your organisation's providers (standard model); free learners: the platform's.
- **In:** the placement conversation, or the quiz answers (the quiz is graded against its stored answers).
- **Out:** an estimate per skill, or a level for the wish. It is stored with the person's own language profile or wish, sealed with their key; your organisation doesn't see it.
- **Oversight:** a placement runs only when the person starts it themselves with a button in the portal; its start screen says what the result is for. An access token or an AI assistant connected through MCP can't start or answer one. The person sees the estimate and can set their level themselves. It decides no access to a course, no certificate and no grade.
- **Intended purpose:** the starting level of the person's own practice, nothing else. Using it to assign people to courses, levels or programmes is a different use (see "Use decides the classification").
- **Known limits:** a short conversation shows only part of a person's skills; speech recognition slips can lower the estimate.
- **Switch:** **Placement**. For people under 18 it is off unless you switched placement and evidence on for minors.

### Learning evidence

- **Purpose:** notes per skill what a person managed in a language practice session: met, with help, alone, alone again later. After several reliable pieces managed alone, one of them later again, the level in their language profile rises.
- **For:** the person themselves, and only when they switch **Record learning evidence** on in the language trainer (off by default, also for free learners).
- **Whose AI:** your organisation's providers (standard model); free learners: the platform's.
- **In:** the session's conversation.
- **Out:** evidence entries and a possibly higher level, both in the person's own profile, sealed with their key.
- **Oversight:** the person sees the evidence and their level, and can set the level themselves. Nothing is shown to trainers or managers. An objection to profiling or a restriction of evaluation stops it at once.
- **Known limits:** the AI can misjudge what a person managed; entries with unclear speech recognition count as unreliable and don't raise a level.
- **Switch:** **Learning evidence**, off until you confirm its documentation; then each person's own **Record learning evidence**. For people under 18 as placement.

### Language feedback

- **Purpose:** feedback on a spoken answer to a speaking task (whether it does what was asked, what to improve, the answer said better), on the pronunciation of a sentence (per word and sound), and after a language conversation (what went well, what to practise, new words).
- **For:** people in language courses and the language trainer.
- **Whose AI:** your organisation's providers (standard model; pronunciation assessment, else speech recognition); free learners: the platform's.
- **In:** what speech recognition heard, the recording of the sentence, the task.
- **Out:** feedback for practice, never a grade. Recordings and their scores are kept only when the person chose to keep them, for them alone, for 30 days.
- **Oversight:** the person decides whether to try again; nothing reaches a score or a trainer.
- **Known limits:** accents and recording quality affect recognition and pronunciation scores.
- **Switch:** **Language feedback**.

### Speech input and output

- **Purpose:** turns speech into text (dictation, conversations, transcripts of media) and reads texts aloud.
- **For:** everyone who uses the microphone or read-aloud.
- **Whose AI:** your organisation's providers (speech recognition, speech output); free learners: the platform's.
- **In:** audio, or the text to read.
- **Out:** text, or audio.
- **Oversight:** the person sees the text before sending it, unless they chose to send at once.
- **Known limits:** recognition mishears, especially names and mixed languages.
- **Switch:** the speech tasks under **Providers & tasks**; minutes per person under **AI for learners**.

### Knowledge sources

- **Purpose:** reads and sorts your organisation's documents into topics, points out contradictions between them, and lets the companion answer from the documents a person may read.
- **For:** administrators and trainers manage it; learners ask when **knowledge for learners** is on.
- **Whose AI:** your organisation's providers (standard model, embeddings model).
- **In:** your documents and the person's question.
- **Out:** topics, notes on contradictions, answers with links to the passages.
- **Oversight:** people decide which sources are connected and which are approved.
- **Known limits:** an answer is as good as the documents; outdated documents give outdated answers.
- **Switch:** knowledge sources (switched on by the platform for your organisation) and **knowledge for learners**.

### Knowledge bot in Teams and Slack

- **Purpose:** answers questions in a personal chat in Microsoft Teams or Slack from your knowledge sources.
- **For:** your people who use the app.
- **Whose AI:** your organisation's providers.
- **In:** the question, and passages the person may read.
- **Out:** an answer with links.
- **Oversight:** as the companion.
- **Known limits:** as the companion.
- **Switch:** the bot in the Teams or Slack app (Integrations → Teams, Slack & calendar).

### Course factory

- **Purpose:** drafts topic kits, course outlines, lessons, exercises and exams for authors, and checks them: running the examples, a review by a second AI provider, claims checked against sources, security and copy checks.
- **For:** trainers and administrators.
- **Whose AI:** your organisation's providers (reasoning model for planning and checks, standard model for writing); the checks ask for a different provider than the author's.
- **In:** the brief, your knowledge sources and sources of the source register.
- **Out:** drafts with their check results.
- **Oversight:** a person approves each block version; drafts become courses only when people publish them.
- **Known limits:** the checks reduce errors, they don't rule them out: a claim marked as backed by a source can still be misread, and an AI review can miss problems.
- **Switch:** the course tasks under **Providers & tasks**.

### Canvas and slide assistants

- **Purpose:** suggest content for Creative Space canvases and slides, and scripts for presentation videos.
- **For:** people who make canvases and presentations.
- **Whose AI:** your organisation's providers (standard model).
- **In:** the request and the board or slides it is about.
- **Out:** a preview of changes, marked as made with AI.
- **Oversight:** the person uses, changes or discards what is suggested.
- **Known limits:** facts come from the model's knowledge and can be wrong.
- **Switch:** the canvas and assistant tasks under **Providers & tasks**; the trainer's switch per room.

### Live tutor

- **Purpose:** an AI avatar (LiveAvatar) that talks with a learner by voice about a course's material. In live sessions, the AI also drafts answers to questions left open.
- **For:** learners of the courses where it is switched on; the session's host for the drafts.
- **Whose AI and recipients:** The live tutor and presenter send microphone audio and authorised course or slide context through the Academy's relay to OpenAI Realtime. LiveAvatar receives the generated speech to render the avatar, not the microphone stream or course/slide context; an answer can still contain personal information. The voice uses the organisation's AI for its members and the platform's AI for free learners. Separately, the organisation's text model drafts answers to open live questions for moderator approval.
- **In:** the course's summary and indexed material (never quiz answers); the session's open questions.
- **Out:** spoken answers; drafts held for the host.
- **Oversight:** nothing a draft says reaches learners until a moderator approves it.
- **Known limits:** as the companion; the avatar is an AI, not a person.
- **Switch:** per course.

### Media generation

- **Purpose:** pictures, avatar videos, narration, and translations of texts and videos.
- **For:** trainers and administrators.
- **Whose AI:** your organisation's accounts (for example HeyGen, Synthesia, FLUX, OpenAI GPT Image, DeepL).
- **In:** the prompt, the script or the text.
- **Out:** media in your library. AI-made videos are marked as such for learners.
- **Oversight:** people decide what is used in a course.
- **Known limits:** pictures and voices can look or sound real; don't use them to show real people.
- **Switch:** disconnect the account on the sub-tab **Other services**.

### Workplace lab agent

- **Purpose:** an AI agent in workplace lab sessions that reads and writes the lab's mail, calendar, contacts and files with tools, as the learner asks it to, so learners see how an AI agent works with office tools (ADR 0550).
- **For:** learners of your classes whose lab tasks use a workplace environment, and their trainers.
- **Whose AI and recipients:** your organisation's providers for the task **Workplace lab agent** (without its own: Standard's). What the learner writes to the agent, and what the agent reads in the lab, goes to that provider. Nothing leaves the lab otherwise: the session has no network, and mail to outside addresses lands in a quarantine.
- **In:** the learner's requests and the scenario's made-up mails, appointments, contacts and files. Learners are told to use only the scenario's data, never real personal or company data.
- **Out:** the agent's answers and tool calls inside the lab.
- **Logging:** each call (what went, what came back, model, tokens, cost) is kept encrypted with your organisation's key in the lab project's **AI log**. The learner, the project's editors and the class's trainers can read it; it is deleted with the project. The platform doesn't evaluate it and nothing is trained on it.
- **Oversight:** the learner sees every step in the AI log; costs stop at the class's limits (**AI costs in the workplace lab**).
- **Known limits:** the AI can be wrong, and prompt injection in a scenario's mails is part of what learners practise.
- **Switch:** per course: it runs only in a workplace environment, and only in a session the learner starts.

### Adaptive learning path

- **Purpose:** estimates from quiz answers how well a person masters each skill, and suggests what to learn next.
- **For:** learners; trainers see an estimate of their own (ADR 0272).
- **Whose AI:** none: a statistical model (knowledge tracing) on the academy's server, whose parameters are fitted to your organisation's answers.
- **In:** quiz and practice answers.
- **Out:** a mastery estimate per skill and the next steps.
- **Oversight:** suggestions only; trainers and people decide.
- **Known limits:** with few answers it uses defaults.
- **Switch:** **Learning estimates in the skill matrix** decides whether anyone besides the person sees the estimate (see above, ADR 0328); the learning path itself has no switch for the organisation. Each person can switch it off for themselves: objecting to profiling or restricting the evaluation of their learning (My account → My data, ADR 0293) stops their estimate and their adaptive path and leaves them out of the course analytics.
- **Earlier estimates after an objection:** they are not shown to anyone else any more. Skill development and the skill matrix say "Not available: the person objected to this evaluation or restricted it", never a zero or a low value; the organisation's export and an administrator's export of the person mark them "not available"; recommendations and the fitting of your organisation's model leave them out. The person still sees and exports them. When the person withdraws the objection, or the restriction ends, they are shown again. They are not deleted: whether they must be is an open question (ADR 0301).

## Outside the portal: the learning app

:::caution[In development]
The learning app is in development and isn't available in the beta: there is nothing to install or pair yet. This section describes how it is planned. Everything here works in the portal, in any browser, also on a phone.
:::

The learning app *Learning Companion* runs on the person's phone, tablet or notebook, paired to their account (ADR 0363). It is not a function your organisation switches on here: its AI runs on the device. The portal gives it the person's courses, messages and appointments, nothing more than the person may see (ADR 0341, 0387). What it does with them on the device stays there.

### Local Companion

- **Purpose:** a tutor in the app that answers questions from the course material kept on the device, with its sources, also without a connection. It gives feedback for learning, never grades: nothing it says counts for a course's score or a certificate.
- **For:** learners who pair the app. Free accounts are for adults; people aged 14 to 17 only through an organisation.
- **Whose AI:** a model on the device, from the platform's signed catalogue (ADR 0378, 0392): on phones Gemma 4 E2B (Google, Apache 2.0) on LiteRT-LM, on computers Ministral 3 3B (Mistral AI, Apache 2.0) on llama.cpp; the person may pick another one listed. Devices with less than 4 GB of memory learn without it. Speech recognition and speech output are not on the device: they go through the academy's relay to the providers of **Speech input and output** above, with the notice before the microphone (ADR 0334, 0435).
- **In:** the person's question, the course material on the device, and what the person chose to tell the app. That stays on the device, in an encrypted database; synchronised between the person's own devices only end to end encrypted, the portal keeps nothing but the ciphertext (ADR 0389).
- **Out:** an answer with sources, marked as made by AI, kept apart from the academy's own content.
- **Oversight:** the person reads the answer and decides what to do with it; they can see, change and switch off what the app keeps about them. Work the app hands in counts like work handed in in the web app: the person signed in is the person who hands it in.
- **What the academy sees:** the account, which course packages were loaded, and the size and count of the synchronised ciphertext. Not the conversations, the answers to the tutor, notes, goals or anything else the person tells the app. Progress and submissions are sent to the portal like in the web app, because trainers need them.
- **Known limits:** a small model is wrong more often than a large one, also with sources. Protections for minors on the device follow a signed policy profile (ADR 0384); until one is published, the app applies its strictest profile. The external review of the encryption is still open; the Apple platforms are not tested.
- **Switch:** none in the portal besides what applies to the person anyway: **AI for learners** and the person's age group decide whether the app may use the AI connected here for speech. The person disconnects a device under *My account → My devices*.
- **Classification:** the app team assesses it as outside Annex III while its use stays private and without consequence for the person (nothing it says is graded); Art. 50 (marking as AI) and Art. 5 apply. That assessment is theirs and not yet legally reviewed.

## Classification under the EU AI Act

Best effort, not legal advice. Annex III No. 3 lists as high-risk AI systems intended to be used, in educational and vocational training institutions, to decide access or admission (a), to evaluate learning outcomes, also when they steer the learning process (b), to assess the appropriate level of education a person will receive or can access (c), and to monitor prohibited behaviour during tests (d). Art. 6(3) takes a system out where it doesn't materially influence the outcome of a decision, unless it profiles people; Art. 6(4) asks the provider to document that assessment. The academy's assessment is recorded in ADR 0291.

| Function | Annex III No. 3 in question | Assessment |
|---|---|---|
| Placement | (c) level, (b) outcomes | As intended (private practice, started by the person, deciding no access, course or grade): likely outside, see "Use decides the classification". It evaluates a personal aspect, so if Annex III applies, the profiling clause of Art. 6(3) bars the derogation. Switch: Placement. |
| Learning evidence | (b) outcomes, steering learning | As placement; off until you document it. Switch: Learning evidence. |
| Language feedback | (b) outcomes | Unlikely: feedback on one practice answer, not stored as a result, no effect on a score. Switch: Language feedback. |
| Adaptive learning path | (b) outcomes, steering learning | Open: whether a fitted statistical model is an AI system (Art. 3(1)), and the trainers' estimate also under Annex III No. 4 (employment). Others see the estimate only after the organisation confirms it isn't used to evaluate performance, and the organisation can switch that off (ADR 0328); each person can object to it (ADR 0293). |
| Practice questions | none | The AI writes questions; a fixed answer key grades them. |
| Course factory | none | It checks content, not people; it writes exams, but doesn't grade them. |
| Companion, language partner, speech, knowledge, bot, assistants, live tutor, media | none | Not used to evaluate or place people. Transparency duties of Art. 50 apply (AI shown as AI, AI-made media marked). |
| Access and admission (a), test monitoring (d) | none | No function decides access or admission, and none monitors people during tests. |

### Use decides the classification

What counts is how a function is actually used, not its name. The European Commission names voluntary language learning software and private pronunciation feedback without effect on a qualification as examples outside the education cases of Annex III, and level assignments by an institution as inside ([Commission: education examples, No. 3(b) and 3(c)](https://ai-act-service-desk.ec.europa.eu/en/education-and-vocational-training)). Its draft guidelines of 19 May 2026 read "educational and vocational training institutions" widely, including private, non-formal and adult education and further training, also online; they are a draft, and final guidelines are expected at the end of 2026 ([draft guidelines on Annex III](https://digital-strategy.ec.europa.eu/en/library/draft-commission-guidelines-classification-high-risk-ai-systems)). An organised training programme or an in-house academy should therefore be treated as possibly covered. The duties for high-risk systems apply from 2 December 2027 ([AI Omnibus](https://digital-strategy.ec.europa.eu/en/news/ai-omnibus-enters-force)); the GDPR applies now.

| Actual use | What it means | In the academy |
|---|---|---|
| **Private practice** | The person practises; the result steers only their own practice, they alone see it and can change it. | What placement, learning evidence and language feedback are built and intended for. Likely outside Annex III No. 3 on the Commission's examples. Still profiling under the GDPR. |
| **Institutional placement** | An organisation assigns people to a level, course or programme from the result. | Not intended. If you do it, Annex III No. 3(c) may apply and you may become the provider for that use (Art. 25(1)(c)). Placement results are sealed with the person's key and not shown to you. |
| **Performance evidence** | Results count as proof of learning outcomes: grades, certificates, passing a course. | Not done by AI: assignments are assessed by people, quizzes by a fixed answer key. Using AI estimates this way would fall under Annex III No. 3(b). |
| **Employee evaluation** | Results feed decisions about employment: performance reviews, promotion, allocation of tasks. | Not intended for any AI function. The trainers' and managers' estimate of the adaptive path is shown in skill development as learning model evidence only, next to professional assessments made by people; using it to evaluate employees would fall under Annex III No. 4(b) ([AI Act, Annex III](https://eur-lex.europa.eu/legal-content/EN/TXT/?qid=1791407642582&uri=CELEX%3A02024R1689-20260727)). |

The profiling question under the GDPR is separate: an automatically derived personal language or skill level evaluates personal aspects and stays profiling when only the person sees it ([Commission: profiling and automated decisions](https://commission.europa.eu/law/law-topic/data-protection/information-individuals_en)). Art. 22 (automated decisions) needs legal or similarly significant effects, which private practice settings normally don't have. Whether a **data protection impact assessment** (Art. 35) is needed is your check as controller, independent of the AI Act: evaluation, new technology and the dependence of employees are relevant criteria ([Irish Data Protection Commission: DPIA criteria](https://www.dataprotection.ie/en/organisations/know-your-obligations/data-protection-impact-assessments)).

### Open questions

- Is an organisation's in-house training a "vocational training institution" in the sense of Annex III No. 3? If not, placement and evidence are outside No. 3 when an organisation uses them for its staff; if yes, they may be high-risk there, and the duties apply from 2 December 2027.
- Is a learning platform for free learners an "educational institution"?
- Does placement or evidence profile people (Art. 6(3), last subparagraph, with Art. 4(4) GDPR), which would bar the derogation?
- Does an organisation that uses placement to assign apprentices to courses change the intended purpose (Art. 25(1)(c)), and become provider for that use?
- Does a speech-to-speech model infer emotions on its own (Art. 5(1)(f) bans emotion recognition at work and in education)?
- Should the adaptive learning path itself get a switch of its own? (The estimate others see has one since ADR 0328.)
- Is a data protection impact assessment (GDPR Art. 35) needed for placement, learning evidence or the trainers' estimate, for your organisation and for the platform's own learners?
- Must earlier estimates of a person who objected be deleted (GDPR Art. 17(1)(c)), or may they be kept restricted for a documented purpose?

## More on this page

- **Where it is documented:** for each AI function, where your organisation documents it (e.g. your procedure register).
- **AI in our learning platform:** a ready text to inform your people; **Text to copy** copies it.
- **Confirm and show** (staff estimates): you confirm the check before the estimates are shown.
