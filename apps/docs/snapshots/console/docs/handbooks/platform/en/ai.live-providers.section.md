## Live providers

**Where:** AI → Live providers

In a live mode the learner's browser connects straight to the provider, which sees their IP address and hears them as they speak. On the platform's AI there are two modes, each a folded line:

- **Live conversation** · OpenAI: speech-to-speech in the companion and the language trainer (OpenAI Realtime).
- **Real-time recognition** · Mistral: text appears while the person speaks in the conversation mode (Mistral).

The portal offers a live mode on the platform's AI (its own learners, Pro, platform sessions) only while its entry here is recorded. Nothing is filled in by itself: until you record an entry, the mode is **Closed** and the conversation runs turn by turn. Each line says **Approved** or **Closed**, "Recorded on …" and "review on …"; from the review date on it shows **Review due** in amber. The mode stays open while a review is due: check the entry and save it again.



Open a line for the entry and "Recorded by Robin Vale on …", with "last changed by … on …" after a change.

Organisations record the entries for their own providers (their own OpenAI or Mistral accounts, and LiveAvatar for the live tutor and the presenter) in the portal. An organisation's entry never opens the platform's AI, and the platform's never opens an organisation's provider.

### Record an entry

1. Get the provider's data processing agreement and check its transfer basis (outside the console).
2. Open the mode's line and click **Add entry** (or **Change** for a recorded one). The form opens in a dialog.
3. Fill in every field (at least 3 characters each):
   - **Legal basis**: on what basis the live use is lawful. For example: Art. 6(1)(b) GDPR for the live conversation the learner starts.
   - **Data processing agreement**: the agreement under Art. 28 GDPR, with its name, date and where it is filed.
   - **Transfer outside the EU/EEA**, one of:
     - **None: processed in the EU/EEA only**: no third country.
     - **Adequacy decision (e.g. EU-US Data Privacy Framework)**: Art. 45 GDPR. For the Data Privacy Framework, check that this very company is in the list of certified organisations and that its certification covers this service, not only the brand.
     - **Standard contractual clauses (Art. 46)**: the Commission's clauses, signed with the provider.
     - **Another safeguard (Art. 46)**: for example binding corporate rules; name it in the next field.
   - **Entity and product covered**: the company that receives the data and the service the basis covers (for the DPF: the certified entity as listed); for EU only, where it is processed.
   - **Data flows**: what goes to the provider (audio, transcript, IP address), how long it is kept, whether it is used for training.
   - **Review on (optional)**: the day to check the entry again.
4. Click **Save**. The entry is recorded and the mode opens on the platform's AI at once.



**Remove** asks "Remove this entry? The live mode closes at once on the platform's AI." Every entry, change and removal is in the console's log with what was recorded, so the log is the entry's history. A field shorter than 3 characters is refused with "Check the fields."

:::note
A live mode needs a provider too: "Conversations (live)" and "Conversation mode: real-time recognition" on the tab Tasks of [AI providers](/ai). The entry opens the mode; the task decides who serves it.
:::

## Website assistant

**Where:** AI → Website assistant

The AI assistant on the marketing website: whether it is on, its voice, the daily budget, what it answers from, the provider accounts and which models answer, in the order they are tried. Five tabs: **Overview**, **Knowledge**, **Models**, **Provider accounts** and **Test**.

How it works end to end:

1. A visitor asks on the website, in writing or, with the voice on, by speaking. A transcription model writes down what they said when they stop, or live recognition while they speak. The browser talks only to the website; the website's own server talks to the provider, which never sees the visitor's address.
2. The website searches its sources for the question: its own sources, the links and the memory. Pinned memory entries go with every question.
3. The chat models answer in their order: a model that fails before its first word passes on to the next. Links in an answer may lead only to the website, the docs site and the own websites listed here.
4. With the voice on, a speech model reads the answer aloud.
5. The website counts the cost per day and model. When today's cost reaches the daily budget, the assistant stops answering until midnight in the platform's time zone (Europe/Paris unless the installation chose another).

