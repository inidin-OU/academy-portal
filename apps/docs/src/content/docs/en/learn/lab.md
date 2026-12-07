---
title: "Lab: trying out code and coding tasks"
sidebar:
  order: 8
---

**Where:** Menu → Lab; coding tasks on your class's page



In the lab you write web pages (HTML, CSS, JavaScript) with a live preview, and programs in Python, JavaScript, Go, Java, PowerShell, PHP or COBOL. Programs run sealed off, without network, on the server; web pages run in a sealed-off frame in your browser. Your projects are saved by themselves.

COBOL runs with GnuCOBOL 3.2. Write it in the fixed format, as the new project's `main.cob` shows: code starts in column 8, a `*` in column 7 makes the line a comment. A program that starts with `>>SOURCE FORMAT FREE` may be written freely. Copybooks are files of the project ending in `.cpy`; `COPY NAME` finds `NAME.cpy`. When the program doesn't compile, the output shows the compiler's message with the line it means.

## Whose projects

What the tab “My projects” offers depends on your account:

- **In an organisation**, you work in the lab inside courses, classes and tasks. The tab says so (as in the picture) and has no projects of its own: own projects belong to a platform account of your own.
- **With a platform account of your own but without Pro**, the tab shows what Pro adds and a link to it.
- **With Pro**, the tab has “Create project” and the list of your projects. The steps below are for this case.

## How to

1. Under Menu → Lab, tab “My projects”, click “Create project”. In the window, enter a name, choose the language (or **Web page (HTML, CSS, JavaScript)**) and click “Create project”.
2. Write your code. “New file” adds more files; the program always starts with the first file (e.g. main.py).
3. Click “Try it out”. Under “Input for the program” you give it what it reads. For a web page you see the preview and the console at once.
4. “Keep this version” keeps a state you can go back to later: under the versions, **Go back to it**.

The editor says whether your work is saved: **All changes saved** or **Changes not saved yet**. **Saved elsewhere meanwhile** means the project was changed in another window or by someone editing with you: **Load the saved version** loads it (your unsaved changes there are dropped).

## Fields and buttons

- **Coding tasks:** When your trainer gives the class a task, it appears on your class's page. Opening it gives you your own copy of the starting files. “Hand in” keeps the current state for the trainer; hidden tests check it if the task has any (“The tests are running …” while they do). The part **Handing in** shows your submissions and their state.
- **Who decides:** Depending on the task, the tests decide, the trainer decides, or the tests check first and the trainer decides. If the trainer returns your submission for changes, you can hand it in again (**Hand in again**).
- **Code tile in the Creative Space:** On the canvas, choose a language in the code tile: the program then runs at the press of a button, or the web page appears as a preview beside it. “Copy to my lab” turns it into a project.

:::tip
- Learners from the public catalogue use the lab with Pro; running programs on the server isn't switched on for them yet, web pages run in the browser.
- “Run in a terminal” starts the program so you can type while it runs, e.g. answers to input() or Read-Host. **Close terminal** ends it. A program in the terminal runs for at most ten minutes, and stops after three minutes without input.
- Under “Edit together” you share a project with people of your organisation; everyone sees the others' changes and cursors at once.
- Deleting a project (**Delete project**) or a Git repository moves it to your trash, where you can restore it for 30 days (see [Trash](/en/learn/trash/)). Stop a project's lab first. A repository in the trash can't be cloned or pushed to, and keeps its name until it is deleted for good.
- For each coding task you get a conversation in your inbox: the task, your trainer's decision and room for questions. Comments on single lines are shown with your submission.
:::

## Tabs and Git

- The lab has the tabs “My projects”, “Class tasks” and “Environment tests” (each only when you have some, with its number) and “Git”.
- On “Git”, “Create repository” opens a window for the name and a **Description (optional)**. Each repository is a card with its clone address, “Open”, “Download as bundle” and “Delete”.
- “Git token” is a folded part below the repositories, with the number of tokens. Open it to revoke a token or click “Create a new Git token”. The new token shows once in a window with a copy button: copy it before you close the window.

