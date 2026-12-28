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