The settings live in the website's own database tables; the console writes them there and never calls the website. The site reads them every 30 seconds, so a change counts from its next answer on, without a restart. ASSISTANT=off in the site's own settings still turns it off, whatever this page says.

If the page says "The website hasn't been deployed with its migration 0010 yet: the assistant's settings have no tables to live in. Deploy the site first, then come back here.", the tables aren't there yet.

### The assistant's overview



- **The assistant is on**, with an **On** or **Off** badge. Off: the site shows no assistant.
- **Microphone and reading aloud**: the visitor may speak and hear the answers. It needs at least one transcription and one speech model.
- **Daily budget (€)**: all visitors together per day, the platform's day (its time zone). At the limit the assistant stops answering until midnight there.

The switch, the voice, the budget and the models (tab Models) are saved together with **Save**. While something isn't saved, the tabs Overview and Models have an amber dot and the bar says "Not saved yet: the switch, voice, budget and models are saved together." After saving: "Saved. The site uses it within 30 seconds."

**Spent today**: today's cost against the saved budget ("of 0 € daily budget · 83%") and a bar: amber with **Close to the budget** from 80 %, red with "Budget used up: the assistant answers no more questions today" at 100 %. Without a budget: "no daily budget set: the assistant answers without a limit". Under it today's models with their cost (or "Nothing spent yet today.") and "The day is the platform's, in its time zone (Europe/Paris unless set otherwise): the budget starts anew at midnight there, in 3 h 10 min." **Refresh** reads the figures again.

**Spend over the last 30 days**, folded, with its summary ("… in total · … per day on average · peak …"):

