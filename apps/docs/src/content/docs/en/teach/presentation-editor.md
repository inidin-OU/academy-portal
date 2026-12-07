---
title: "Presentation editor"
sidebar:
  order: 11
---

**Where:** Menu → Teach → Presentations → a canvas presentation → **Open**

The editor is a large canvas (**Presentation canvas**) on which your slides lie. You move around it, place slides and their content, and set the order in which they are shown. Everything is saved as you go: the toolbar says **Saved**, “Saving…”, or “Not saved yet; it will try again with the next change.”

## Find your way around

- **Move around:** drag empty space; zoom with the mouse wheel or two fingers.
- **Zoom in**, **Zoom out** and **Show all** (the buttons on the canvas): **Show all** fits every slide into the window.
- **Full screen** / **Leave full screen** (toolbar): the editor fills the screen.
- **Hide side panel** / **Show side panel** (toolbar): more room for the canvas.
- **Select:** a click on a slide takes the whole slide (drag it to move it with everything on it); a click on an item takes the item. Drag it, its corner (size) or its round handle (turn). **Delete** removes it, Ctrl+Z undoes.
- **Paste** pictures, videos and sounds with Ctrl+V, or drop files on the canvas.

### Edit one slide

Double-click a slide to work on it alone. The top shows **Editing slide:** with its title. Click and drag its content, double-click a text to write in it, a placeholder to fill it. **Back to all slides (Esc)**, a click beside the slide or Esc takes you back.

## The toolbar

