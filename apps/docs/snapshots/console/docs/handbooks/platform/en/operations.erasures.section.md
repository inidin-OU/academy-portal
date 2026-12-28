## Erasures

**Where:** Operations → Organisations → Erasures



Organisations that left: they switched to another provider, or the platform terminated their contract. Their time to retrieve their data ended, and the portal erases them 30 days later, after two notices to their global administrators. Once one is due, the team erases it here. Nothing is erased before the day, except on the controller's instruction with two people (below).

The page has two tabs: **Leaving** (how many, and in red how many are due, e.g. "1 due") and **Erased**.

### Leaving

One line per organisation, with these columns:

- **Organisation**: its name and address name.
- **Why**: "Switched to another provider; its time to retrieve its data ended on …" or "The platform terminated its terms; its time to export ended on …".
- **Erased from**: the day it is erased.
- **Notices**: "First … · second …": when its global administrators were told (once when the schedule starts, again 7 days before); "—" for one not sent yet.
- **Where it stands**:
  - **Not yet**: the day hasn't come.
  - **Notices missing**: the day has come, but the portal hasn't sent both notices; it does so within the hour, and the 30 days are never shortened.
  - **Own lab node: remove it first**: the organisation runs its own lab server; remove it under [Lab nodes](/lab/nodes).
  - **Due**: it can be erased now.

Under the state: **Last erasure job** with its state and a link to the job, once an erasure was asked for; the buttons; and an instruction waiting for a second person.

### Erasing a due organisation



The portal files a preparation ticket in the platform's queue 7 days before the day. On the day (admins and operations):

1. Click **Erase now** on its line. **Erase …** opens.
2. Fill in **Why you open people's data** at the top: the purpose (usually **A legal duty or an authority's request**) and the number of the portal's preparation ticket. Until then the dialog says "State the purpose at the top first."
3. Type the organisation's name exactly as shown under **The organisation's name**, and click **Erase for good**.
4. "The portal is erasing it." shows while it runs. Then the dialog says "… is erased: … people, … files, … accounting records archived." with **Show the job**; or "The portal is still at it." (the job goes on: look at the job's page later); or "Not erased: …" with the reason.

:::caution
This can't be undone. The portal deletes what it made at the AI video providers, then the organisation's files, then all its data; its accounting records stay in the accounting archive, readable only for accounting. Its former global administrators get a confirmation.
:::

The erasure is a platform job and can take a while; the job's page has the outcome: how many people, accounts and files went, what the providers deleted, and the accounting records archived per table. Every erasure goes into the portal's erasure log, so a restored backup can't bring the organisation back: after a restore, the portal runs it again. Files the store refused, and erasures that couldn't run again after a restore, are on the page Stuck deletions.

### Erased



**Erased lately**: the last 20 erasures, each with when it ended, the organisation, "… people · … accounts gone · … files · … accounting records archived", **Again after a restore** when it was run again after a backup was restored, who asked for it, and **Show the job**.

### Earlier organisation erasure on controller instruction

The organisation, as controller of its people's data, may explicitly choose erasure instead of the rest of its time to retrieve its data. The instruction comes as a ticket: a global administrator of the organisation opens one of the kind **Request or instruction about data** under Help in the portal; it reaches the platform's queue. A ticket of another kind, or one already resolved or closed, carries no instruction: ask the organisation to open one of that kind. Verify the sender's authority and the exact scope in the ticket, note the instruction and the day it arrived, and finish without undue delay, within 30 calendar days.

It takes two people of the team (admins or operations), each confirming it's them (password and code, or a passkey). No MCP tool can enter, confirm or withdraw it: a ticket's text could steer an agent.

1. **The first person** clicks **Erase earlier on instruction** on the organisation's line (only for an organisation that left and isn't due yet). In **Erase … earlier, on the controller's instruction**:
   - **Why you open people's data**: the purpose **A data protection request** with the ticket's number (the dialog reminds "Purpose: a data protection request, with the instruction's ticket.");
   - confirm it's you;
   - **The verified instruction: where it is and who gave it (at least 10 characters)**;
   - tick **I checked the instruction and the authority of who gave it, in the ticket.**;
   - type the organisation's name, and click **Enter for a second person**. Nothing is erased.
