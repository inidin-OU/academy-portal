## Settings

**Where:** Operations → Settings



The portal's switches. The portal reads them on every use: a ticked or unticked switch takes effect at once, without a save button; the forms with numbers have their own save button, and the portal reads those within a minute. Each switch's hint shows its first sentence; **more** shows the rest. Under each number its default stands ("Default: …"). Five tabs: **Sign-up and sign-in**, **Safety**, **Defaults**, **Knowledge files** and **Course factory**; the address keeps the tab (`/settings#files`).

### Sign-up and sign-in

**Sign-up**:

- **New organisations**: anyone may register an organisation on the portal's sign-up page.
- **Free learners**: anyone may sign up as a learner without an organisation.
- **Closed beta**: organisations and free learners may sign up whatever the two switches above say, but only with an unused beta code. Each code opens one registration; after it the account works like any other. While it is on, an unticked switch above says "Open during the closed beta, with a beta code." Below it: links to [Beta codes](/beta-codes) and [Beta applications](/beta-applications).

**Sign-in**: how people may sign in to the portal.

- **Sign-in links by email**: a link instead of a password.
- **Passkeys**: sign-in with a device's passkey.
- **Google**, **Microsoft**, **GitHub**: sign-in with an account there. Each needs its sign-in app below.
- **Company sign-ins**: organisations may set up their own Entra, Google or OIDC sign-in.

**Sign-in apps**: the platform's own apps at Google, Microsoft and GitHub, which the three switches use. Each shows "set up" or "not set up".

1. Create the app in the provider's developer console (outside the console; not checked here) and enter the **Return address to enter at the provider:** this part shows.
2. Copy **Client ID** and **Client secret** as the provider shows them. For Microsoft also **Directory (common, organizations, consumers, a tenant id or a domain)**: `common` unless you set it.
3. Click **Save**. The secret is sealed and never shown again; for a saved app the field reads "kept; type a new one to replace it", and empty keeps it. The portal reads a change within a minute.

**Remove** asks first ("Remove this sign-in app? People can no longer sign in with this provider until a new one is saved.") and takes the app away.

### Safety



**Safety**:

- **Second step for organisation admins**: global admins of organisations must set up a second step.
- **Age check for minors**: the portal asks for the age group and protects minors.

**Limits per visit for guests from other learning platforms**: people who open a course from another organisation's learning platform (cmi5 or LTI) are guests: they have no account of their own, and the portal counts what one visit uses. These limits apply to every such visit, on every organisation:

- **AI questions**: questions to the course's AI help in one visit (0 to 10,000; 0 turns it off for guests).
- **Read-aloud minutes**: minutes of read-aloud and speech in one visit (0 to 10,000).

Click **Save limits**.

**LTI tool key**: the key the Academy signs its LTI messages with (LTI 1.3, RS256). Renew it when it may have leaked, or on a schedule:

1. Click **Renew the LTI tool key** (admins and operations).
2. **Renew the LTI tool key?** explains it: the portal makes a new signing key and uses it from now on. Click **Renew the LTI tool key** again.
3. The dialog shows "New key … (before: …)" with **Show the job**; the same line stays on the page.

The old keys stay in the tool's key list (JWKS), so learning platforms that read it keep working; the portal signs with the new key within ten minutes. The console's log and the platform's audit log keep who did it.

### Defaults



**Organisations' default limits**: what an organisation gets unless it is given its own under [Organisations](/organisations):

- **AI tokens a day**: per organisation, all its people together.
- **AI requests per person and minute**: above it, the person waits a moment.
- **Knowledge documents**: documents its knowledge sources may hold.
- **Knowledge storage (MB)**: what the passages of its documents may take.
- **Knowledge files read a day**: files the portal reads for it in a day.

**Lab policy**: who may run code in the lab, and how much. Free learners are people with a platform account of their own.

