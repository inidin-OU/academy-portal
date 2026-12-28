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

[AI providers](ai.ai-providers.section.md)

[Live providers](ai.live-providers.section.md)