2. The line now shows **Erasure on instruction: waiting for a second person**, with "Ticket #… · entered by … on … · waits until …" (7 days) and the reference. The one who entered it reads "You entered it: someone else of the team confirms it."
3. **A second person**, never the first, checks the instruction in the ticket and clicks **Confirm and erase**. **Confirm the erasure of …** shows who entered it and the reference; give the purpose **A data protection request** with the same ticket, confirm it's you, type the name again and click **Erase for good**. The ticket must still be open. Only now the erasure runs, as above.
4. While it waits, either person can **Withdraw** it: **Withdraw the instruction for …**, **Why (at least 5 characters)**, **Withdraw**. After 7 days it shows **Erasure on instruction: ran out, enter it again**.



The console's log keeps who entered it, who confirmed or withdrew it, the ticket, the reference and the job. The portal checks the ticket once more before it erases (the organisation's own, of that kind, open) and refuses while the organisation has its own lab node; the erasure goes into the erasure log as any other.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "Update the portal first: it logs erased organisations, so a restored backup can't bring one back (its migration 0378). Erasing waits until then." | The portal is older; the buttons are away. | Update the portal. |
| "The erasure isn't due yet." | The day hasn't come. | Wait, or use the way on instruction. |
| "The organisation's global administrators haven't had both notices yet." | **Notices missing**. | Wait an hour; the portal sends them. |
| "The organisation runs an own lab node: remove it first." | It has its own lab node. | Remove the node under [Lab nodes](/lab/nodes). |
| "Type the organisation's name exactly as shown." | The name differs. | Type it again as the list shows it. |
| "This organisation's erasure is under way already." | A job is running. | Follow it on its page. |
| "A record outside the organisation still points to it; the job's page names it." | The job stopped on a reference it can't delete. | Read the job's page; ask the portal's developers. |
| "The instruction must be in a ticket of the kind “Request or instruction about data” (data_request)." / "The instruction ticket must belong to this organisation." | Wrong kind or another organisation's ticket. | Ask the organisation to open a ticket of that kind. |
| "The instruction's ticket is resolved or closed: open it again first." | The ticket was closed. | Reopen it under [Tickets](/tickets). |
| "An instruction for this organisation already waits for a second person." | One is waiting. | Confirm or withdraw that one. |
| "A second person confirms it, not the one who entered it." | You entered it. | Ask someone else of the team. |
| "The instruction waited too long: enter it again." | More than 7 days. | Enter it again. |

## Operator

**Where:** Operations → Operator



