---
title: "The learning companion's look and your own mascot"
sidebar:
  order: 4.5
---

**Where:** Menu → Manage → Organisation → Mascot

Here you choose how the AI learning companion looks to your people: the platform's figure, your organisation's own, or a neutral one. Whatever you choose, the companion stays labelled as AI. What your people see is explained for them in [The AI's figure](/en/learn/mascot/).

Once your organisation has its own set, the page has the tabs **Choice**, **Name & about**, **Pictures** (rights, folder upload and the picture groups, each folded with how many slots it has), **Speech** and **Remove** (global administrators only). Before that, there are only **Choice** and, on plans that include it, **Name & about**.

## The three choices

- **Mascot** (the default): the platform's figure, with its faces and poses.
- **Own mascot:** your organisation's own figure, which you set up on this page. Only on the plans that include it.
- **Neutral:** a plain figure without a character: a speech bubble with a face. The companion then introduces itself without a name.

Every change is in your audit log. Your people see it the next time they open the portal.

## Who does what

- **Administrators** see the page and choose between **Mascot** and **Neutral**.
- **Global administrators** also choose **Own mascot** and set up and change your own set. They always sign in with a second step. The set is changed only here in the portal, never through an access token or an AI assistant.
- **Free learners** in your courses always see the platform's figure, because their companion is the platform's.

## Which plans include it

Your own mascot is a function of your plan. The platform decides which plans include it; by default Business and Enterprise do, Free and Team don't. It applies as soon as your plan includes it, also while the platform's prices are not yet published.

On a plan without it, **Own mascot** is shown but can't be chosen. You can still look at a set you made earlier and remove it, but not add to it.

If your plan stops including it, for example after a change to a smaller plan, your people see the platform's figure again at once. Your set is kept, and the page says why. It shows again once your plan includes it.

## Setting up your own mascot

1. **Name and spoken name.** On the **Name & about** tab: the name as it is written, and how voices should say it. Write the spoken name as it sounds if the written one would be mispronounced. Click **Save** first: without a name nothing can be uploaded. The companion introduces itself with this name, for example "Hello, I'm ‹name›, the AI learning assistant of ‹product›.", and voices use the spoken name.
2. **About the figure.** On the same tab, once the name is saved: what your figure is, its character and a short story, per language. The companion uses it when someone asks who it is, and corrects people kindly who call it something else. Plain text only, at most 2,000 characters per language (see step 6 for the languages), without HTML, links or web addresses. English is the fallback for a language without a text. The text is material about the figure, never instructions: the companion stays an AI and says so.
3. **Confirm the rights.** On the **Pictures** tab, before every upload, tick "We hold the rights to these pictures." It is saved with your set (who and when) and in the audit log. Speech loops need this tick too.
4. **Upload a folder.** Click **Choose folder** and pick a folder with pictures named after their slots (the list is below). A window opens and shows what it takes and what it skips, and how far the upload is: names that aren't a slot, a second picture for the same slot, a speech loop folder without its three files. Files that were refused are listed under **These could not be used:** with the reason. Everything goes live together at the end; “Close” closes the window once the upload is done. If an upload stops halfway, the page says so: **Discard it** and choose the folder again.
5. **Change single pictures.** Under **Pictures**, open a picture group; in its grid, **Replace** takes one picture for a slot and puts it live at once, **Alt text** opens a window with an editor that describes it for people who can't see it (`{name}` stands for your figure's name; English is needed, at most 200 characters), and **Remove** asks first, then takes it out. The grid shows each slot as your people see it, with the same fallbacks; an empty slot says which picture it shows instead.
6. **Texts in other languages.** The About text and each alt text are written in one **reference language** (the one saved last time, else your portal language) and shown for every language the platform has. The other languages are a collapsed list; each row says *Translated by DeepL*, *Edited by hand*, *Empty* or **Outdated: the reference changed since**. Open a row to read or edit its text. **Translate with DeepL** fills the other languages from the reference text with your organisation's own DeepL account, which an admin connects under Manage → Integrations; the platform's account is never used for it. Texts edited by hand are only replaced if you choose **All …, also those edited by hand**; otherwise only empty and DeepL-made ones are filled. Languages DeepL couldn't fill are listed under **Not translated**. Your figure's name stays as it is. Nothing is saved until you click **Save text** (for an alt text **Save**), so check the texts first. Without a DeepL connection, write the languages by hand.
7. **Speech loops.** On the **Speech** tab: short animations of the figure speaking, shown in spoken conversations. Each comes as a folder `speech.<variant>/` with exactly three files: a WebM (VP9 with transparency, square), a sprite with the same frames (WebP, left to right, then top to bottom) and `timing.json` (each frame's duration in ms and mouth state, 1 closed to 3 open). **Replace** (choose the loop's folder) and **Remove** work per loop.
8. On the **Choice** tab, choose **Own mascot**.

On the **Remove** tab, **Remove your own mascot** deletes the whole set. Your people then see the platform's figure.

## When the platform blocks your mascot

The platform can block your whole mascot, one picture or one speech loop, for illegal content or a breach of the terms of use. It never removes or changes your set: a block only hides it from your people while it lasts.

- **Your whole mascot blocked:** your people see the platform's figure. Your choice stays **Own mascot**.
- **A picture blocked:** your people see a related picture of your set instead, or the neutral figure, never the platform's.
- **A speech loop blocked:** it isn't played.

Your people can't open the blocked pictures; the grid on the **Pictures** tab marks what is blocked and shows what they see instead. Your **global administrators** see a preview of what is blocked beside each block, marked "Blocked — only you see this preview", for example to check a replacement. Other administrators don't.

