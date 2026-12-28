---
title: "Adding an item (lesson)"
sidebar:
  order: 5
---

**Where:** Course editor → Content → “+ Add item”





“+ Add item” in a section opens a window. It adapts to the type you choose; type, title and topics are always there, and minutes for every type but video. “Add item” saves it. Clicking an existing item opens it in the same kind of window, with “Save”.

## Fields and buttons

- **Type:** Video, reading, quiz, coding exercise, presentation, whiteboard, diagram, package (SCORM), instructor-led session, assignment, policy or external learning content. It can't be changed once the item is added.
- **Title:** Name of the lesson, e.g. “Washing hands properly”.
- **Minutes:** Rough length; adds up to the course length. Videos take their length from the video.
- **Topics:** Keywords like “first-aid.emergency-call”; **Suggested topics** offers those the course uses already. The Academy uses them to see who masters what and to suggest the learning path.
- **Lesson picture (reading):** a picture of the reading's own, shown in the course's design. **Choose a picture** picks one and opens the same window as a picture in the text (description required, or only decoration); then **Where the picture stands**: **Above the text**, or **Beside the text** (on a wide screen; on a phone it stands above). **Replace picture** takes another, **Remove picture** takes it away (the uploaded file stays with the course's pictures).
- **Text (reading):** The lesson's text, formatted with the toolbar above the field (see [Formatting text](#formatting-text)). Pictures show only when they are uploaded to the academy (see [Pictures in the text](#pictures-in-the-text)); a picture from another website shows as a link.
- **Faces of the AI's figure in the text:** Write `:mascot-` and a face's name between colons, e.g. `:mascot-sad:`, and the lesson shows the figure with that face, with a text for screen readers. Use it to illustrate, for example feelings in a language dialogue, never to press learners. Every face's name, where it works and the rules: [The mascot in your lessons and tools](/en/teach/mascot-for-trainers/).
- **Questions (quiz):** Per question its type, its text and an explanation learners see after answering. The types:
  - **Multiple choice:** **Answers (tick the correct ones)**, several allowed.
  - **True or false.**
  - **Match pairs** and **Put in order.**
  - A typed answer: **Accepted answers**, separated with `;` (case and spacing don't matter). A number: the right value and its **Tolerance** (how far an answer may be off; 0: exactly).
  - **Listen and choose:** learners hear a text and choose. **Say it after me:** **What to say** (and **What is heard** or, for a dictation, **What is dictated**).
  - **Role play:** a spoken conversation with the AI: **The AI plays** (its part), **The learner wants to** (the learner's goal) and **Useful phrases** (**Separated by semicolons**).
  - In a question's text, `**bold**`, `*italic*` and `` `code` `` show as such.
  - **Shown with the question:** **Nothing**, **A picture** of the course (described as a picture in the text; **Other picture** takes another), **Code** (the **Language**, e.g. `python`, and the **Code example**, shown highlighted in the course's code colours) or **A diagram** of Teach → Diagrams (**Choose a diagram**; learners see it in the quiz, the organisation's own diagrams only).
  - Multiple choice, true or false and listening answers can have a picture: the picture button next to an answer (**Picture for answer 1** …) adds one, a click on the small picture removes it (**Remove the picture of answer 1**). Answers with pictures stand as tiles.
  - Learners see the answers in the course's design: as cards, as tiles side by side or as a tight list (set in the design's **Pages** part).
- **Time limit (minutes):** optional, for the whole quiz.
- **Questions from banks:** **Also draw questions from** a question bank, with the number of **Questions to draw**: every attempt gets a different set.
- **Pass mark (%):** How many answers must be right to pass (default 70).
- **Coding exercise:** Programming language (Python, JavaScript, Go, Java, PowerShell, PHP or COBOL), instructions, **Code to start with** and hidden tests that check the solution automatically: input/output tests in every language (**Add an input/output test**: a **Name of the check**, the **Input (stdin)** and the expected output), and unit tests in Python and JavaScript. Every run is sealed off without network; learners can give their program input when they try it.
- **Instructor-led session:** format, venue, minimum attendance and the dates learners choose from; the instructor confirms attendance afterwards (see [Attendance](/en/teach/live-attendance/)).
- **External learning content:** a **Learning tool** connected with LTI 1.3 (**Manage LTI tools**: register one with its **OIDC login initiation URL**, redirect addresses and public keys; **Replace public keys**, **Disable tool** / **Enable tool**), its **Registered target URL**, the **Required score (%)** and optional **Custom parameters (JSON)**; **Save link**. Learners **Prepare launch**, **Open learning tool** and come back; **Refresh progress** reads the result. Or a package (cmi5, xAPI, H5P): choose the **Content format**, **Import package**; learners **Start or resume** it.
- **Presentation:** Choose a presentation from the Studio, or make one: **New presentation in the course design** makes a presentation named after the lesson, with a title slide and three content slides in the course's design (“New presentation” while the lesson has no title), and chooses it for the lesson; **Open it to fill in** opens it in the Studio's editor.
- **Whiteboard:** Choose a board from Teach → Whiteboard. Learners see it as it is now and can't change it.
- **Diagram:** Choose a diagram from Teach → Diagrams. Learners see it as it is now, with its nodes' info and files, and can't change it.
- **Video:** Choose a recording from the Studio, or add the item and upload the video afterwards (see [Course content](/en/teach/course-content/#the-lessons-video-part)).
- **Assignment:** the task and an optional **Rubric (optional)**: **Add criterion** per criterion with its points. **Highest points** and **Points to pass** (empty: the trainer decides).
- **Policy:** the **Policy text** (Markdown) and the **Statement to confirm** people tick (by default “I have read and understood this policy and will follow it.”).

## Formatting text

The reading's **Text**, a coding exercise's **Instructions**, an assignment's **Task** and the **Policy text** have a **Formatting** toolbar above the field. A button formats the selected words or lines, or the line the cursor is in; pressing it again takes the format away. Every button shows its shortcut when you point at it (on a Mac ⌘ instead of Ctrl).

| Button | Shortcut | What it does |
| --- | --- | --- |
| **Heading** (H2) | Ctrl+Shift+2 | Makes the line a heading. |
| **Subheading** (H3) | Ctrl+Shift+3 | Makes the line a smaller heading inside a section. |
| **Bold** | Ctrl+B | Bold words. |
| **Italic** | Ctrl+I | Italic words. |
| **Bulleted list** | Ctrl+Shift+8 | Each selected line becomes an item. |
| **Numbered list** | Ctrl+Shift+7 | Each selected line becomes a numbered item. |
| **Quote** | Ctrl+Shift+9 | Shows the lines as a quote. |
| **Code** | Ctrl+E | Code or a technical name inside a sentence. |
| **Code block** | – | Lines of code on their own, kept exactly as written. |
| **Link** | Ctrl+K | Asks for the address and links the selected words. Only addresses starting with `https://`, `http://` or `mailto:` can be linked. |
| **Picture** | – | Uploads a picture where the cursor is (in a reading's text); see [Pictures in the text](#pictures-in-the-text). |
| **Table** | – | Adds a table with two columns; add rows and columns by writing more lines like it. |
| **Preview** | – | Shows the text exactly as learners will see it, in a reading in the course's design with its lesson picture; press it again to write on. |

- **Keyboard:** Tab moves from the toolbar to the field and on; in the toolbar the arrow keys, Home and End move between the buttons. Enter at the end of a list item starts the next item; Enter on an empty item ends the list. Ctrl+Z takes a change back, also one made with a button.
- **What is stored:** the text stays Markdown, as before: `**bold**`, `*italic*`, `## heading`, `- item`, `> quote`, `[words](https://…)`. You can also type these signs yourself. Texts written before keep their look. Read aloud, search, translation and the AI work on the words without the signs.
- **Safe for learners:** what learners see never runs code: written HTML shows as text, and links other than web and mail addresses are dropped. Links to other websites open in a new tab after a notice.

## Callouts and code

In a reading's text, a quote whose first line is a marker becomes a box with a title and a symbol, coloured in the course's design:

```
> [!TIP]
> Four random words are hard to guess.
```

The markers are `[!NOTE]` (**Note**), `[!TIP]` (**Tip**), `[!IMPORTANT]` (**Important**), `[!WARNING]` (**Warning**) and `[!CAUTION]` (**Caution**); German `[!HINWEIS]`, `[!TIPP]`, `[!MERKE]`, `[!ACHTUNG]` and `[!VORSICHT]` work too. A quote without a marker stays a quote.

A code block names its language after the three backticks (```` ```python ````): learners see it highlighted in the course design's code colours (dark or light, set in the design's **Course pages**), the language's name above it and **Copy**, which puts the code on the clipboard (**Copied**). Known are, among others, Python, JavaScript, TypeScript, Java, C, C++, C#, Go, Rust, PHP, SQL, HTML, CSS, JSON, YAML, Shell, PowerShell and COBOL; another name shows the code plain.

## Pictures in the text

In a reading's **Text**, press **Picture** in the toolbar, or drop a picture onto the field, or paste one (Ctrl+V). The **Add a picture** window shows it as picked:

- **Description of the picture:** required. Say what learners should see in it: screen readers read it aloud, read aloud and search use it, and it stands wherever the picture can't be shown (a PDF of another course, a deleted picture).
- **Only decoration:** for a picture that adds nothing to the content; it gets no description and screen readers skip it.
- **This file was made with AI:** tick it when a model made the picture. Learners then see the AI mark on it, and the file is marked as AI-made. A picture whose own Content Credentials say so is marked anyway.
- **Insert picture** uploads it and puts it on a line of its own where the cursor was, written in Markdown as an exclamation mark, the description in square brackets and its address in round brackets. **Cancel** adds nothing.

What is kept:

- JPEG, PNG or WebP up to 10 MB and 40 million pixels. Other files (SVG, GIF, HEIC and anything that only looks like a picture) are refused.
- The academy draws every picture anew: at most 2,560 pixels on its longer side, as JPEG, or as PNG when it has transparent parts. Nothing of the file's metadata stays (the place it was taken, the camera, the owner), nor its file name.
- It counts into the organisation's media storage. A full storage refuses new pictures until files are removed.
- Only people who may open the course see it; for everyone else it doesn't exist. Learners in the learning app see it too.
- A picture stays as long as a lesson (also one in the trash, also in a translated or copied course of your organisation) or a published version shows it; 30 days after the last one stopped showing it, it is deleted. To delete one at once, use **Pictures in lesson texts** in the course's “Cover and preview” window ([Course overview](/en/teach/course-overview/)).
- Translating a course with DeepL translates the description and gives the translated course its own copy of the picture; so does copying a deep dive into another course. A full media storage leaves the copy showing the original. Where a course can be downloaded as PDF, the PDF shows its pictures with their description beneath.

:::tip
- With DeepL connected, editing a lesson offers “Translate…”: the lesson is translated, as a new lesson or in place.
:::
