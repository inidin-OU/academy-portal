---
title: "AI: providers, DeepL, live providers and the website assistant"
area: ai
order: 7
---

The AI area holds the AI the platform runs itself: the providers and models that serve the platform's own learners and the course factory, the platform's DeepL key, the legal approval of the live modes, and the AI assistant on the marketing website. The platform's **Global administrator** and the **AI** team change it; **Operations** and **Auditor** see every page, but the fields are greyed out and the buttons are missing ("You can look at everything here, but not change it.").

## How it fits together

### Whose AI serves whom

There are two kinds of AI on the platform, and they never mix:

- **The platform's own AI**, set up on the page [AI providers](/ai). It serves the platform's own learners (free learners and Pro, also when they sit in an organisation's course), platform sessions, and the course factory that writes the platform's topic kits. The platform pays the providers.
- **An organisation's own AI.** Organisations bring their own providers: their administrators connect their own accounts with their own keys in the portal, which guides them through the set-up, and their staff and the learners they manage use only those. The platform doesn't resell AI to organisations. The console doesn't set an organisation's providers; it sets only their limits (see below).

| Who | Uses | Set up where |
| --- | --- | --- |
| Free learners and Pro | the platform's AI | AI → AI providers |
| The course factory, for the platform's topics | the platform's AI | AI → AI providers |
| An organisation's staff and managed learners | the organisation's own AI | in the portal, by the organisation |
| The course factory, for an organisation's topics | the organisation's own AI | in the portal, by the organisation |
| Visitors of the marketing website | the website assistant's own accounts | AI → Website assistant |

What the console does for organisations' AI lives under [Organisations](/organisations), tab **AI and knowledge**: the organisation's **AI budget** (**Tokens per day**, **Euros per day**), its knowledge limits, and the **Review model hosted by the platform**: a vLLM, Ollama or llama.cpp server in the platform's own network that reads the organisation's documents first, set up only for an organisation that ordered it as an additional service. The organisation sees only the model, never its address or key, and switches it on and off itself. The defaults for every organisation are under [Settings](/settings), tab **Defaults**. The Operations handbook explains both.

### Providers, models and tasks

The chain on the page AI providers is: provider → models → task.

1. A **provider** is one account at a vendor, with one key: Anthropic, OpenAI, Mistral AI, Google Gemini, Own server (OpenAI-compatible), Azure AI Speech or ElevenLabs.
2. Each provider holds up to one **model per role**: Reasoning model, Standard model, Fast model, Embeddings model, Speech recognition model, Speech output model, Pronunciation assessment and Speech-to-speech model.
3. Each **task** (an AI function of the portal, such as "Learning companion" or "Video transcripts") gets a list of providers in order. The first serves; the others are backups that step in, in order, when the one before fails. The task takes the provider's model of the role it needs. A text task whose role a provider lacks takes another of its text models (a stand-in): Standard falls back to Reasoning, then Fast; Reasoning to Standard, then Fast; Fast to Standard, then Reasoning.
4. A task without providers of its own does as another task. Every text task does as **Standard (all texts without their own choice)**. Live captions and dictation do as video transcripts, the conversation mode's hearing as dictation, the AI mentor's voice and the voice of lessons as narration, the other assistants' voice as the AI mentor's voice.

Three tasks have nothing to stand in for them, so they are **required**: without "Standard" the AI features are off, without "Embeddings (knowledge search)" knowledge search is off, without "Narration (course studio)" nothing is read aloud. The page marks them in amber while they lack a provider.

**The portal and the course factory keep exactly to what is saved.** Neither picks another provider by itself, not even a cheaper one set for another task. The factory's checks only leave out the provider whose work they check (see [Tasks](/ai#tasks)); when that leaves none, the job stops and names the task to set.

The portal takes a change within a minute; a provider's list of voices within an hour.

### Prices, budgets and the course factory

Prices are entered per model, or taken from the daily [price sync](/ai#model-prices). They do three things:

- **This month's cost** of each provider is worked out from them, call by call. Without prices the cost is unknown.
- **The monthly budget** of a provider counts against that cost. Once a provider has cost its budget in a month, the portal puts it behind the task's other providers until the month ends: it serves only when none of them is left. Its card says **Budget used up**.
- **The course factory** estimates every call from the prices before it makes it, and checks the estimate against the job's cost cap and the course's budget: at the cap the job waits for a person. **Auto-assign** orders the models by these prices too.

So a wrong price misleads twice: the factory's cost caps stop too late, and Auto-assign puts the model first.

:::caution
A cache price is not the input price. Cache prices entered as input prices once made Opus look ten times cheaper than it is. The page warns with "far below the list" when an entered price is below half the list price.
:::

### DeepL, live modes and the website assistant

- **DeepL** is a separate key: the platform's learners translate community posts and conversations with it, and the console translates the platform's own texts with it. Organisations use their own.
- **Live modes** connect the learner's browser straight to a provider, which then sees the person's IP address and hears them as they speak. The portal offers a live mode on the platform's AI only while its legal entry is recorded on the page [Live providers](/ai/live-providers): legal basis, data processing agreement, the basis for a transfer outside the EU/EEA (an adequacy decision, or a safeguard under Art. 46 GDPR such as standard contractual clauses) and the data flows. Avatars (the live tutor and the presenter, LiveAvatar) run only on an organisation's own account; the organisation records their entries in the portal.
- **The website assistant** is the AI on the marketing website. It has its own provider accounts, models and daily budget, kept in the website's own tables: the console writes them there, the website reads them every 30 seconds. See [Website assistant](/ai/website-assistant).

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Global administrator | everything in the area | everything in the area |
| AI | everything in the area | everything in the area |
| Operations | everything in the area | nothing |
| Accounting | only [Organisation quotas](/ai/quotas) | the organisations' AI quotas |
| Auditor | everything in the area | nothing |

Every change is in the console's log ([Console activity](/logs/console)), a key only by its hint.

## AI providers

**Where:** AI → AI providers

The page's title is "AI providers and tasks": the platform's AI providers, each with a model for every kind of work, and which provider does which task. At the top is the switch; below it the tabs **Overview**, **Providers**, **Tasks**, **Speech** and **Use**.



### The switch

**The platform's AI is on**: it serves the learning companion of free learners and Pro, and the course studio. The switch saves as soon as you tick or untick it. Off, none of the platform's AI serves: the AI functions of the platform's own learners and the course factory's platform jobs stop (the portal notices within a minute).

You can only switch it on once a provider is saved for the task "Standard"; until then the switch is greyed out and says "It needs a provider for “Standard” first."

### Overview

**What each task uses now**: one row per task, in three groups (**Text**, **Speech**, **Course studio (takes effect with the course studio)**), from the saved set-up. Nothing needs to be opened; you change it under Providers and Tasks.

- **Task**: the task's name.
- **Provider · model**: the provider and the model that serve the task now. Under it, why:
  - **own choice**: the task has providers of its own;
  - "as Standard", "as video transcripts", "as dictation", "as narration", "as the AI mentor's voice": the task does as another task;
  - "the set-up without the provider whose work it checks": a check of the course factory;
  - **stand-in**: the provider has no model of the role the task needs, so another of its text models serves;
  - "backups: 2": how many providers wait behind the first.
  - A provider whose last check failed is marked **check failed**, one over its budget **budget used up**.
- **Effort** (text tasks only): the level and where it comes from: **task** (set for the task), **model** (the model's setting) or **default** (the platform default, medium). "OpenAI gets high" says what OpenAI is actually sent. **not used** means the provider ignores an effort.
- A task nothing serves says **Nothing set up** on an amber row.
- With the switch off, the overview says "The platform's AI is off: none of this serves now."

Under the table: the course factory asks for low effort itself when it checks claims against sources, researches, and checks translations.

### Effort

How hard a language model thinks: **low**, **medium**, **high**, **extra high** or **max**. Higher costs more and takes longer, and usually gives better answers. Only Anthropic and OpenAI reasoning models use it; OpenAI knows no level above high, so extra high and max go to it as high. Mistral, Gemini and own servers ignore it ("Not used by Mistral AI.").

A call takes the first one that is set: what the course factory asks for itself, the task's own effort, the model's setting, else the platform default (medium).

### Providers



The tab shows **Model prices** (see below) and then one line per provider: its name, its vendor, "Key sk-ant…h7Qa" (the key's start and end, never the key), "serves 4 tasks" (or "No task uses it yet."), "This month: €0 of €0" (or "(no limit)") and a badge: **Working**, **Check failed** or **Budget used up**. A provider whose check failed, or that has no model, starts open. Without any provider the tab says "No providers yet. Add one."

Open a line for:

- the server address (own server, Azure, ElevenLabs with EU residency);
- each model with its role, its effort ("effort: high", "effort: default (medium)", or "Not used by Mistral AI."), its voice ("voice coral"; "voice default", or "voice Paul (default)" for Mistral without a chosen voice), its prices ("in €0 · out €0", "€0 per minute", "€0 per million characters"), its cache prices ("cache read €0 · write €0") and its list-price status (see [Model prices](/ai#model-prices));
- "No model for: …": the roles it could have but has no model for;
- "Tasks: …": the tasks it serves;
- this month's cost, with "This month the portal tries it only after the others." when the budget is used up;
- the last check: "Checked …: it answered." or "Last check failed: …" with the provider's own message.



The buttons:

- **Check again** asks the provider, with one tiny request per model, whether it answers ("Checked."). Use it after a provider's outage, or after you fixed the key or the credit at the provider.
- **Edit** opens the provider's form in a dialog (see [Change a provider](/ai#change-a-provider)).
- **Remove** asks first: "Remove “OpenAI”? These tasks lose it: …" (or "No task uses it."). The provider, its models and its key are gone at once. A task left without providers does as its stand-in task again, or nothing serves it. This can't be undone: you'd add the provider again with its key.

#### Add a provider

1. On the tab **Providers**, click **+ Add provider**. The form "New provider" opens in a dialog.
2. Choose the **Provider** (the vendor).
   - **Own server (OpenAI-compatible)**: enter its **Server address**, its base address such as https://llm.example.com; requests go to …/v1/chat/completions. It must start with https:// and be reachable on the internet.
   - **Azure AI Speech**: enter the Speech resource's region address in **Server address**, e.g. https://westeurope.api.cognitive.microsoft.com, or the resource's own address. Choose a region in the EU.
   - **ElevenLabs**: **Address for data residency in the EU (optional)**. Leave it empty for ElevenLabs' usual address; an Enterprise account with data residency in the EU enters https://api.eu.residency.elevenlabs.io.
3. Enter the **API key**. You find it in the provider's settings, under API keys (that step is in the provider's own dashboard). An own server shows **API key (if the server needs one)**: leave it empty if the server takes requests without a key.
4. Click **Load models** ("Loading models …"). The console asks the vendor for the models this key may use, newest first, and says how many it found ("Models found: 27"). Until then the dialog says "Enter the key, then load the models to choose from."
5. Under **Models**, choose a model for each kind you want to use, at least one. A kind left at "– none –" is not used with this provider. A kind the vendor doesn't have says "Mistral AI offers no such model here."; one the key has none of, "This key has no such models." If the model you want isn't listed, pick **Enter another model …** and type its name as the provider writes it. A server that lists no models gets a text field: enter the name it knows the model by.
6. If you chose a **Speech output model**, choose its **Voice**, the voice speech output reads with. The list shows each voice's languages, its moods and "own voice (from a person's recording)" for ElevenLabs' cloned voices; **Enter another voice …** lets you type a name.
   - OpenAI: empty means OpenAI's default voice, "– default voice (alloy) –".
   - Mistral: empty means "– default voice (Paul, English, neutral) –". Each listener can choose their own voice in their language in the portal; the mood follows the task. Mistral's older models read only the older voices (Paul, Jane, Oliver, Marie; none German); for Heidi and the other voices choose the model voxtral-mini-tts-3-0.
   - Own server, Azure and ElevenLabs: a voice is needed ("– choose a voice –").
7. Under **Effort**, for Anthropic and OpenAI, choose an effort per text model ("Standard model: effort"), or leave "Platform default (medium)". For OpenAI the levels above high say "(OpenAI gets high)".
8. Open **Prices (optional)** and enter what you pay (see [Prices and budget](/ai#prices-and-budget)).
9. Give a **Name** to tell providers apart, e.g. “Mistral EU” (it starts as the vendor's name), and a **Monthly budget in euros (optional)**.
10. Click **Add**. The console checks every chosen model with the provider before anything is stored ("Checking the models …"). When all answered, the provider is stored ("Provider added."), its key sealed with the console's own key; it is never shown again. The new provider serves no task yet: give it tasks on the tab **Tasks**.



:::note
A refused key says "The provider didn't accept this key." and nothing is stored. An error on one model names the role, e.g. "The provider answered with an error. Try again later. (Speech output model: …)".
:::

#### Change a provider

**Edit** opens the dialog "Edit: OpenAI" with the stored models already chosen.



- **New API key (optional)**: leave it empty to keep the stored key. **Load models** then uses the stored key ("Uses the stored key unless you enter a new one.").
- The vendor can't be changed: add a new provider instead.
- Clearing a model shows "Tasks that can no longer use this provider lose it." They do, once you click **Save**.
- Every model that changed is checked with the provider before it is saved ("Saved."); a new key or address checks all the provider's models again. Prices, name and budget alone need no check.

### Model prices

**Model prices**, at the top of the Providers tab, is one line: "last run … · 3 to look at" (or "Not synced yet."), amber while something waits for you. **Sync now** reads the lists at once ("Syncing …"); otherwise the console reads them once a day. Open the line for "Last sync …: 8 of 9 models in the lists, 1 set, 3 to look at." and the exchange rate used ("0 € = 1.1612 $ (…)"). When a list couldn't be read: "Not everything could be read: …".



The console reads two public price lists, OpenRouter's and LiteLLM's, for the platform's text models, and turns their dollar prices into euros at the ECB's daily reference rate.

- **Both lists agree** within the tolerance: that is the list price. With **Set agreed prices automatically** ticked (the default), it is set by itself where the model has no price yet, or still has the one the sync set before.
- **The lists may differ by** (5 % by default, 1 to 50 %): how far apart the two lists may be and still count as agreeing. It saves when you leave the field.
- **Never set by itself** (these wait for you): a price that would fall by more than half; a price only one list has; a price on which the lists differ.
- **A price you entered** (a contract, a discount) is never changed.

Each text model in a provider's card shows its status:

| Status | What it means | What to do |
| --- | --- | --- |
| matches the list | the stored price is the list price | nothing |
| set from the list | the sync set it | nothing |
| differs: apply? | the lists agree on another price than the one stored | **Apply list price**, or keep yours |
| own price | a price you entered that differs from the list | nothing, if it is your contract price |
| far below the list | the entered price is below half the list price | check it: most likely a cache price was entered as the input price |
| one list only | only one list has the model | **Take OpenRouter's** or **Take LiteLLM's**, or enter it yourself |
| the lists differ | the lists disagree | take one list's price, or enter it yourself |
| not in the lists | neither list knows the model (own servers, new models) | enter the price yourself |

The line also shows the list price and its date ("list in €0 · out €0, …"), or each list's price. Taking a price says "List price applied." Every price the sync sets, and every one you take, is in the console's log. Organisations' providers are never touched.

The same lists give the website assistant its list of models (see [Models](/ai/website-assistant#models)).

### Prices and budget

**Prices (optional)**, in the provider's form, feed this month's cost: euros per million tokens for text and embeddings models ("Standard model: input", "Standard model: output"), euros per minute of audio for speech recognition ("Speech recognition model: euros per minute of audio"), euros per million characters for speech output ("Speech output model: euros per million characters"). Left empty, the cost is unknown.

Text models also take two prices for cached input: "Standard model: cached input, read (not the input price)" and "Standard model: cached input, written (not the input price)": what a million tokens cost when the beginning of a prompt comes from the provider's cache, and when it is written to it. Enter them only if the provider lists them. Left empty, a tenth of the input price counts for reading (Gemini a quarter) and 1.25 times for writing Anthropic's cache. The course factory sends the pages a job reads as such a beginning, so later calls read them from the cache.

An entered price far below the price sync's list price shows, in amber, "Far below the model's list price from the price sync (…). Are these its cache prices? The prices are what the course factory records as cost and what its budgets and cost caps count."

**Monthly budget in euros (optional)**: once the provider has cost this much in a calendar month, the portal tries it only after every other provider of the task, until the next month. Empty means no limit. A budget counts only what the stored prices say: without prices it counts nothing.

:::tip
Fill in the prices when you add a provider, and give the course factory's providers a budget.
:::

### Tasks

The tab **Tasks** says which provider does each task. The tasks are in three folded groups: **Text and embeddings**, **Speech** and **Course studio (takes effect with the course studio)**. Each group's line says how many of its tasks are set ("9 of 12 set"). A task counts as set when it has its own provider or does as a task that has one. A group turns amber, opens by itself and says what is missing ("missing: Standard (all texts without their own choice)") when a required task has no provider. Without any provider the tab says "Add a provider first."



Each row has four columns:

- **Task**: the task's name and what it does.
- **Model**: which role it needs ("needs: Fast model"), and for a voice the mood it reads in ("Mood: warm").
- **Provider**: the first provider, then "Backup 1", "Backup 2" … (for the course studio's checks "Other provider 1", "Other provider 2" …, see below). Each choice reads "OpenAI – gpt-5.1", with "(stand-in: Standard model)" when the provider lacks the role, or "no such model" (not selectable). Empty, the first field says what the task does instead ("as Standard", "– none –"), and under it which provider serves it now ("Now: Anthropic – claude-sonnet-4-5").
- **Effort** (text tasks only): "Model's setting (medium)" or a level of its own.

#### Set the providers of a task

1. Open the group and find the task.
2. Choose the first provider in the task's row. It serves the task.
3. Click **+ Backup** to add a backup. Backups step in, in order, when the one before fails, up to 5 providers per task. Move them with ↑ and ↓, take one out with ×. For the course studio's checks the button reads **+ Other provider** (see the rules below).
4. For a text task, choose its **Effort**, or leave "Model's setting (…)".
5. Click **Save** in the bar at the bottom. While something is changed, the bar stays in sight and says "Unsaved changes", and the tab has an amber dot. **Discard** drops your changes.
6. The page says "Saved." The portal serves with it within a minute.

#### The tasks

Text and embeddings (each does as Standard without a provider of its own):

| Task | Needs | What it does |
| --- | --- | --- |
| Standard (all texts without their own choice) | Standard model | every text task that has no provider of its own; required |
| Learning companion | Standard model | answers learners' questions in “Ask AI” |
| Learning companion: memory | Fast model | notes what to remember about each learner and sums up their conversations; only the learner sees them |
| Practice questions | Standard model | writes practice questions for lessons |
| Flashcards | Fast model | makes flashcards from lessons |
| Translating speech | Fast model | puts what someone said back into their portal language; without one, DeepL does it when connected |
| Content check for minors | Fast model | checks each sentence the companion says to people under 18 before it is shown or read aloud |
| Knowledge analysis | Standard model | reads knowledge sources and sums them up |
| Knowledge answers | Standard model | answers questions about an organisation's documents in “Ask AI” and in the Teams and Slack bot; without a provider of its own it does as the learning companion (“as the learning companion”), and only then as Standard |
| Course drafts | Reasoning model | drafts courses from knowledge sources |
| Reply drafts and video scripts | Standard model | drafts replies after live sessions, and video scripts |
| Canvas assistant | Standard model | adds sheets, notes, tables and diagrams to the canvas on request |
| Workplace lab agent | Standard model (the agent asks for standard, fast or reasoning per call) | answers the AI agent in workplace lab sessions, with tool calls, where a course runs on the platform's AI; without a provider of its own it does as Standard; Gemini doesn't answer it yet |
| Embeddings (knowledge search) | Embeddings model | turns texts into vectors for knowledge search; one provider only; required |

Speech:

| Task | Needs | Without a provider of its own |
| --- | --- | --- |
| Video transcripts | Speech recognition model | the server's own speech recognition steps in, if it has one |
| Live captions | Speech recognition model | as video transcripts |
| Dictation in AI fields | Speech recognition model | as video transcripts; it turns what people speak into the AI's input fields (microphone button) into text |
| Conversation mode: hearing | Speech recognition model | as dictation |
| Conversation mode: real-time recognition | Speech recognition model | nothing: it shows the text while people speak (Mistral's real-time recognition) only with a provider of its own |
| Narration (course studio) | Speech output model | nothing is read aloud; it reads the slides of studio courses; one provider only; required |
| AI mentor's voice | Speech output model | as narration; it reads the AI mentor's answers in “Ask AI” |
| Voice of the other assistants | Speech output model | as the AI mentor's voice; the canvas and slide assistants, practice questions, placement questions |
| Voice of lessons (language courses) | Speech output model | as narration; the listening texts of language courses, made once and kept |
| Pronunciation | Pronunciation assessment | the platform only says which words were recognised (Azure AI Speech scores per word and sound) |
| Conversations (live) | Speech-to-speech model | conversations run turn by turn (listening, text model, the companion's voice) |

Course studio (each does as Standard without a provider of its own):

| Task | Needs | What it does |
| --- | --- | --- |
| Course studio: planning | Reasoning model | plans the course and its lessons |
| Course studio: first drafts | Fast model | writes the first texts of the lessons |
| Course studio: review | Reasoning model | critiques the course design; never the provider that planned it |
| Course studio: second review (other provider) | Reasoning model | checks claims with one official source once more; another provider than for "Course studio: review" |
| Course studio: third review (third provider) | Reasoning model | judges, blind, a statement no usable source proves; never the block's writer |
| Course studio: writing blocks | Standard model | writes and repairs the blocks of the topic kits |
| Course studio: checking blocks (other provider) | Reasoning model | reviews the blocks against their sources and for security; never the provider that wrote the block |



Rules the tasks follow:

- **A check is a second opinion, not a backup.** "Course studio: checking blocks (other provider)", "Course studio: review" and "Course studio: third review (third provider)" never take the provider whose work they check, so a check needs at least one provider other than the writer's (or the planner's). With a single provider for everything, the factory can write but not check. That is why these rows say "Other provider 1", "Other provider 2" … and **+ Other provider** instead of backups, and always show under the field which provider checks now. A job that would find no checker stops before it writes anything, with a message that names the task and this page (Admin console → AI → AI providers → Tasks).
- A check of the course factory leaves out the provider whose work it checks: "checking blocks" and "third review" leave out the provider that writes the blocks, "review" the one that plans the course. The row then says "Now: OpenAI – gpt-5.1, leaving out Anthropic, whose work it checks." If that leaves none: "No provider left: the one set is the one whose work it checks. Add another provider here, or the factory stops at this check."
- For "Course studio: third review", how many providers are asked, how many must agree, and whether a web search must not contradict them is set under [Settings](/settings), tab **Course factory**.
- A task's own effort counts only for that task; tasks that do as "Standard" don't take Standard's effort.
- "Standard" needs a provider before anything else can be saved: "Choose a provider for “Standard” first: tasks without their own choice use it."
- Embeddings and Narration take one provider only (no backups), so vectors and a course's voice stay the same.
- With a provider for **Conversations (live)**, every conversation runs on it: "Conversations run live with gpt-realtime (OpenAI); if it fails, turn by turn." That covers the companion's conversation mode, the language partner, practice sessions and placement; minors always talk turn by turn. The live mode also needs its entry under [Live providers](/ai/live-providers).

:::caution
The learners' conversations with the learning companion go through the provider chosen for "Learning companion". Turn off request logging in the account at that provider (in the provider's own dashboard). No one can read the conversations in the portal.
:::

#### Auto-assign

**Auto-assign** is a folded line under the groups. It fills every text task in one go from the providers' models of the kind each task needs, by the prices entered: the first choice and the others as backups. Choose how, then click **Fill in**:

- **Cheapest**: the cheapest model of the kind first, the dearer ones as backups.
- **Best result**: the model expected to do best first, regardless of price: within a kind, the dearer model (until there are quality measures).
- **Balanced** (the default): the model in the middle of the price order first: neither the cheapest nor the dearest.



It fills a draft only: "Filled in by “Balanced”: 14 task(s) changed. Not saved yet: check and save." If no provider has a model a task needs: "No provider has a model for: …". Speech tasks stay as they are, and a check of the course factory never gets the provider whose work it checks. Check the draft, change what you like, and click **Save**.

#### Time limits of streamed answers

Answers of the companion and knowledge answers are streamed: the person sees them word by word. **Time limits of streamed answers** is a folded line under the three groups of tasks. Its line says the limits in force ("services 120 s / 180 s · own servers 180 s / 60 s"). It sets how long a model may stay silent, per kind of server:

| Kind of server | Until the first sign | Longest pause |
| --- | --- | --- |
| **Vendors' services** (Anthropic, OpenAI, Google Gemini, Mistral) | default 120 s | default 180 s |
| **Own servers** (OpenAI-compatible servers such as vLLM or Ollama) | default 180 s | default 60 s |

- **Until the first sign**: how long after the question the model must send its first sign of output.
- **Longest pause**: how long it may then stay silent between two signs.

A model that stays silent longer is given up. If it showed no text yet, the task's next provider (its backup) answers; the tab **Use** then shows the backup's model for the task. If it showed text already, no other provider steps in: the answer ends, nothing of it is kept, and the person reads "The AI stopped answering before its answer was complete. Please send your question again." with the question back in the input.

To change them:

1. Open **Time limits of streamed answers** on the tab **Tasks**.
2. Enter whole seconds from 10 to 900. Under each field the default is shown.
3. Click **Save**. The page says "Saved. The portal takes it within a minute." **Discard** drops your change.

Keep the pause of the vendors' services long: a model that thinks sends nothing the portal sees while it thinks, so a short pause cuts off good answers. An own server needs time before its first token (it reads the whole question and its passages first), but once it runs it sends token by token, so its pause can be short. Who has the role AI may change the limits; operations and auditors see them.

### Speech

**Languages the assistants speak**: per portal language (English, German, French, Spanish, Italian, Estonian), which vendors read it aloud. The assistants speak with each person in their portal language when one of the providers that read the companion's answers aloud reads it; in the other languages (shown as "English", in amber) they speak English. Estonian is read only by OpenAI, Azure and ElevenLabs, not by Mistral. Without speech output, or with the platform's AI off: "No speech output is set up, or the platform's AI is off: the assistants write with everyone in their portal language and read nothing aloud."



### Use

**Use per provider and model**: what each provider (one key) did over the **Period** chosen (**7 days**, **30 days** or **90 days**), per model and task. The days are the platform's: today and the days before it, from midnight in its zone (Europe/Paris unless set otherwise), and the line above the table names the first day and the zone. **Refresh** loads it again. A call on which every model of a task failed used nothing and is not here: see [AI outages](/logs/ai-outages).

| Column | What it shows |
| --- | --- |
| **Provider** | the provider's name |
| **Model** | the model that really answered (a backup, if the first failed) |
| **Task** | the task, or "no task" |
| **Calls** | how many calls |
| **Amount** | "1,900 in / 420 out (tokens)", "12 min of audio" or "700 characters read aloud" |
| **Cost** | from the stored prices |
| **Last** | the last call |



Use it to see which model really took a task, for example the live conversations. With nothing used: "No provider did anything in this period."

**Fallbacks**, below it: how often one of the platform's models was given up and the next model of the task answered, over the same **Period**, counted from midnight in the platform's time. A line above the table says how many of the period's calls were answered only after a fallback. **Refresh fallbacks** loads it again. It shows only the platform's own providers, never an organisation's own; and only the reason, nothing of what was asked or answered.

| Column | What it shows |
| --- | --- |
| **Provider** | the provider of the model given up |
| **Model given up** | the model that failed or stayed silent; another one answered |
| **Reason** | why, e.g. "the answer stopped for too long", "the provider answered with HTTP 529", "no credit left at the provider", "paused after an earlier failure" (hover for the code) |
| **Times** | how often, in the period |
| **Last** | the last time |

What to do with it: many "the answer stopped for too long" for a model that works otherwise mean the time limits for streamed answers are too short for it (raise **Longest pause** under **Time limits of streamed answers** on the tab **Tasks**); "no credit left" or HTTP 401/403 point to the provider's account or key; HTTP 429, 503 or 529 to a provider that is busy. A call where every model failed is not counted here: it has no usage. With nothing given up: "No model was given up in this period."

### When a provider or task doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| The switch is greyed out: "It needs a provider for “Standard” first." | no saved provider for Standard | set one on the tab Tasks and save |
| "Add a provider with a language model for “Standard” first." | the switch or a save needs Standard | as above |
| "Choose a model for this provider first." or "Choose at least one model." | no model chosen | choose one before **Add** |
| "Choose a voice for the speech output model." | own server, Azure or ElevenLabs without a voice | choose or type the voice |
| "This voice needs a newer speech model." | a newer Mistral voice with an older model | choose voxtral-mini-tts-3-0 |
| "The provider didn't accept this key." | wrong or revoked key | create a key at the provider and enter it |
| "The provider answered with an error. Try again later." (with the role) | the vendor refused a model or was down | check the model's name and the account's credit at the provider; try again |
| "The server's address must start with https://.", "… isn't valid …", "… could not be resolved." or "The server must be reachable on the internet." | the address of an own server or of Azure | give its base address only, https, reachable from the internet |
| "This provider ignores an effort: only Anthropic and OpenAI take one." | an effort for another vendor | leave it at the default |
| "The console can't seal secrets: its CONSOLE_KMS_KEY is missing." | the console's own key isn't configured | set it on the console's server (install guide) |
| Badge **Check failed**, "Last check failed: …" | the provider stopped answering | read the message, fix the key or credit at the provider, **Check again** |
| Badge **Budget used up** | this month's cost reached the budget | raise the budget, or wait for the next month |
| A row **Nothing set up** | the task has no provider and no stand-in | give it a provider |
| "No provider left: …" on a course studio check | only the checked provider is set | add another provider to the check |
| "The price lists couldn't be read. Try again later." | OpenRouter or LiteLLM unreachable | try again later; the prices stay as they are |
| "A price sync is running already. …" | one sync at a time | wait; its result shows when it is done |
| People get "The AI stopped answering before its answer was complete." | a model stayed silent past its limit after its first text | check the provider (an own server's load); if good answers are cut off, raise **Longest pause** under **Time limits of streamed answers** |

## Organisation quotas

**Where:** AI → Organisation quotas



"Each organisation's daily AI quota: tokens and, if set, euros a day, and what it used today and in the last 30 days. AI and accounting set it; accounting sees nothing else of the AI area. The same quota is on the organisation's AI tab." The line under the title gives the platform's default: "Without a quota of its own: … tokens a day" (set under [Settings](/settings) → **Defaults**).

Each organisation is one line: its name, its address name, the quota ("… tokens · … a day", or "… (the platform's default)" and "no euro limit") and "… today · … in 30 days" (today in the organisation's own time zone, as its quota counts it). **Find an organisation** narrows the list; "No organisations yet." while there are none.



Accounting sees AI → **Organisation quotas** as the only page of the AI area.

To change a quota, click **Change AI budget** on its line: **Tokens per day** (empty: the platform's default) and **Euros per day** (empty: no euro limit), then **Save**. The portal applies it at once; the organisation's audit trail and the console's log keep the change. Operations and auditors read the list: "You can read the quotas; AI and accounting change them."

## DeepL

**Where:** AI → DeepL

The platform's DeepL key. The platform's own learners translate community posts and conversations with it (organisations use their own key), and the console translates the platform's own texts with it: legal texts, providers' purposes, the mascot's texts (Operations → Mascot) and the website assistant's memory. The portal reads the key for every translation, so a change applies at once.



The page says "A key is stored: …" with a short hint of it and "Changed …", or "No key yet: the platform's learners can't translate."

To store or replace the key:

1. Get the key in your DeepL account (that step is on DeepL's website).
2. Enter it in **DeepL API key**. Free keys end in “:fx”.
3. Click **Check and save**. The console checks the key with DeepL before it is stored; it is never shown again. A stored key is replaced.

**Remove key** asks first: "Remove the platform's DeepL key? Its learners can't translate until a new one is stored." It takes effect at once.

| What you see | Why | What to do |
| --- | --- | --- |
| "The provider didn't accept this key." | DeepL refused it | copy the key again from DeepL |
| "The platform has no DeepL key yet (AI → DeepL)." on another page | no key stored here | store one |
| "DeepL didn't answer. Try again later." | DeepL unreachable | try again later |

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
