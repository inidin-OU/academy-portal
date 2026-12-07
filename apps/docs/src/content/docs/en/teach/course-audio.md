---
title: "Audio version of a course"
sidebar:
  order: 41
---

**Where:** a course's page → fold “Audio version for learners” (trainers and administrators)

An audio version lets your learners learn a course without a screen: each reading lesson becomes an episode they hear in the portal (later also in the learning app, with the screen locked and offline; the app is in development and isn't available in the beta yet). It is made with your organisation's own AI and costs no points: your speech provider reads it, and for a script your language model writes it.

## Before you start

Under **Administration → Integrations → AI → Providers & tasks**, your organisation needs a provider with a speech output model and a voice (for example Mistral, OpenAI, Azure AI Speech or ElevenLabs). The task **Lesson audio** follows **Narration** unless you give it a provider of its own. A conversation of two voices takes the provider's voice and a second one of the same language from its list; with ElevenLabs it is read as one conversation.

## Making it

1. Open the fold **Audio version for learners** on the course's page.
2. Click **Make it** next to the version: **Audio version** (a script for listening, one voice, with review questions), **Conversation of two voices**, or **Read aloud** (the lessons as they stand).
3. It is made in the background; the line shows **being made**, then **ready**. With **failed**, the reason stands beside it (for example no voice set up); fix it and click **Make it** again.

Your learners see it under **Listen** on the course's page once it is ready; people enrolled in the course and your trainers may listen.

:::tip
- A script for listening may say only what the lesson says: a second model checks every script against its lesson. A script that fails twice is replaced by the lesson read as it stands.
- The voices are AI voices: each version starts with a spoken notice, and its files carry Content Credentials.
- Learners download the episodes only when the course may be downloaded (course settings).
- Each episode is made once for its text and voice: lessons you share between courses cost once.
:::