- **Time range**: **7 days**, **30 days** or **90 days**.
- **Total**, **Average per day**, **Peak day**, **Days at the budget** (measured against today's budget) and **Conversations**.
- A bar per day with today's budget as a dashed line (**Budget**); hover or focus a bar for its day's cost, conversations, answers, minutes heard and characters read aloud.
- **Per model**, folded: per model its **Cost**, **Answers**, **Tokens in / out** and **Heard / read aloud** (minutes heard and characters read aloud).
- **Per day (table)**, folded: per **Day** its cost, conversations and answers.



Only sums per day and model are read, nothing a visitor said. If the figures can't be read: "The site's cost figures can't be read yet: deploy the website with its migrations 0004, 0006 and 0011 first."

At the bottom, one line each, with **Open** to the tab: **Knowledge** ("4 of 4 own sources on · links: 3 · memory entries: 3 (1 pinned)"), **Chat models** in their order, **Provider accounts**, the **Site's seal key** (its fingerprint, or "None yet: the site's deploy writes it") and **Last saved** ("… by Robin Vale", or "Not saved here yet"). If the console couldn't read part of the site's tables, an amber box says "What the console couldn't read from the site's tables (left out below):" and lists the parts.

### Knowledge

What the assistant answers from. Every question is searched in these sources; the counts ("used 12× in 30 days") are the answers of the last 30 days that used a source: only the source, nothing of the answer or the visitor. The site reads changes within 30 seconds, links within a minute. Each card is folded and shows its summary. If the tab says "The website hasn't been deployed with its migration 0012 yet: the sources have no tables to live in.", deploy the site first.



**The website's own sources** ("4 of 4 on"), each with its switch (**On** or **Off**):

- **Website pages**: home, features, use cases, prices, contact, in the visitor's language and English.
- **Handbooks**: the docs site's handbooks, read every hour.
- **Company facts**: imprint and company details.
- **Prices**: today's prices as /pricing shows them.

Switch one off when it gives wrong answers until it is fixed, and say it right in the memory meanwhile.

**Own websites** ("The website and the docs site always · more: 2"): links may only lead to the website, the docs site and the hosts listed here: the company's own websites, nothing of third parties. **+ Add website** asks for the **Host** (the host only, e.g. help.example.com; a subdomain needs its own entry) and a **Note (optional)**; at most 20. **Remove** asks "Remove help.example.com? Links on it are no longer read."

**Links** ("Links: 3 · with problems: 1"): pages of own websites the website reads itself, read again every hour and within a minute of a change. Each link shows its state: **read** (green, "Read …: 18 pages, 142 parts"), **partly** (amber: read, with a problem), **failed** (red, with the problem), **waiting** ("Not read yet: within a minute"), or "Switched off". Open a link for its **Address**, **Pages** ("This one and those below it, up to 30" or "This page only"), **Found** ("18 pages, 142 parts, 2 left out"), its **Problem** and **Changed**.

#### Add a link

1. Open **Links** and click **+ Add link**.
2. Enter the **Address**: an https page of an own website, e.g. https://docs.example.com/manage. Its host must be the website, the docs site or one of the own websites.
3. Optionally enter a **Name (optional)**: shown here instead of the address; the answers name each page by its own title.
4. Tick **With the pages below it** for the pages on the same host under this address that it links to, followed from page to page, and set **At most this many pages** (1 to 200, 20 by default).
5. Leave **In use** ticked.
6. Click **Save**. The website reads it within a minute.



**Change** opens "Change link"; **Remove** asks first. At most 50 links. The texts stay on the website.

**Memory** ("Entries: 3 · pinned: 1 of 10"): questions and the answers the assistant gives as written here. A memory counts more than every other source and comes before what they say: use it to correct an answer that keeps coming out wrong. **Find in the memory** filters the entries. Each entry shows its language, "6 of 6 languages", **pinned**, the link ("Linked under the answer: /pricing") and, folded, its **Translations** ("Not translated: the assistant reads it as written." for a language without one).



#### Add a memory entry

1. Open **Memory** and click **+ Add entry**.
2. **Question**: as a visitor would ask it. Other wordings of the same question are found too.
3. **Answer**: the facts the assistant answers with; it writes them in its own words, in the visitor's language.
4. **Written in**: the language of question and answer.
5. **Page to link (optional)**: a path of the website (/pricing) or an https address.
6. Tick **Send with every question** only for what must always hold (at most 10): it costs a little more with every answer.
7. Leave **In use** ticked and click **Save** ("Saving and translating …").



On saving, the console translates the entry with the platform's DeepL key ([DeepL](/ai/deepl)) into the website's other languages, in the informal address the assistant uses. Languages DeepL didn't translate are named ("Saved. DeepL didn't translate: Estonian. The assistant reads those as written."). Without a DeepL key: "The platform has no DeepL key (AI → DeepL): entries stay in the language they are written in." **Translate again** does it once more, e.g. after DeepL was set up. **Change** opens "Change entry"; **Remove** asks first. At most 500 entries.

### Models

One folded card per task, with its models in the order they are tried in the summary and their number on the right:

- **Chat models**: write the answers. 1 to 5, tried in this order: a model that fails before its first word passes on to the next. Without one: "No chat model yet: the assistant needs at least one."
- **Transcription models**: write down what the visitor says. Up to 5; OpenAI, Mistral or an own server, not Anthropic. Without one the voice stays off.
- **Speech models**: read the answers aloud. Up to 5; OpenAI, Mistral or an own server, not Anthropic. Without one the voice stays off.
- **Live recognition**: shows what the visitor says while they speak. Up to 5; OpenAI or Mistral only. Without one, what the visitor says is written down when they stop speaking.



Each model is a row ("1. mistral · mistral-medium-latest") with its price; open it for its fields. ↑ (**Move up**) and ↓ (**Move down**) change the order, **Remove** takes it out, **+ Add model** adds one.

- **Connection**: the provider account it runs on (tab Provider accounts).
- **Model**: from the list "Choose a model …": the provider's models for this task from the console's daily price list (LiteLLM). Choosing one fills in its list prices in euros; change them if your contract differs. "reasoning" marks a reasoning model, "ends …" one the provider ends ("The provider ends it on …; its successor is …"). **Another model (type its name)** gives a text field; **Choose from the list (14 models)** goes back to the list. An own server has no list: type the model's name. Before the first price sync: "No model list yet: it comes with the console's daily price sync (AI → Prices → Sync now). Until then type the model's name."
- Chat models: **Input, € per million tokens**, **Output, € per million tokens** and **Cache reads, € per million tokens (optional)**; 0 as price for an own model. For OpenAI, **Reasoning** (only for OpenAI's reasoning models, sent as reasoning_effort): **The model's default**, none, minimal, low, medium or high. For Anthropic, **Anthropic's fallback when the model declines**: the API answers with its default fallback model instead.
- Transcription models and live recognition: **€ per minute of audio**.
- Speech models: **€ per million characters**, or for OpenAI's realtime voices (gpt-realtime-…) input and output in tokens; **Voice for all languages** (used for every language without its own voice) and, folded, **Voices per language** (optional; Mistral's voices each speak one language).



**Save** checks everything with the website's own rules and names what doesn't fit, e.g. "Check the fields. (voice: needs at least one transcription and one speech model)".

### Provider accounts

One account per provider key; the models name the account they run on. OpenAI, Mistral and Anthropic have fixed addresses; an own server needs its address and may go without a key. Each line shows the account's name, its provider and "key sk-han…penai" or "no key", and opens for its **Server address** and **Changed**. Without accounts: "No accounts yet. Add one before choosing models."



#### Add an account

1. Click **+ Add account**. The form opens in a dialog.
2. **Name**: small letters, digits and dashes, starting with a letter, e.g. openai or own-llm. It can't be changed later.
3. **Provider**: OpenAI, Mistral, Anthropic or Own server (OpenAI-compatible). An own server needs its **Server address**, up to /v1, e.g. https://llm.example.eu/v1.
4. **API key**: checked with the provider before it is saved, then sealed to the site. An own server may leave it empty when it needs no key.
5. Only if the provider can't be reached now: tick **Save without asking the provider (e.g. while it can't be reached)**.
6. Click **Save**.