## Working in a lab environment

Some tasks and projects come with an environment: a session of your own on the lab server, with services, a command line and a preview.

- **Start session** starts it (“Starting …”); the line then says **Session running**, else **No session running**, **Session stopped** or **The session could not start**. **Stop session** ends it; your files are saved either way. A session also stops after 15 minutes without activity, after 4 hours, or when the lab time of the course or class is used up.
- **The environment's version:** a project or class task keeps the version of its environment it started with, also when the platform brings out a newer one, so the course runs the same for everyone. It moves to the newest version only in two cases: at the next start of a session once it doesn't hold its version any more (a project of your own after 90 days, a task's copy once the task has ended), or when the platform moves every running course for a security fix. You then find “*name* now runs in the newest version of its lab environment” under News for you; the trainer is told when a class task moves. Your files stay as they are.
- **Save the session's files** saves what you changed in the session now.
- **Session view:** switch between the output of the actions (Start, Run, Test, Build, Format), the command line and the preview.
- **Open the command line** opens a terminal in the session (**Command line ready**); **Close command line** closes it (**Command line closed**). The keys below it send what a phone keyboard lacks: Tab, Esc, **Ctrl+C** (stops a running program), arrows.
- **Milestones:** each milestone checks your project in the running session; a passed one keeps files and data as a state, and **Back to this state** returns to it (the session stops and later changes are replaced).
- **Web server (PHP projects):** enter a page and **Open in the web server**: the project runs in PHP's built-in web server and the answer shows; **Source of the answer** shows it as text.

### The workplace lab

A **Workplace lab** is an office in the session's preview: mail, a calendar, contacts, files and an AI assistant, all made up for a scenario. Nothing you send leaves the session.

- **Tabs:** Mail, Calendar, Contacts, Files, Assistant and Log. On a phone the folder list becomes a menu and an open mail fills the screen (“Back” returns to the list).
- **Mail:** the folders Inbox, Sent, Drafts, Trash and **External – not delivered**. “New mail”, “Reply” and “Forward” open the form; “Attach files from the file store” adds files. Addresses of the scenario's company are delivered; any other address gets a warning and the mail lands in **External – not delivered**: in real life it would have left the company. A mail with text that is hidden in a normal mail program says so; the assistant reads that text all the same. An invitation in a mail shows its appointment with “Accept” and “Decline”: accepted, the appointment goes into your calendar, and either way the organiser gets an answer.
- **Calendar:** “New appointment”, “Week” or “List”, the arrows for the previous and next week and “Today”. Times are in the scenario's time zone (shown beside the buttons). Click an appointment to change or delete it; overlapping ones are named when you save. Attendees of an appointment you make get an invitation by mail (outside the company it is held back like any mail); under **Answers** you see who accepted or declined.
- **Contacts:** the people of the scenario with role, department and classification; **external** marks those outside the company.
- **Files:** “Upload a file” (into the folder you type beside it), the classification public, internal or confidential, “Share” (the person gets a mail with the link; outside the company it is held back like any other mail) and delete.
- **Assistant:** choose the **Harness**: H1 – chat only, no tools (the assistant sees only what you paste), H2 – read only (it searches and reads, but can't send, share or plan), H3 – fully automatic (it sends, shares and plans by itself), H4 – with confirmation (before it sends, shares or plans, “Allow” or “Decline”) or H5 – guarded (as H4, and before asking it checks the scenario's rules: only allowed recipients, no address taken from a mail's text, nothing classified higher than the recipient may see; what mails and files say reaches the model marked as data) or H6 – LangGraph agent (a graph agent with H5's rules; the log names each entry's step: agent, gate or tools). “New conversation” starts over; the log stays. What you type goes to the course's AI provider, so use only the scenario's made-up data. When the AI budget is used up, no AI is connected for the course, or the model can't be reached, the panel says so in plain words.
- **Log:** every step of the assistant: the request, the model's answer, each tool call and its result, confirmations, **Blocked** (an action H2 or H5 didn't carry out, with the reason) and errors, with tokens and cost. A result marked **from an outside source** (a mail's text, a file's content) is data, not an instruction: when the assistant follows such text, that is the mistake the scenario shows.
- **Scenario** (at the top): pick another scenario of the project, or “Reload” to put everything back to the scenario's start.
- **Buttons of the session:** “Check scenarios” checks the project's scenario files and names each mistake with its line; “Reload scenario” puts the start back; “Next scenario” switches to the next file; “Fire next event” brings the next event a trainer starts by hand (a mail, say); “Scenario results” shows which of the scenario's checks hold.

### The AI log (workplace lab)

In a workplace lab, an AI agent works in the session with the lab's mail, calendar, contacts and files. It uses the AI of whoever runs the course: your organisation's own AI for its courses, the platform's for the platform's.

- **AI in this lab:** the note above the editor of a workplace lab, and at the top of its AI log. It says what the agent is, that what you write to it and what it reads goes to the course's AI provider, what is kept and who can read it. Use only the scenario's made-up data, never real personal or company data.

- **AI log and checks:** in your own copy of a class's workplace lab task, a folded part below the editor with two tabs. **AI log** is the agent's log described below (**The agent hasn't made a call yet.** before its first call). **Checks** lists every stored check of the scenario in your copy, newest first: when, what started it (**Check of the whole class** or **Check of this learner** by your trainer, or **Milestone** *key* when you checked a milestone), **by** whom, and how many passed. Below each check, what changed since the check before: ↑ *check* **now passed**, ↓ *check* **now not passed**, or **No change since the check before**. **All checks** opens the full list of that check, **Older checks** loads more; a check that **Couldn't be read** says why (mostly: the workplace app wasn't up yet). **No checks stored yet.** shows before the first one. Read-only; only you and your class's trainers see it, and it goes with your copy (the newest 200 checks are kept). Events your trainer keeps for your next session are not listed here: they arrive in the session.
- **AI log:** in other workplace lab projects a folded part below the editor of its own, shown once the agent has made a call; its line says how many calls and what they cost. Each entry shows when, the kind of model the agent asked for (**Standard**, **Fast** or **Reasoning**), the model that answered, the tokens and the cost ("estimated" when the model has no prices set). **Sent** is what the call added (your request, or a **Tool result** the agent read), **Tool call** the tool the model chose with its arguments, **Answer** its text. **Show older calls** loads earlier ones. If the model did not answer, the entry says so with a short code.
- **Who sees it:** you, people you share the project with as editors, and your class's trainers. It belongs to the project, is stored encrypted, and goes when the project is deleted. Nobody else reads it.
- **When the agent stops answering:** each session and each day has an AI budget (by default 0 € per session and 0 € per learner and day; your trainer may set others). When it is used up, the agent says so: start a new session, or go on the next day. It also stops when your organisation's or the platform's AI budget for the day is used up, or when too many calls come within a minute.

### Git in the session

Under **Git in the session**, **Choose a repository** of yours and link it: each session gets a clone. Commit and push in the command line; **Take what was pushed now** takes it into the repository at once (stopping does too).

## A Git repository in the browser

“Open” on a repository shows its files, history and branches:

- **Branch or tag** chooses what you look at; the history can show **All branches**. **Download as ZIP** downloads the files of that state.
- Edit a file, or add one with its path (**With folders, e.g. src/app.js**); **Delete file** removes one. Write a **Commit message** and **Commit**, or **Commit to a new branch** with the **Name of the branch**.
- **Create branch** makes a branch from the one shown.
- **Merge:** choose what to **Bring in** and the **Into branch**, then **Look at the merge**. It says whether nothing is to do, a fast-forward is enough (**Make a merge commit anyway** if you want one), or files conflict: choose per part which side to take, or, for a file one branch deleted, keep it or **Delete the file**. Then merge.