- **Free learners may run code**:
  - **Once a remote lab node of the shared pool is up, and then only there (recommended)**: their code never runs on the platform's own server.
  - **Always, also on the platform's own server**: also while no remote node is up.
  - **Never**: only people of organisations run code.
- **Runs a person may start a day**: in 24 hours.
- **Runs a person may have at once**: queued or running.

**Public catalogue**: whose public courses the portal's start page and catalogue show. Under **Organisation** choose one organisation (by name and address name), or **Every organisation's public courses**.

Each part has its own **Save**; the portal applies a change within a minute. Until a part is saved here, the portal's defaults hold; the installer's `install.sh --portal-settings` takes the portal's former environment settings over once.

### Knowledge files



**Files of knowledge sources**: before the portal reads a file an organisation's knowledge source sends, its bytes must match its name, it is scanned for malware and nothing in it may run. These limits say how large it may be; files past them are refused and named in the organisation's documents list. The portal reads them within half a minute.

- **Largest file (MB)**: never above the portal server's own ceiling (`KNOWLEDGE_MAX_FILE_MB`).
- **Office file unpacked (MB)**: what a Word, PowerPoint or Excel file may unpack to; guards against zip bombs.
- **Parts of an Office file**: how many parts its zip may hold.
- **Picture size (megapixels)**: pixels of a picture in millions; guards against decompression bombs.
- **Pictures described per document**: how many different pictures of one document, or stills of one film, the organisation's model describes (each is one call on its AI budget). 0 describes none.
- **Longest recording (minutes)**: recordings and films longer than this aren't heard; guards the organisation's speech recognition minutes.
- **Files per upload** and **Size per upload (MB)**: how many files, and how much together, one upload in the browser takes at once.
- **Largest text or CSV file (MB)**: text, Markdown, CSV and TSV, read in blocks; the organisation's storage still applies.
- **Largest Office file (MB)**: Word, PowerPoint, Excel and OpenDocument spreadsheets.
- **Largest PDF (MB)**: PDFs are read in batches of 50 pages.
- **Pages of a PDF read**: pages past this aren't read; the document says how many were left out.
- **Large file from (MB)**: Office files and PDFs from this size go to the document reader for large files where the server has one (20 GB of memory or more), with a longer deadline.
- **Spreadsheet unpacked (MB)**: what an Excel or OpenDocument spreadsheet may unpack to; the ratio check against zip bombs still applies.
- **Rows of a sheet with vectors**: sheets with more rows are found by full text only (IDs, names, numbers). 0: no rows get vectors.
- **Rows of a sheet kept**: rows past this aren't kept; the document says how many were left out.
- **Malware scan block (MB)**: files past the scanner's own limit (100 MB) are scanned in blocks of this size. Keep it under the scanner's limit.

Click **Save limits**.

### Course factory



**Course factory**:

- **Jobs at once**: how many jobs of the course factory run at the same time (1 to 4; never more than the portal server allows, `COMMONS_WORKERS`). Each works on one block; more at once finish a topic sooner at the same cost per block, with more calls to the AI providers at once. Jobs above a lower number end after their current step.
- **Statements without a source**: when no usable source proves a statement (never one about the law: that always needs a source), other AI providers judge it blind, never the one that wrote the block. **Providers asked** (1 to 4) and **Of them must agree** say how many; **Check with a web search (needs a search account)** adds a short web search that must not contradict them. The search's hits only check the models; they never become the statement's source and are not kept. With fewer providers set than asked, or the search on without a search account, the statement stays open for a reviewer.

Click **Save**.