New keys are sealed to the site's seal key, so only the website opens them. The console can't read a key again; it shows only its start and end. **Change** ("Change the account openai") replaces the key: **New key**, left empty, keeps the current one. A new provider or address needs the key again: the sealed key is bound to them. **Remove** ("Remove the account own-llm? Its key is gone with it.") works only once no model uses the account.

### Test

Ask a question as a visitor would: enter the **Question**, choose the **Language** and click **Ask** ("Asking …"). The website answers within a few seconds ("The website is answering …"). With **With the answer** ticked, the answer costs like a visitor's, from the daily budget; without it, the test shows only what the search finds, at no cost. Test questions are not counted in the numbers; at most 30 an hour.



**Last test questions** lists the newest (**Refresh** reads them again), each with its language, its topic (about, features, prices, organisations, learners, docs, demo, beta, contact, company or off topic), the model and the time, and its state: **waiting**, **answering**, **done** or **failed**. Open one for the answer and "4 sources sent, 2 used": each source with ✓ when the answer used it, and its kind (**website**, **link** or **memory**). Use it to check that a new link or memory entry is found and used.

### When the website assistant doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "Deploy the website with its newest migrations first: …" or "Deploy the website with its migration 0012 first: it keeps the assistant's sources." | the website's tables are missing | deploy the website |
| "The website has no seal key yet, so no key can be sealed to it. Deploy the site first." | the site's deploy hasn't written its key yet | deploy the website, then enter the key |
| "A changed provider or address needs the key again." | provider or address changed without a key | enter the key again |
| "The models still use this account." | a model runs on it, or the models don't fit a changed provider | take it out of the models and save first |
| "The provider didn't accept this key." | wrong key | enter the right one, or save without asking the provider |
| "That is more than the website assistant allows." | a limit: 20 own websites, 50 links, 500 memory entries, 10 pinned, 30 test questions an hour | remove some, or wait an hour |
| "This address is already a link." | the link exists | change the existing one |
| A link **failed**, with its problem | the page couldn't be read | check the address; its host must be an own website |
| "Check the fields." with details | the models break the website's rules | fix what the message names |
| **Budget used up**: the assistant answers no more | today's cost reached the daily budget | raise the budget, or wait for midnight in the platform's time zone |
