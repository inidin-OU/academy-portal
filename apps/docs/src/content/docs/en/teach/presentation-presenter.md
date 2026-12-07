---
title: "AI presenter"
sidebar:
  order: 12
---

**Where:** Presentation editor → toolbar **Avatar**

A talking AI avatar presents your slides live: on each slide it says the **Presenter's script**, and in between viewers can ask it questions. It answers from the slides, never from your speaker notes. Its picture always carries the mark “AI avatar”.

## What is needed

- **LiveAvatar** connected for your organisation (Manage → Integrations → AI). Without it, the window says “To use a presenter, an administrator first connects LiveAvatar…” with **Open Integrations**.
- A **speech-to-speech model** of your organisation (Manage → AI): it is the voice that speaks and answers.
- The approvals of LiveAvatar and OpenAI for live use (Integrations → AI → Approval of the live providers).
- The platform's video room and relay. Until they are set up, the presenter's controls say so.

How it works and what goes where: [Studio: AI avatars → Live avatars](/en/teach/avatars/#live-avatars).

## Set up a presenter

1. In the editor, click **Avatar** in the toolbar (or **Set up a presenter** under “What it has”). The window **Presenter (AI avatar)** opens.
2. **Avatar:** pick one. **Own avatars only** shows only your organisation's own avatars (of real people only with their recorded consent); **More avatars** loads further ones.
3. **Voice:** the avatar speaks with the voice of your organisation's speech-to-speech AI; LiveAvatar only shows the avatar.
4. **Language** of the presentation.
5. **Minutes per session** and **Minutes per person and day:** limits per viewer. Sessions use your organisation's LiveAvatar credits and its speech-to-speech AI by the minute.
6. **Go on by itself:** after a slide's script is said, its remaining clicks show and the next slide follows. Slides without a script wait for the viewer.
7. **Viewers may ask questions:** by holding a button to talk (the microphone only listens while it is held) or by typing.
8. **Place it on every slide:** puts the presenter's place (where its live picture shows) on each slide. Otherwise place it yourself on the slides you want.
9. Click **Use this presenter**. The toolbar then shows “Presenter: *name*”; **Presenter settings** opens the window again, **Remove presenter** takes it off.

## The script and the place on a slide

- **Presenter's script** (side panel of a selected slide): what the avatar says on this slide, word for word. Unlike the speaker notes, viewers may see it. **Take the speaker notes** copies the notes in as a start.
- **The presenter's place:** a box on the slide where its live picture shows. Move and size it like a picture; its shape is a circle or a **Rounded rectangle**.

## Presenting with it

1. **Present**, then **Present with the AI avatar**. “Connecting the presenter…” shows while it starts; the time left today is shown.
2. The avatar greets, then presents: **About to speak…**, **Presenting this slide**.
3. To ask: hold **Hold to ask** and speak (“Listening… let go to ask”), or use **Or type a question** and **Ask**. The avatar shows **Answering your question**.
4. **Go on with the presentation** returns to the slides after a question. **End** stops the presenter.

“Today's minutes with the presenter are used up.” means the viewer reached **Minutes per person and day**.