**Material kits made by AI agents**: trainers can let their AI agent (MCP) create topics and versions of material kits. So that a runaway agent can't flood an organisation, the portal stops agents at these numbers per organisation and 24 hours; people working in the course studio aren't counted (the portal's ADR 0530).

- **Topics per day** (default 20) and **Versions per day** (default 300): 0 to 100,000; 0 stops agents creating them.

Click **Save limits**.

**Source agent**: the topic kits' source agent looks for sources on its own, on the platform's AI: verify jobs find sources for the statements of a topic's blocks, scout jobs look at topics nobody looked at for a month.

- **The source agent may start jobs**: unticked, it starts neither; jobs under way finish, and the source register's upkeep goes on.
- **Verify jobs a month (€)** and **Scout jobs a month (€)**: what each may spend a month (0 to 1,000; 0: none).

Click **Save**. How the course factory works is in its own handbook page.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "A new sign-in app needs its client secret." | First save without the secret. | Fill in **Client secret**. |
| "There is no organisation with this address name." | The public catalogue names an organisation that is gone. | Choose another. |
| "Check the fields." | A number outside its range. | Look at the field's hint. |
| Nobody can sign in with Google although **Google** is ticked | The sign-in app is "not set up". | Save the app under **Sign-in apps**. |

## Beta codes

**Where:** Operations → Settings → Beta codes



Codes for the closed beta. The line at the top says "The closed beta is on: signing up needs a code." or "The closed beta is off: the codes are not asked for. The sign-up switches in Settings decide.", with a link to [Settings](/settings). While it is on, the portal's sign-up pages show a field for the code. Turn it off and the two sign-up switches decide again; open codes stay and work again the next time.

Accounting opens this page for **Beta plans** alone (below, already unfolded) and sees no codes and no closed-beta line.



**Open**, **Used** and **All** filter the list; beside them "… open, … used", and "… run out unused" when codes ran out. **Open** lists every unused code, those that ran out too. The columns:

- **Code**: as `BETA-XXXX-XXXX-XXXX`, with a copy button while it is open; struck through once used. Auditors see an open code masked except its last four characters.
- **Plan**: the plan the organisation it opens gets, with "until …" when it has an end.
- **Note**: the team's note.
- **Made**: when it was made.
- **Used**: when it was used and whether it opened a **Free learner**'s account or an **Organisation** (with its name). It never names the person. An unused code shows "unused, valid until …", or in red "unused, ran out …".

### Making codes



1. Someone writes to the team and asks to take part.
2. Click **+ Make codes** at the top. In the pop-up:
   - **How many**: 1 to 100.
   - **Plan**: the plan the organisation a code opens gets as a beta plan; Enterprise unless you choose another. Free learners get no plan from it.
   - **Plan until (optional)**: empty, the plan runs until you set the beta's end (below).
   - **Note (optional)**: for the team only, e.g. the request it answers. Keep names and email addresses out of it.

   Below the fields: "Each code is valid for 30 days from when it is made; an unused code then runs out and can only be deleted."
3. Click **Make codes**. The pop-up shows **New codes: copy them out now** with a copy button each (**Copy all** for several). They stay in the list until they are used. Send one code to each person, then click **Done**.
4. The person types the code when signing up (dashes, spaces and lower case don't matter).

- **30 days**: a code works for 30 days from when it was made (the portal checks it at the sign-up). Send codes when someone asks, not in stock; for someone whose code ran out, make a new one and delete the old.
- **One use**: the sign-up spends its code. A wrong, made-up, used or run-out code is refused, and nobody can sign up without one. After the sign-up the account works like any other and never sees the code again.
- A free learner's code is spent when the account is made, before the email is confirmed; someone who typed a wrong email needs a new code. An organisation's code is spent when its email is confirmed; a sign-up that expires or is rejected gives it back.
- **Delete** removes an open code ("Delete …? Nobody can register with it any more."). A used code can't be deleted: it is the record of its registration.

Auditors read "You can read the codes; admins and operations make and delete them."

### Beta plans



**Beta plans** is the folded part below the codes; its summary says "… organisations on a beta plan, … without an end" and the ends set ("Ends set: …").

An organisation that signs up with a code gets the code's plan as a beta plan (its plan page says "closed beta"; on [Organisations](/organisations) its plan reads "enabled during the beta phase").

- **Before an end is set** the organisation tests the plan and can't book one of its own.
- **When the beta ends** (admins and accounting): first switch the platform's Stripe to live keys, then enter the date under **Beta plans end on** and click **Set for all**. The console asks first. Every running beta plan gets that end ("Set for … organisations."); each organisation's audit trail notes it. Within 15 minutes the people who run each organisation's finances get an email with the date (in their language), and once more a week before it; moving the date sends a new one. **Take the end back** clears it again (it asks first).
- **From then on** the organisation sees the date on its plan page and may book any plan, a smaller one too; the booked plan replaces the beta plan at once. After the date, without one, it is on Free and can book any time.
- Setting an organisation's plan by hand makes it an ordinary plan set by the platform, no beta plan any more.

Others read "Admins and accounting set the end."

:::caution
Set the end only after the platform's Stripe runs on live keys: otherwise an organisation could book in the sandbox.
:::

## Beta applications

**Where:** Operations → Settings → Beta applications



What people sent through the website's beta form. The website's confirmation mail promises them an answer within 24 hours, so answer each one here in time; the website mails the answer itself. The team's inbox still gets the website's notice of each new application.

**Waiting**, **Answered** and **All** filter the list; beside them "… waiting (… over 24 hours), … answered", in red when one is over 24 hours. Each line shows the name and email, the organisation, **Received** and when, and by when to answer ("Answer by …"), **Over 24 hours: answer now**, or the answer given.

1. Open **Waiting**: the applications not answered yet, the oldest first.
2. Click an application to open it: **Organisation**, **What they would like to explore** ("No message." when empty), "Sent from the website assistant's card." when it came from the website's assistant, with **Their conversation with the assistant** folded below. "The website hasn't sent their confirmation yet." means their address may not be confirmed yet.
3. Answer it with one of two buttons (admins and operations):
   - **Send a beta code**: choose the **Plan the code opens** (for an organisation, its beta plan; Enterprise unless you choose another; a learner on their own gets no plan) and, if you like, **Plan ends (optional)** (empty: until the beta's end date for all, under [Beta codes](/beta-codes) → **Beta plans**). Click **Send a beta code**. The console makes one code, as on Beta codes, with "Beta application" and the application's number as its note (never the name), and puts it on the application. The pop-up says "Code … is on its way to …".
   - **Decline**: confirm "Write to … that there is no place in the beta for now? This can't be undone."
4. Within a few minutes the website mails the answer, in English: the code with the links to sign up (an organisation at the portal's /signup, a learner at /register), or a short, kind decline. The application then shows **Beta code sent** or **Declined**, "Answered …", and "The website has sent the answer." (before: "The website sends the answer within a few minutes."). If the address can't be reached, the website tries again every five minutes.



- An application is answered once. When two people answer it at the same time, the second gets "This application is answered already.", and no second code is left behind.
- The code is in the list on [Beta codes](/beta-codes) like any other; it shows there as used once the person signs up with it. The website forgets it as soon as its mail is out.
- The website keeps an application 90 days, then deletes it.
- Auditors read "You can read the applications; admins and operations answer them."
- "The website hasn't got its beta applications here yet: deploy the website with its migration 0013, then this page fills." means the website on this server isn't up to date yet.

## Protection mode

**Where:** Operations → Settings → Protection mode



Organisations whose documents are always sensitive (clinics, practices, care services, law firms, tax advisers) ask in the portal for the protection mode of their knowledge sources, with a declaration in four parts. Approved, the portal reads their documents only through their own review model (theirs, or the one the platform hosts for them on [Organisations](/organisations) → **AI and knowledge**), and what is derived from case files waits for a person there. The team checks the declaration for plausibility; the legal basis stays the organisation's.

**Open**, **Decided** and **All** filter the requests ("No requests." when there are none). Each line shows the organisation, **Requested** and when, and the organisation's state: **Off**, **Requested**, **On** or **Declined**. Open it for the declaration:

- **Organisation and responsibility**: who the organisation is and who is responsible.
- **Purpose and legal basis**: what the documents are for and on what legal basis it processes them.
- **Contract and data flow**: the agreement with the platform and where the documents come from.
- **Readiness**: its review model and who reviews what is derived from case files.

### How to check a request

Decide each request within **10 working days**. An open line says how long it has waited ("open 3 working days"); from the 7th working day it shows "over 7 working days: decide within 10".

**Checked by the console** (on every open request, ✓ or ✗):

- **Data processing agreement**: the organisation accepted version 2026-12-1 or newer, the first that names the duties of the protection mode (professional secrecy, a hosted review model on a separate order). Otherwise "Data processing agreement: 2026-11-6 accepted, 2026-12-1 or newer needed" or "… none accepted …".
- **Review model**: one is set and ready, "its own" or "hosted by the platform" ("Review model ready (its own)"). Otherwise "Review model set (hosted by the platform) but not ready", or "No review model set" when the organisation has none. While the organisation has the hosted one switched on, only that one counts, as in the portal: if it isn't reachable, no review model is ready.

While either shows ✗, **Approve** stays greyed out with "Approving waits for the points above." Decline instead and say what is missing.

**The checklist** (in the approve dialog; every point must be ticked):

| Part | Check |
| --- | --- |
| Organisation and responsibility | The organisation and its data protection contact are named and match its data processing agreement |
| Purpose and legal basis | The purpose and the legal basis under Art. 6 GDPR are named |
| | For special categories of data, an exception under Art. 9(2) GDPR is named |
| | A data protection impact assessment was made, or why none is needed is given |
| | The professional secrecy and the law it follows from are named |
| Contract and data flow | The review model's server is in the EU/EEA, or a basis under Chapter V GDPR is named |
| | How data are deleted is described |
| Readiness | Who approves what is derived from case files is named |
| | The review model was tested |

You check plausibility, not the law: the legal basis stays the organisation's. Before the first approval, the platform's own undertakings of confidentiality (from everyone with access, and from sub-processors who could take note) must be signed; the data processing agreement promises them.

### Deciding a request



1. Read the four parts and the console's checks above.
2. Click **Approve** or **Decline**.
3. **Approve**: tick every point of the **Checklist**; a **Note to the organisation** is optional (what to keep in mind). The protection mode goes on: its documents are then read only through its review model; without a ready one they wait.
4. **Decline**: pick a **Standard text** ("Add a standard text …") and add to it, at least 20 characters. The standard texts: accept the current data processing agreement first; no review model is ready; the legal basis for special categories is missing; parts of the declaration are empty or contradict each other; the server is outside the EU/EEA without a basis. The organisation sees the note and may ask again with a better declaration.
5. Click **Approve** or **Decline** in the dialog.

The decision then shows on the line (**Approved** or **Declined**, when, by whom, the note), and the organisation's audit trail notes it together with the points you ticked.

The decision then shows on the line (**Approved** or **Declined**, when, by whom, the note), and the organisation's audit trail notes it.

To end an approved mode: open the request and click **Switch off**. Say why in **Note to the organisation** (at least 3 characters; kept in the organisation's log) and click **Switch off**. Documents are read as for any organisation again.

| What you see | Why | What to do |
| --- | --- | --- |
| "The portal hasn't got the protection mode yet: update it to its migration 0512, then this page fills." | The portal is older. | Update the portal. |
| "This request is decided already." | Someone decided it first. | Look under **Decided**. |
| "The protection mode isn't on for this organisation." | It was switched off already. | Nothing to do. |
| "Tick every point of the checklist to approve." | A point of the checklist is unticked. | Check that point, or decline and say what is missing. |
| "Say in the note, in at least 20 characters, what the organisation has to add." | The note of a decline is too short. | Pick a standard text and add to it. |
| "The organisation hasn't accepted the current data processing agreement or has no ready review model yet." | A prerequisite changed after the page loaded. | Reload; decline with the matching standard text if it stays. |