| Button | What it does |
|---|---|
| **New slide** | Adds a slide with a layout (see “Layouts” below); **Colour** gives it another background |
| **Design** | Puts all slides under a slide design, or **No design**. Slides without a role become title or content slides (see [Presentations](/en/teach/presentations/#slide-designs)) |
| **Text** | Draws a text box: drag on the canvas, or click to place one |
| **Table** | Inserts a table (see “Tables”) |
| **Picture** | Inserts a picture from your computer |
| **Video/sound** | Opens **Insert a video or sound** (see “Videos and sounds”) |
| **Shapes** | **Rectangle**, **Ellipse** or **Line** |
| **Diagram** / **Whiteboard** | Opens **Insert a diagram** or **Insert a whiteboard** (see “Whiteboards and diagrams”) |
| **Avatar** | Sets up the live AI presenter (see [AI presenter](/en/teach/presentation-presenter/)) |
| **Duplicate** | Copies the selected item or slide |
| **Bring forward** / **Send backward** | Puts the selected item in front of or behind others |
| **Delete** | Removes the selection |
| **Present** | Shows the presentation as viewers see it; **Back** returns to the editor |

## Layouts

**New slide** offers ready layouts. Each has placeholders you fill by clicking them; empty placeholders are invisible while presenting.

| Layout | Holds |
|---|---|
| **Title slide** | A title and a subtitle |
| **Title and content** | A title and a text |
| **Section header** | A heading that opens a new part |
| **Two content** | A title and two texts side by side |
| **Comparison** | Two columns, each with a heading and text |
| **Title only** | Just a title; place the rest yourself |
| **Content with caption** | A text with a caption beside it |
| **Picture with caption** | A picture with a caption |
| **Title and picture** | A title over a picture |
| **Two pictures** | A title and two pictures |
| **Picture and text** | A picture beside a text |
| **Full-slide picture** | A picture that fills the slide |
| **Title and video** | A title over a video |
| **Quote** | A large quote |
| **Blank** | An empty slide |

The placeholders say what goes in: **Add a title**, **Add a subtitle**, **Add text**, **Add a caption**, **Add a picture**, **Add a video or sound**. For a picture or video placeholder, choose a file or drop it on it.

## The side panel

### Selected item

Select something on the canvas; the part **Selected item** shows what you can change:

- **A slide (frame):** its **Frame title** (shown in the path and the overview), **Background**, **Speaker notes** (only for you while presenting) and the **Presenter's script** (what the AI presenter says; viewers may see it). **Fill**: **Standard (light grey)**, a colour or **No fill**. **Add to path** puts it into the order of slides (see “Path”).
- **A text:** **Edit text** (or double-click it, or press Enter) opens the formatting bar; **Text (Markdown)** shows the text as Markdown. **Font size**, **Alignment** (left, centre, right), **Colour**.
- **A shape:** **Shape** (rectangle or circle), **Fill** or **No fill**, **Line colour**. A line has **Other diagonal**, which flips it.
- **A picture:** **Fills its box (cropped)** fills its frame and cuts off what is over; off, the whole picture shows.
- **Any item:** **Rotation (°)**.
- **A click while presenting goes to:** a slide that a click on this item jumps to, or **Nowhere (next step)**.
- **Connected slides:** **Connect with slide…** links this slide to another, for example for a mind map; **Remove connection** undoes it.

### What happens at a click

Under **Action while presenting**, choose when an item of a slide shows:

- **Appears:** **With the slide**, or at a click (“At click 2”). **Appear at the next click** gives it the next free click.
- **Disappears:** **Never**, or at a click.
- **Effect:** **Fade in**, **Rise** or **Zoom in**.
- **Line by line** (texts and lists): each click brings the next line or bullet point.

**Clicks on this slide** lists what appears or disappears at which click. An item that isn't on a slide has no clicks: drag it onto one first.

### Path

**Path** is the order in which the slides are shown. **Add to path** (on a selected slide) puts a slide in; **Earlier** and **Later** move it; **Remove from path** takes it out; **Visit this frame again at the end** shows it once more at the close (good for an overview slide).

### What it has

**What it has** (**Features of this presentation**) shows what the presentation contains: narration, **AI presenter (live)**, presenter's script, speaker notes, the presenter's place, films and sounds, click animations, whiteboards and diagrams, AI marks, slide design, avatar videos. **On this slide** shows the same for the selected slide.

- **Play while presenting:** plays the narration (made by the course factory) during the presentation; off, it is muted.
- **Remove narration:** removes it from every slide. Only the course factory can make it again.
- **Remove this slide's narration:** only for the selected slide.

### AI assistant

The tab **AI assistant** beside **Selected item** works on your slides with your organisation's AI. Its header shows what it can do:

- **Text & research:** facts and texts, with your organisation's language model.
- **Pictures:** made by your organisation's picture generator.
- **Web search:** not available yet; facts come from the language model's knowledge.

Each is marked “Not connected by your organisation.” when it isn't set up (Manage → Integrations → AI).

1. Select a slide: the assistant says “About: slide 3”, or **No slide chosen**.
2. Under **Assistant mode**, choose **Ask a question or research** for an answer in the chat. Type your question in **What should the assistant do?** and select **Send**. While it works, the panel shows “The assistant is thinking…”.
3. Choose **Suggest changes** to request an edit, for example “Turn those facts into five bullet points on slide 3”. Read the proposed text and check the destination shown on each card. **Apply change** applies that card to the deck. A confirmation such as “Text put on slide 3” appears after the edit.
4. For a picture, review the proposed description before selecting **Generate with the organisation’s image provider**. When the preview appears, select the destination slide and choose **Insert** to place the picture. **Picture made** records generation and **On the slide** confirms placement.

Slides the assistant made or changed carry “Made with AI” or “Edited with AI”.

## Text formatting

Double-click a text (or **Edit text**). The bar **Text formatting** offers **Bold**, **Italic**, **Underline**, **Strikethrough**, headings, **Normal text**, **Bullet list** and **Numbered list**. **Done** closes it.

## Tables

**Table** in the toolbar inserts one. Double-click it (or **Edit cells**) to type: Tab goes to the next cell, Esc ends. In the side panel:

- **Rows** and **Columns**;
- **First row as headings**;
- **Shade every other row**;
- **Accent colour** for the headings and shading;
- **Show row by row:** the rows below the headings come one click after another.

## Videos and sounds

**Video/sound** opens **Insert a video or sound**:

- a recording from the Studio;
- **Upload a file…**: a new video goes into the Studio; a sound (MP3, M4A, OGG, WAV, up to 50 MB) stays with the slide;
- **Insert a link (YouTube, Vimeo)**: paste the link and **Insert**. Nothing is downloaded; viewers load the provider's player only after a click on its placeholder.

When you upload a video, the window **Upload a video** asks what should happen to it:

- **Just show it:** only converted for playing, ready sooner. Right for clips that are only shown.
- **With transcript:** speech recognition as well (captions, search, knowledge for the AI mentor). Takes longer.

**Upload** starts it; the steps show (Uploading, **Converting**, **Transcribing**, Ready). **Close (keeps going)** closes the window while it goes on in the background; stay on the page until the upload is done.

On the slide, a video or sound has **Play**, **Pause**, **Repeat** and “Starts once the slide (and its click) is reached”.

## Whiteboards and diagrams

**Whiteboard** and **Diagram** in the toolbar open **Insert a whiteboard** or **Insert a diagram**: choose one you made under Whiteboards or Diagrams. The slide shows a picture of it.

- **Edit whiteboard:** edit it right here; the picture is taken again afterwards.
- **Open in the diagram editor:** change the diagram there, then **Update picture** on the slide.

## Presenting

**Present** shows the presentation. **Next** and **Back** go through the path and its clicks (“Click 2 of 4”); **Overview** shows all slides; **Notes** shows your speaker notes; **Full screen** fills the screen. With an AI presenter set up, “Present with the AI avatar” lets it present (see [AI presenter](/en/teach/presentation-presenter/)).
