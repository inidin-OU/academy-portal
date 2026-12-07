# Voice: what is spoken, where the sound goes, and how a person learns that an AI speaks

Written for ADR 0321. It covers every way the portal's AI is heard, and for each: who makes the sound, whether the portal ever holds it, what is kept, and how the person is told that an AI speaks. The last table lists what is **not proven yet** on the providers' side.

## The ways the AI is heard

| Way | Who makes the sound | Path of the sound | Kept by the portal | How the person is told |
|---|---|---|---|---|
| Live conversation with the companion or a language partner (speech to speech) | The speech-to-speech model of the AI connection set for the task `voice.agent` (today: OpenAI Realtime) | Browser ↔ the installation's relay node ↔ provider (WebSocket, ADR 0334). The API mints a short-lived secret and seals it to the relay node; the browser never connects to the provider, which sees the relay server's address, not the person's. The relay passes the sound through and keeps none of it. | The words of each exchange as text, sealed under the person's own key, the person's and the AI's apart. No sound. Minutes used. | Spoken: the AI's first words are the notice sentence. Visible: the AI label stays on screen for the whole conversation. |
| Conversation turn by turn (the person speaks, the answer is read aloud sentence by sentence) | The text model writes, the speech model of the task `speech.companion` reads | Person's speech → API → recognition provider; answer text → API → speech provider → API → browser | The exchange as text, as above. No sound: sentences are played and dropped. | Spoken: the first answer of a spoken conversation opens with the notice sentence. Visible: the AI label. |
| Live tutor of a course (avatar) | The speech-to-speech model of the task `voice.agent` (today: OpenAI Realtime); LiveAvatar (HeyGen) only moves the avatar's lips to it | Microphone: browser → relay node → OpenAI. Voice: OpenAI → relay node → LiveAvatar (LITE mode) → the installation's LiveKit room → browser (ADR 0335). LiveAvatar hears nobody and gets no course material; no provider sees the person's address. | Minutes used. No sound, no picture, no transcript (the text of what was said is shown, not kept). | Spoken: the relay has the model say the opening first, word for word: "I'm an AI tutor, not a person". Visible: the AI label on the tutor. |
| Presenter of a presentation (avatar) | As the live tutor | As the live tutor; the relay has each slide's script said word for word when the browser names the slide | As the live tutor | Spoken: the opening text says "I'm an AI presenter, not a person". Visible: the AI label. |
| Reading aloud, the companion's spoken answers, voice samples | The speech model of the task | Text → API → speech provider → API → browser, as one file | Nothing (`cache-control: no-store`) | The file carries Content Credentials (ADR 0317). Visible: it reads a text the page shows as the AI's. |
| Lesson audio, course narration | The speech model of the task | Text → API → speech provider → API → store | The file | The file carries Content Credentials (ADR 0295, 0317). Visible: the AI mark on the item. |
| Avatar videos (Studio, course videos) | HeyGen or Synthesia | Provider → API → store | The file, and its stream | The stored file carries Content Credentials; the player shows the AI mark. |

## The notice sentence

Said once per spoken conversation, in the person's own language, also where the conversation itself is in another language (a language course): "Hello, I am an AI learning assistant, not a person." The wording per language is in `apps/api/src/ai/spoken-notice.ts`. For a language the portal has no wording in, the model is told to say the English sentence in that language.

The server sets it, never the browser: it goes into the session's instructions (speech to speech) or the turn's instructions (turn by turn), and the avatar's opening text is the provider's own first utterance. A conversation counts as going on for 40 minutes after its last voice turn or session start; within that time a follow-on session opens without the sentence.

What the portal cannot do: check that the sentence was spoken. Speech to speech runs through the installation's relay, which passes the sound on without listening to it or keeping it. The sentence is in the instructions the provider's model follows; the visible label does not depend on it.

## Why live sound carries no Content Credentials

Content Credentials are a signature on a file. A live stream is not a file, the relay only passes it on, and nothing of it is stored on the portal's side. The AI Act's marking duty (Art. 50 (2)) is met there by what is technically feasible: the spoken notice, the visible label, and the fact that the portal keeps no recording that could travel on unmarked. Every sound the portal does hand out as a file is signed.

This reasoning holds only as far as the **provider** keeps no recording either, or keeps one only for a short time and for its own safety checks. That is the open part:

## Not proven yet (to settle before this is stated to anyone outside)

| Provider and use | What to know | Where to look | State |
|---|---|---|---|
| OpenAI Realtime (speech to speech) | Whether audio and transcripts of a session are stored, for how long, and whether zero data retention or EU residency can be set for the account | OpenAI's API data controls page; the data processing addendum of the account | Open. Not checked against the account the platform uses. |
| OpenAI, Mistral, Azure and others for recognition and speech in turn-by-turn conversations | Retention of submitted audio and text | Each provider's API data policy and DPA | Open |
| LiveAvatar / HeyGen (live tutor, presenter) | Whether the person's microphone sound, the avatar's stream and a transcript are stored, for how long, and where | HeyGen's privacy and API terms; the DPA | Open. Nothing official found. |
| All of the above | Whether the provider adds a watermark or mark of its own to generated speech | Provider documentation | OpenAI states a watermark on generated speech; others unknown |

Organisations that connect their own AI providers set these terms with their provider themselves; the table is about the platform's own connections.

## In exports

A person's export of their data lists their conversations with the companion. Each message says who wrote it (`writtenBy`: `you`, or `AI (generated)`), spoken exchanges included: they are kept as text.