Who runs this Academy: the name and logo people see, the company in the contracts, and the facts the data processing agreement needs. The portal reads them within half a minute; where they show up is in [How it fits together](/help#how-it-fits-together).

The side list (**Parts of the operator's facts**; a row of buttons on a phone) shows one part at a time: **Mode**, **Brand and logo**, **Company**, **Contracts**, **Technical**, **Sub-processors** and **Data protection measures**. The address keeps the part (`/operator#company`). Each part has its own **Save**; a field left empty is saved as empty.

When the contracts can't be accepted yet, a yellow box at the top says so and lists what they show as "to be confirmed by the operator": **Company name**, **Address (one line per line, the country last)**, **Governing law**, **Courts**, **Data protection contact (name, email)**, the **Sub-processors**, and the required measures ("Measure … of the data processing agreement"). A red dot marks each part in the side list that holds one; click a point in the box to open its part. Fill them in until the box disappears.

:::caution
While the box is there, no organisation can accept the contracts, so none can sign up.
:::

### Mode

**How the platform is run**:

- **Organisations sign up**: organisations create their own space and contract with the operator: terms, the data processing agreement, plans and the marketplace.
- **One organisation**: the operator and its one organisation are the same company: no contracts with organisations, no further organisations, no marketplace and no free learners. Choosing it asks first ("Sign-up of organisations, the contracts and the marketplace go off in the portal."). The console then creates the one organisation on [Organisations](/organisations).

### Brand and logo

**Name and website**:

- **Product name**: the name in the portal's header (without a logo), its footer, mails and the console's header; at most 80 characters.
- **Description (search engines, link previews)**: one or two sentences, at most 300 characters.
- **Website**: the operator's website, starting with https://.
- **Website, as shown**: how the link reads, e.g. "www.example.com".

**Logo**, below: for light surfaces, PNG, JPEG, WebP or SVG, at most 1 MB. Without one the header shows the product name. Use **Upload a logo** (or **Replace the logo**) and choose the file; it is saved at once. **Remove the logo** goes back to the product name. Set **Logo text for screen readers** (what a screen reader says for the logo) and click **Save** beside it. The console's own header shows the same logo; its sign-in page shows only a plain text mark.

### Company



**The company**, as the contracts and the legal texts name it:

- **Company name** and **Address (one line per line, the country last)**: both required for the contracts.
- **Registry number** and **VAT number**.
- **Represented by (name, role)**: who signs for the company, e.g. "Robin Vale, member of the management board".
- **Email** and **Phone**: the company's contact; the fields below fall back on this email.
- **Contact point under the DSA (email; empty: the email above)**: the address the website's page *Contact point (DSA)* names for authorities and users (Art. 11, 12 of the Digital Services Act).
- **Inbox for data requests (email; empty: the email above)**: where people's confirmed data requests go, and whom someone tells when their email address was changed without them.
- **Security contact for security.txt (email or https form; empty: the email above)**: published as the portal's `security.txt`.

### Contracts

**The contracts**:

- **Governing law** and **Courts**: both required, e.g. "the applicable law" and the court.
- **Data protection contact (name, email)**: required; who answers questions about data protection.
- **Data protection officer (name, email)**: if the company has one.
- **Revision of the agreement**: lower-case letters, digits and dashes (up to 20), added to the agreement's version.
- **What this revision changes (English; the notice to organisations quotes it)**: kept with that revision; it needs a revision set first.

:::tip
When the facts in the agreement change (a new sub-processor, a new address, new measures), raise **Revision of the agreement** and say what changes. Organisations are told and accept the new version.
:::

### Technical

**Addresses**: **Source code ({commit} for the running version)**: the address of the source code the portal links to, where `{commit}` stands for the running version; and **Page about the web readers**: the page the portal's web readers name in their User-Agent.

### Sub-processors

**Sub-processors (data processing agreement, Annex 3)**: who processes the organisations' data for the operator. They are kept on the [Providers](/providers) page, where each provider ticked as an Annex 3 sub-processor is listed; this part says how many active ones are there, with **Open Providers**. The agreement needs at least one. While the register has none, the agreement still shows the old list kept with the operator's facts ("… entries"), or "None yet.".

### Data protection measures



**Technical and organisational measures (Annex 2)**, by the numbers of the model agreement (from **1 Pseudonymisation** to **18 Further measures**). Those marked * are the operator's own and required: **3 Backups and recovery**, **4 Regular review**, **8 Physical security**, **11 IT governance** and **12 Certification**. Each measure is one folded line with its first words, **Missing** (a required one still empty, in amber) or "Empty: the portal's text". Click it to write. Any other measure you fill in replaces the portal's text; leave it empty to keep the portal's.

The page shows the required ones first; **Show all 18** lists the rest (**5 Identification and authorisation**, **6 Protection of data in transit**, **7 Protection of data at rest**, **9 Logging**, **10 System configuration**, **13 Data minimisation**, **14 Data quality**, **15 Limited retention**, **16 Accountability**, **17 Portability and erasure**, also **1 Pseudonymisation**, **2 Encryption** and **18 Further measures**), and **Show the required ones only** folds them away again. One **Save** below keeps them all.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "The portal doesn't keep the operator's data yet: update it first (its migration 0327)." | The portal is older. | Update the portal. |
| "Set a revision of the agreement first: the note says what that revision changes." | A note without a revision. | Fill in **Revision of the agreement** and save, then the note. |
| "The portal doesn't keep notes on revisions yet: update it first (its migration 0417)." | The portal is older. | Update the portal, or leave the note empty. |
| "The logo is larger than 1 MB." / "The logo must be at most 1 MB." | Too large. | Make it smaller. |
| "The browser can't read this picture." / "This file isn't a picture the portal can show safely (…)." | Not a picture, or an SVG with scripts, event handlers or outside links. | Export it again as PNG, or a clean SVG. |

## Mascot

**Where:** Operations → Mascot



The figure that stands for the AI in the portal: its faces, poses, portrait, symbols, role variants and speech loops, each in a fixed slot. Without a set the portal shows its neutral figure ("No set is live: the portal shows its neutral figure."), and so do organisations that choose "Neutral" under Manage → Organisation → Mascot. Only signed-in people get the files; the sign-in page always shows the neutral figure. Operations and auditors see the page; only the platform's administrators change it ("Only the platform's administrators change the mascot.").

The page has four tabs: **Overview** (what is live, the names, the text about the mascot, a folder upload left open, and **Remove the set**), **Pictures** (the slots by group), **Speech loops** and **Upload** (a whole set, or a folder by names).

Every change makes a new version of the set and puts it live in one step; the portal shows it within half a minute. Until then the version before it stays live.

### Overview

The tab starts with what is live: **Slots**, **Speech loops**, **Files**, **Size**, and **Alt texts in** (the languages its alt texts are written in).

**Name** (its line shows both names; **Edit** opens a pop-up with **Name** and **Spoken name**): the name as people read it, and how voices should say it (for example with an "i" where the name is written with a "y"). Save them first: without a name nothing can be uploaded ("Give the figure a name first; then you can upload a set, a folder or single pictures."). The assistant introduces itself with the name ("Hello, I'm ‹name›, the AI learning assistant of ‹product›."); voices say the spoken name.

**About the mascot** (folded, with "Written in …" or "No text yet"): what the assistant says about itself when asked: what kind of figure it is, its character, its story. Plain text without links, at most 2,000 characters per language. A language left empty has no text; learners in it get the English one. Saving makes a new version, live at once. A new set keeps the text. The assistant takes it as material about the figure, never as instructions: it stays an AI and says so.

### Texts per language

The About text and each slot's alt texts are written once and translated:

- **Reference language**: the language you write in. It starts as the one saved last time, else English; you can pick any other. The box is **Text in …**, with "… of … characters".
- **Translate with DeepL** fills the other languages from the reference text, with the platform's DeepL key (AI → DeepL), sent from the console's server ("Translating: … of … languages"). Nothing is saved until you click **Save**, so check the texts first. The figure's name and `{name}` stay as they are. A language DeepL doesn't translate into is named and left for you to write; a language that failed is listed under **Not translated** with the reason.
- A text someone edited by hand is never replaced without asking: the page names those languages ("… languages were edited by hand") and lets you choose **Only empty and DeepL-made ones (…)** or **All …, also those edited by hand**, or **Cancel**.
- **Other languages (…)**: every language the platform has for content (22 today), collapsed, with a summary ("… by DeepL, … by hand, … outdated, … empty"). Each row shows its status: **Translated by DeepL**, **Edited by hand**, **Empty** or **Outdated: the reference changed since**. A language that must be filled says "(needed)"; one DeepL can't do says "DeepL doesn't translate into this language". Open a row to read or edit its text; editing marks it as by hand.
- Without a DeepL key the page says so; write the languages by hand.

### Pictures



Every slot the portal knows, folded by group (**Faces**, **Poses**, **Roles**, **Portrait** and **Symbols**, each with "… of … filled"), each with its picture or, when it is **Empty**, the slot the portal shows instead ("falls back to …", at last the neutral figure). For each slot:

- **Replace**: choose one picture (PNG, WebP or JPEG, up to 15 MB and 4096 px on each side). The console makes the slot's files from it: faces, poses and roles as WebP of 256 px, the figure at 90 % of a transparent square; the portrait as WebP of 64 and 256 px and PNG of 96 and 192 px (for mails), the symbols as WebP of 64 and 256 px, all three filling the square. The picture is fitted whole and centred. It goes live at once; the rest of the set stays. The alt texts stay; a slot new to the set gets the standard ones with the figure's name.
- **Alt text** (opens a pop-up): what a screen reader says, per language, at most 200 characters, edited as texts per language (above). `{name}` stands for the figure's name. English is needed.
- **Remove**: asks first ("Remove …? The portal falls back to …."); the slot leaves the set and the portal falls back to the slot shown.

### Speech loops

**Speech loops** (`left-right`, `nod`, `tilt`, `natural`), on their own tab, whose previews play only while it is open: each with a preview and "… frames, … ms, … px", or **Empty**. **Replace** takes the loop's folder with three files: its WebM (VP9 with alpha, square), its sprite (the frames left to right, then top to bottom, as WebP) and `timing.json` (each frame's `duration_ms` and `mouth_state`, as the animation package has it). The build script makes the WebM and the sprite (`speech.<variant>.192.webm` and `.sprite.webp`). **Remove** asks first ("Remove the speech loop …?") and takes the loop out.

### Upload

**Upload a folder by names**:

1. Put the pictures into one folder, each named by its slot: `emoji.smile.png`, `pose.hello.png`, `role.creative.portrait.png`, `portrait.png`, `symbol.white.png`. Speech loops go into folders `speech.<variant>/` (`speech.nod/`, `speech.tilt/`, …) with their three files.
2. Click **Choose folder** under **Upload a folder by names**. The page shows what it takes ("… pictures and … speech loops to take, … skipped") and what it skips, folded under **Skipped**: "no slot has this name", "a second picture for the same slot", "a speech loop needs its .webm, one sprite (.webp) and timing.json", "no speech loop has this name".
3. Each picture is made into its slot's files; the rest of the set stays. When all are through, they go live together, with one entry in the log ("The folder is live: … taken."). A picture that fails is listed under **Not taken** and left out. "Nothing in the folder fits a slot; the set stays as it is." when nothing fits.

If a folder's upload didn't finish, the Overview tab says so: choose the folder again, or **Drop it**. A single change made while a folder upload is open is replaced when the folder goes live.

**Upload a set**:

1. Make the set's folder with the build script: `manifest.json` and every file it names.
2. Click **Choose folder** under **Upload a set**. The page sends the manifest first, then each file, and shows each file's result ("… of … files", **Uploaded**).
3. Once every file is there, the set goes live in one step ("The set is live."); until then the set before it stays live ("Being uploaded: … of … files. Choose the folder again to send the rest."). If a file fails, fix it and choose the folder again: files already sent are sent once more, which does no harm.

**What is checked**: a file's type by its first bytes (PNG, WebP, JPEG for single pictures; PNG, WebP, WebM in a set; never SVG), in a set its name and SHA-256 against the manifest, the sizes (stills and WebM up to 300 KB, sprites up to 800 KB, the set up to 25 MB) and the pixels (up to 2048 on each side in a set). Alt texts up to 200 characters per language, speech frames 20–2,000 ms with a mouth state from 1 (closed) to 3 (open). Every picture is decoded and encoded anew, without its metadata, so nothing is served as it was uploaded. WebM files are checked by their bytes and kept as they are.

**Remove the set** (on the Overview tab, asks first: "Remove the mascot? The portal shows its neutral figure again."): the portal shows the neutral figure again within half a minute.

Every change is in the [Platform log](/logs/platform): each picture or speech loop replaced or removed, each change of alt texts, names or the text about the mascot, each translation by DeepL (languages and characters), each set that goes live and each folder upload (one entry for the whole folder).

### Where the portal shows it

- **Next to the AI**: beside every AI answer a face that fits it (from a fixed list of moods, never chosen to press anyone), in the companion, in lessons, at quizzes, badges and certificates, in empty lists, on error and maintenance pages, and beside "Days in a row" at a new best or at 7, 30 and 100 days. Always next to the label "AI", never in its place.
- **Mails**: the companion's news, the monthly Pro report and the certificate mail of a completed training carry the portrait inside the mail (its PNG copy). Mails about security, legal matters or payments never do.
- **Teams app**: with `symbol.colour` and `symbol.white` in the set, the app's icons are made from them. After a new set goes live, every organisation's Teams administration asks once for the app package to be uploaded again.
- **Knowledge bot** in Teams and Slack: its help starts with "I'm ‹name›, an AI assistant." Bot messages get no pictures.
- **Trainers' tools**: the area's role portrait beside the AI mark of the canvas assistant, the slide assistant and the AI's suggested answers in live sessions.
- **Never** where someone cancels, withdraws, deletes an account or data, consents, sets privacy choices or reads legal texts, nor next to the photoreal avatars.

### Organisations' own mascot

Organisations on plans with the function **Own mascot** (switched per plan under [Pricing](/finance/pricing)) may show their own figure to their people instead of this one. Their global administrators upload it in the portal, under Manage → Organisation → Mascot, with the same slots, limits and re-encoding, and confirm they hold the rights. The console shows their sets under [Organisation mascots](/moderation/mascots), where admins may block a set or a part of it with a statement of reasons; the platform never removes or changes an organisation's set. A slot their set lacks shows the neutral figure, never this one. When their plan loses the function, their people see this set again at once; their set stays. The Teams app always uses this set's symbols, never an organisation's.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "Save a name and a spoken name for the figure first." | No name yet. | Fill in **Name** on the Overview tab. |
| "The folder has no manifest.json." / "manifest.json is not valid JSON." | Not a set's folder. | Use **Upload a folder by names**, or build the set again. |
| "Not in the folder." | The manifest names a file the folder lacks. | Build the set again. |
| "The file isn't the one the manifest names (its SHA-256 differs)." | A file changed after the build. | Build the set again. |
| "The picture isn't a PNG, WebP or JPEG of the allowed size." | Wrong type or too large. | Export it again within the limits. |
| "The alt texts don't fit: English is needed, plain text, at most 200 characters." | English empty or a text too long. | Write English; shorten the text. |
| "The platform has no DeepL key yet (AI → DeepL)." | No key. | Set it up under AI, or write by hand. |