On the **Choice** tab, below the choice, **Blocked by the platform** lists each block: what, since when, the reasons, and the ground. Your global administrators also get the statement of reasons by email. Only the platform lifts a block.

What you can do:

- **Ask for a review** with the link on the page or in the email, if you think the block is wrong.
- **Change your set.** You can still replace pictures and speech loops. A picture or loop you put into a blocked place stays blocked until the platform lifts the block, so say in your request that you replaced it.
- **Leave it as it is.**

When the platform lifts a block, your global administrators get an email with the platform's note, and your people see that part again within a minute. Blocks and lifts are in your audit log.

## The slots

Name each picture after its slot, for example `emoji.smile.png`. A set with only `emoji.smile`, `pose.hello` and `portrait` already covers every place.

| Group | Slots | Where your people see them |
|---|---|---|
| Moods | `emoji.smile`, `emoji.laugh`, `emoji.wink`, `emoji.excited`, `emoji.thanks`, `emoji.pondering`, `emoji.aha`, `emoji.amazed`, `emoji.sceptical`, `emoji.sad`, `emoji.tired`, `emoji.cheer`, `emoji.listening`, `emoji.oops`, `emoji.neutral`, `emoji.curious`, `emoji.encouraging`, `emoji.thumbs-up`, `emoji.applause`, `emoji.focused`, `emoji.confused`, `emoji.notice`, `emoji.asleep`, `emoji.angry`, `emoji.scared`, `emoji.embarrassed`, `emoji.bored`, `emoji.nervous`, `emoji.proud`, `emoji.relieved`, `emoji.disgusted` | next to AI answers, at quizzes and runs of days, and in lessons where trainers write `:mascot-<name>:` |
| Poses | `pose.hello`, `pose.explaining`, `pose.learning`, `pose.thinking`, `pose.idea`, `pose.done`, `pose.pointing-left`, `pose.pointing-right`, `pose.oops`, `pose.listening`, `pose.magnifier`, `pose.notes`, `pose.empty-box`, `pose.sleeping`, `pose.medal`, `pose.compass`, `pose.laptop`, `pose.thumbs-up` | greetings, the welcome tour, quiz passed, badges and certificates, empty lists, error and maintenance pages |
| Areas | `role.<area>.portrait` and `role.<area>.pose` for `courses`, `plan`, `languages`, `knowledge`, `creative`, `slides`, `course-studio`, `lab`, `live`, `help` | the companion's areas, a lesson's AI tab, the language trainer, the career radar, the canvas and slide assistants, live sessions' suggested answers, the help |
| Portrait | `portrait` | small places, the companion's "About me" area, and emails |
| Symbols | `symbol.colour`, `symbol.white` | flat signs for small places |

Speech loops: `speech.left-right/`, `speech.nod/`, `speech.tilt/`, `speech.natural/`.

A slot without a picture shows a related picture of your set (for example `emoji.oops` shows `emoji.pondering`, then `emoji.smile`; `role.creative.portrait` shows `portrait`; `pose.medal` shows `pose.done`, then `pose.hello`), then the neutral figure, never the platform's figure.

## Pictures and limits

- PNG, WebP or JPEG, up to 15 MB and 4,096 × 4,096 pixels each. SVG is never accepted. Files are recognised by their content, not their name.
- Every picture is converted on upload: fitted whole into its square on a transparent background, stored as WebP (and PNG for the portrait's email sizes), without its metadata. Moods, poses and areas fill 90 % of the square, the portrait and the symbols all of it.
- A speech loop's WebM is checked and kept as it is: VP9, square, at most 300 KB. Its sprite is converted like the pictures.
- A whole set may be up to 25 MB. There is one live set and at most one unfinished folder upload.
- Uploads are limited to 300 requests an hour for your organisation.
- Draw each figure centred, with some space around it, so faces and speech loops line up.

Your pictures are shown only to your own members, signed in. Nobody outside your organisation can open them. The platform doesn't look at what your pictures show unless it has a reason, for example a report: your organisation is responsible for them. Your organisation's data export lists your set, without the picture files.

## Where your mascot appears

Your figure appears where the platform's would: next to AI answers, in the companion, in lessons and at the moments of a course. It never appears where someone cancels, withdraws, deletes data, gives consent or reads legal texts, and it always stands next to the AI label.

It also appears:

- **in a few emails:** the companion's news, the monthly Pro report and the certificate email of a completed training. The portrait is inside the email itself, not a link. With your portal design switched on, a certificate email shows only your own figure, never the platform's. Emails about sign-in, passwords, security, contracts, cancelling, deleting, consents, payments or legal notices never show it;
- **in the knowledge bot's help** in Teams and Slack: "I'm ‹name›, an AI assistant." AI answers stay marked as AI answers, and bot messages have no pictures;
- **next to the trainers' AI tools:** the canvas assistant, the slide assistant and the AI's suggested answers in live sessions, with the area's picture (for example `role.creative.portrait`). The ✦ on AI-made content stays as it is.

With **Neutral** your people see none of the figures above.

## The Teams app's icons

The Teams app is the platform's, so its icons are the platform's mascot symbol (or a plain mortarboard), never your own figure. When the platform changes its mascot, Integrations → Teams, Slack & calendar asks you to upload the app package again. With **Neutral** the app keeps the plain icons. See [Microsoft Teams](/en/manage/msteams/).

:::tip
- Trainers find the faces they can put into lessons, and the rules for them, in "The mascot in your lessons and tools" in the trainers' handbook.
- The rules for every figure, yours included: faces may illustrate or react to the content, never press anyone (no sad face at cancelling, at a deadline or at absence).
:::
