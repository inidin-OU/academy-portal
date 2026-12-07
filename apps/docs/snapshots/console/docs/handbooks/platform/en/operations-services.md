---
title: "Platform services"
area: operations
order: 3.5
---

The platform depends on services outside the portal: a mail server, the texts of its legal pages, the providers that process people's data, the servers that carry live audio and AI conversations, proxies for sites that block our servers, a key service that signs AI-made files, the models of the learning app and a Slack app. This part of **Operations** is where each of them is set, watched and changed, together with the platform's duties under the Digital Services Act (DSA) and its maintenance windows.

Who works here: the platform's **admin** and **operations** roles change these pages; **auditors** read them. Some pages are narrower: **Authority orders (DSA)** is for platform administrators only, and on **Content Credentials** and **Maintenance** some steps are for administrators only (each section says which).

## How it fits together

### The outside services and where each is set

| Service | What the platform needs it for | Set on | Where people see it |
| --- | --- | --- | --- |
| Mail: one SMTP server or Microsoft 365 | Sign-in links, invitations, notices, ticket mails, maintenance announcements | [Mail](/mail), tab **Sending** | Every email of the portal, the website and the console |
| Answers by email: IMAP, Microsoft 365 or a mail server on the console's machine | People answer a ticket by replying to its email | [Mail](/mail), tab **Answers** | The reply address in ticket mails |
| Legal texts: Termly, or own texts | Imprint, terms, privacy notice and the other legal pages | [Legal texts](/legal) | The website's `/legal/<document>` pages and footer; the portal's footer |
| The provider register | Who receives personal data | [Providers](/providers) | The privacy policy's table of providers; Annex 3 part A of the data processing agreement |
| Relay nodes | Hold a browser's live conversation or live transcription with an AI provider, so the browser talks only to us | [Live](/live), tab **Relay nodes** | Live conversations and live captions in the portal |
| RTC targets: LiveKit media servers, TURN servers | Audio and video of the portal's live sessions | [Live](/live), tab **RTC targets** | Live sessions in the portal |
| Proxies, per area | Reading sites that block the server's address | [Proxies](/proxies) | Nothing directly: the course factory's knowledge base, shop pages and pictures of materials, link previews |
| A key service (OVHcloud KMS) and a certification authority | Signing AI-made pictures, videos, sound and documents (C2PA) | [Content Credentials](/content-credentials) | Viewers such as contentcredentials.org/verify show who signed a file |
| Model files from their makers | Local models the learning app runs on a phone | [Learning app models](/companion-models) | The learning app's list of models |
| The platform's Slack app | Organisations install it into their Slack workspace | [Slack](/slack) | Messages and a Home tab in Slack |

Each application reads these settings from the database by itself: nothing has to be restarted after a change. Mail reaches the portal, the website and the console within 30 seconds; providers within half a minute; proxies, RTC targets and Content Credentials within a minute.

Secrets typed into these pages (passwords, client secrets, API secrets, proxy addresses with their sign-in, access keys) are sealed at once and never shown again. The page only says whether one is set, and an empty field keeps the saved one. Two keys on the console's server do the sealing. Both are files under `/etc/academy/keys/`, not settings of a page, and the portal and the website read the same files:

- `MAIL_SETTINGS_KEY` seals the mail's secrets (the SMTP password, the Microsoft 365 client secret, the IMAP password). Without it, [Mail](/mail) says **The console can't seal the mail's secrets: its MAIL_SETTINGS_KEY is missing.** and no application can send.
- `CONSOLE_KMS_KEY` seals the others (Slack, proxies, media and TURN servers, the key service's access for Content Credentials). Without it those pages refuse new secrets with **The console can't seal secrets: its CONSOLE_KMS_KEY is missing.**

### Maintenance windows, from start to end

A maintenance window is a time when the portal is locked while the team works on it. The lock makes a restore from the backup lose nothing: nothing in the portal writes while it holds.

1. **Plan** ([Maintenance](/maintenance), **+ Plan a window**). The window is a **Draft**: nobody outside the team sees it.
2. **Announce** (**Announce and mail everyone**). The portal mails one message to every address with an account, at least 48 hours ahead unless you give a reason for the short notice, and mails the hosts, presenters and registered participants of the live sessions that fall into the window. Signed-in people see a notice in the portal, and in the last hour (**Begins within the hour**) warnings (the portal's ADR 0284).
3. **Lock.** An announced window locks the portal by itself at its start; an administrator can also lock at once. During the lock nobody signs in, everyone is signed out, open lab sessions stop with their state saved, the rooms of live sessions close, the portal's background work rests and its API refuses every request that would write (the portal's ADR 0284).
4. **The maintenance page.** Whoever opens the portal during the lock sees its maintenance page: that the Academy is being maintained, until when it is planned, and once the planned end has passed, that it takes longer than planned. A static page that nginx shows says the same while the portal's own web app is down; a timer of the console writes the window's public part for it every 30 seconds (the times and the note for everyone, never the team's reason or names).
5. **Back up, change, test.** The backup and, if needed, a restore run on the server as root (`sudo academy-maintenance backup <window id>`), never from the console. Named test accounts may sign in to check the portal while everyone else stays out (**Locked, testing**).
6. **End by hand.** The lock never ends by itself, not even at its planned end. An administrator clicks **End the lock and open the portal**; then everyone can sign in again and the background work starts.

The commands on the server are in the Runbooks: [The maintenance backup](/help#the-maintenance-backup) and [A maintenance window's steps](/help#a-maintenance-window-s-steps).

### The DSA duties

The platform is an online platform under the Digital Services Act (Regulation (EU) 2022/2065). Three duties have a page here:

- **Orders from authorities** to act against illegal content (Art. 9) or to provide information (Art. 10), and our own **notifications of a suspected crime** threatening life or safety (Art. 18): recorded and followed up under [Authority orders (DSA)](/dsa/orders).
- **User numbers** (Art. 24(3)): the average monthly active recipients in the EU, for when the Digital Services Coordinator or the Commission asks: [User numbers (DSA)](/dsa/recipients).
- **Reports of illegal content** (Art. 16) are handled under [Content moderation](/moderation), and the contact point (Art. 11, 12) is set on the [Operator](/operator) page.

The whole way of working is in the Runbooks: [DSA procedures](/help#dsa-procedures).

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Admin | Everything here | Everything here; alone: authority orders, the settings and the certificate of Content Credentials, its self-test, locking, test accounts, ending a lock, the deploy rule |
| Operations | Everything except authority orders | Providers, learning app models, mail, legal texts, Slack, proxies, live, maintenance windows (plan, announce, change, cancel, a new planned end) |
| Auditor | Everything except authority orders | Nothing |

## Age groups

**Where:** Operations → Age groups



Read only. The age definitions the portal works with. They come with the portal's migrations; nothing here changes them. Three tabs, each with its number of rows:

- **Age groups**: each group's **Key** (for example `16_17`), its **Ages** (`16–17`, or `18+` for an open end) and **Minor**, which says **Yes** for a group that counts as minors.
- **Kinds of organisation**: each **Kind** (for example `business`, `school`), the **Age groups** it may have, and **Can be registered**: **Yes** when an organisation of this kind can be registered.
- **Engagements**: each kind of engagement by its **Key**, the age it starts **From age**, and the **Kind** of organisation it belongs to.



Use the page to answer questions such as "may a 15-year-old join this kind of organisation?" without opening the portal's code.

## Authority orders (DSA)

**Where:** Operations → Authority orders (DSA). Platform administrators only.



The register of orders from authorities to act against illegal content (Art. 9 DSA) or to provide information (Art. 10), and of the notifications we make under Art. 18. Record each at once; note what was done, the answer and whether the person concerned was told.

### Why you open the register

Every look at the register and every change goes into the console's log with a purpose. At the top, under **Why you open people's data**, choose the **Purpose**: for an order usually **A legal duty or an authority's request**. The others are **The person asked for help**, **Sign-in help the person asked for**, **A data protection request**, **Security or suspected misuse**, **A fault on the platform**, **Checking the team's work** and **Something else (say what)**. Then give the **Ticket number** or a few words under **In a few words** (at least five characters, ten for **Something else (say what)**), for example the authority's reference. Until the purpose is complete the buttons stay greyed out. Once it is, the form folds to one line; **Change** opens it again.

### Orders

The tab **Orders** carries the number of open orders. Click **Show the register** to load it. Each order is one line:

- its kind: **Act against content (Art. 9)**, **Provide information (Art. 10)** or **Notification under Art. 18**;
- its status: **Open**, **Done** or **Refused (answered why)**;
- **Received** and the deadline, the authority with its member state, and its reference;
- **Still to do**: **act on it** (an open order without a date of action), **answer the authority** (no date of the answer), **tell the person (or note why not)**, and **the order's period is over: tell the person** once the date until which the order forbade telling has passed. A dash: nothing is missing. Notifications under Art. 18 have no steps here.

**Edit** on a line (or a click on the line) opens the order in a dialog.

### Record an order

1. State the purpose and click **+ Record an order or notification**.
2. Under **Order**: choose the **Kind** and the **Status** (a new one starts **Open**); enter the **Member state (two letters)** (it starts with `EE`), the **Authority** (required), the **Legal basis named in the order**, **Its reference**, and the **Items concerned (links or ids, one per line)**.
3. Under **Dates**: **Received (Art. 18: notified)**, which starts with now (for an Art. 18 notification: when you notified the authority), and the **Deadline**.
4. Click **Save**. The order appears in the register with what is still to do.

### Follow an order up

1. Act on it where the content lives (for example hide the course or the message) or collect exactly the information asked for, and nothing beyond it. Then, in the order's dialog under **Action and answer**, note **What was done** and **Done on**.
2. Answer the authority at the address the order gives. Note **Answer sent to the authority** and **Answered on**.
3. Under **Person concerned**: tell the person what the order is, its territory and how they can appeal, at the latest when it takes effect, and note **Person concerned told on**. If you didn't tell them, note **Why the person wasn't told**; if the order forbids telling for a time, enter **The order forbids telling until**. Once that date has passed, the register reminds you.
4. Add anything else under **Notes**, set the **Status** to **Done**, or to **Refused (answered why)** when you answered the authority why the order can't be carried out, and click **Save**.

The tab **How to handle** has these steps as a checklist: *An order, step by step (Art. 9, 10)*.

### A threat to life or safety (Art. 18)



The tab **Art. 18 notification** is the checklist for when something on the platform suggests a criminal offence that threatens someone's life or safety:

1. Inform the law enforcement or judicial authorities of the member state concerned at once (in Estonia the Police and Border Guard Board; in danger now: 112).
2. Give everything you have: what was seen, where (links), when, the accounts involved, and what makes the threat concrete.
3. Keep the content and the data that matter, and don't tell the suspect.
4. Record it here as a **Notification under Art. 18**: the authority, when, how and its reference.
5. Act on the content where people need protecting, and agree with the authority when to tell the person concerned.

Under the checklist, **Template for the notification** holds the points to send, with a copy button.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| The buttons are greyed out | No purpose, or the note is too short | Choose a purpose and give a ticket number or at least five characters (ten for **Something else (say what)**) |
| **Your roles don't include this.** | You are not a platform administrator | Ask an administrator |
| **Nothing changed.** | You saved without changing a field | Change a field, or close the dialog |
| **That is gone.** | The order no longer exists | Reload the page |

## Content Credentials

**Where:** Operations → Content Credentials. Everyone in operations reads the page; only the platform's admins change anything.



How the portal signs AI-made pictures, videos, sound and documents (C2PA), so that viewers such as contentcredentials.org/verify show who signed them and that a trained model made them. The signing key lives in a key service (OVHcloud Key Management Service, on a hardware security module) and never leaves it: no signing key is ever entered in the console. Here you set the access to the key service, the certificate, the time-stamps and the mode. The portal takes a change within a minute, and the page reads again every 15 seconds, so what the portal made of it shows by itself. The mode in use is under the title.

The page has four tabs: **Status**, **Settings**, **Certificate** and **Log**. **Settings** and **Certificate** are there only for the platform's admins; others see the line **Only the platform's admins change these settings.**

The modes:

- **Test**: signs with whatever certificate is set; a file still goes out when signing fails.
- **Production**: signs only with a certificate on the C2PA trust list; nothing AI-made goes out unsigned.
- **Off**: nothing is signed.

### Status

The coloured line at the top says what the portal made of the settings: **The portal signs with these settings (since …).**, **The portal can't sign with these settings:** with the reason, **Waiting for the portal to take them (within a minute).** or **Signing is switched off.** With nothing saved here, the tab says the portal signs as its server is set up (after a fresh install: a test certificate of its own, which verifiers show as valid with the signer untrusted).

Two warnings can appear under it: **The certificate ends in … days. Order the next one in time.** (from 45 days before a real certificate ends), and, in test mode only, how many files were signed without a time-stamp since the portal started.

**In use** lists the settings as the portal uses them:

- **Mode**, with what it means.
- **Signing key**: **As the server is set up**, or **OVHcloud Key Management Service** with its address and key id.
- **Key protection**: how the key is protected, as the portal reports it.
- With the key service: **Signing certificate** (its subject, marked **test certificate, made by the portal** for a test one; or **No certificate for the key yet.**), **Issued by** and **Valid until**.
- **Time-stamps**: the time-stamp authority's address, or **none**.
- **Compressed manifests**: **on** or **off**.
- **Files that arrive signed**: **taken in: signed by the portal, their manifest kept inside**, or **passed on as they came**.

### Self-test

**Self-test**, under **In use** and folded to its last result (*… of … read back as they should*, or **Not run yet**), shows whether signing works for every kind of file with the settings as they are. Click **Make and check test files** on its line (admins). Within a minute the portal makes one made-up file of each kind (a colour, a tone, a line of text), signs each and reads it back as a verifier would. No provider is called, and nothing of a person or a course is in the files.

The table has one line per file: **Picture (PNG)**, **Picture (JPEG)**, **Video (MP4)**, **Sound (MP3)**, **Sound (WAV)**, **Document (PDF)**, **Sound (M4A)**, and the files that test opening an existing file: **Upload called AI-made (PNG, opened)**, **Derived from a signed file (JPEG, opened and converted)**, **Cut of a signed video (MP4, opened, edited)** and **Cut of a signed sound (MP3, opened, edited)**. For each, **Read back as**:

- **signed and valid, signer on the C2PA trust list**: what production should give;
- **signed and valid, signer not on the C2PA trust list (as with a test certificate)**: what a test certificate gives;
- **signed, but the signature doesn't validate**; **signed, not read back (no C2PA library on the server)**; **not signed**; **refused: in production nothing goes out unsigned**; or **not made:** with the reason. "(they don't say AI)" after a result means the manifest doesn't say a trained model made the file, which is wrong for AI media.

The table also says who it was **Signed by**, whether it is **time-stamped**, the **Product version** in it and its size. **Download** gives the file to check elsewhere, for example at contentcredentials.org/verify, or in C2PA's conformance tool. Run the self-test after every change to the settings.

### Settings



The tab starts with the four steps of setting up, in short. Its parts:

- **Mode and key**: the **Mode** (**Test**, **Production** or **Off**; the line under it says what the chosen one does: "Signs with whatever certificate is set; a file still goes out when signing fails.", "Signs only with a certificate on the C2PA trust list; nothing AI-made goes out unsigned." or "Nothing is signed."), and where the **Signing key** is: **OVHcloud Key Management Service**, or **As the server is set up** (the portal's own settings; after a fresh install a test key).
- **OVHcloud KMS**, shown when the key service is chosen (its line says **Not set yet** until it is): **Address of the KMS** (for example `https://eu-west-rbx.okms.ovh.net`), **KMS id**, **Key id**, **Access certificate (PEM)** (once saved, the line under it says whom the access is for and until when) and **Access key (PEM, unencrypted)**, sealed with the console's own key and never shown again; later, leave it empty to keep it.
- **Time-stamps**: **Time-stamp authority (address)**; empty, files are signed without a time-stamp, and in production a file is not signed when the authority doesn't answer. **Its API key, as a header (Name: value)**, only where the authority asks for one; it is sealed. **Remove the header that is set** takes a saved one away.
- **Options**: **Write compressed manifests where the file kind allows it** (on by default), and **Take files that arrive signed in as ingredients** (off by default). Off, a picture or upload that already carries Content Credentials (from an AI provider, for example) is passed on unchanged and its signer stays the only one. On, the portal opens it as the parent of a manifest of its own and signs it; the original manifest stays inside. Files the portal changes (a preview frame, a cut) always keep their original inside.

Click **Check and save**. The console checks that the certificate and the key are usable and that the addresses lie on the public internet before it saves. Changing the key service or the key removes the certificate: it belonged to the old key.

**Remove these settings**, at the foot of the tab, asks first, then deletes the settings with the access to the key service; the portal goes back to what its server is set up with.

### Certificate



Without the key service the tab says **Set the key service up first: the certificate belongs to the key in it.** With it, **Certificate for the key** shows the **Signing certificate**, **Issued by** and **Valid until**, and three folded parts follow:

- **Test certificate**: **Make a test certificate**. The portal makes a certification authority for the occasion and a signing certificate for the key under it, valid 90 days. Verifiers call the signer untrusted. Not in production mode.
- **1. Certificate request** (its line says **No request yet** until there is one): **Make the request** opens a dialog for the names: **Country (two letters)**, **Organisation**, **Common name (the product)** and **Organisational unit (optional)**, in plain ASCII only (the C2PA certificate policy asks for it). The key in the key service signs the request (CSR); a minute later it is in this part to copy or **Download**.
- **2. Chain from the certification authority** (its line says **No chain put in yet** until one is in): **Put the chain in** opens a dialog with **Certificate chain (PEM)**: the signing certificate first, then the intermediates, not the root. **Check and put in** checks it; whether it is for the key in the key service the portal says when it loads it.

### Set up signing with a real certificate

1. At OVHcloud, in its control panel, make a KMS with a signing key (elliptic curve P-256, usage sign and verify) and an access certificate for this server that may read the key and sign with it. The console can't check this step.
2. On **Settings**, under **Mode and key** choose **OVHcloud Key Management Service** and the mode **Test**; under **OVHcloud KMS** enter the address, the ids, the access certificate and the access key. Click **Check and save**.
3. On **Certificate**, click **Make a test certificate**. A minute later **Status** says the portal signs. Run the **Self-test**: each file should read **signed and valid, signer not on the C2PA trust list (as with a test certificate)**.
4. Under **1. Certificate request**, click **Make the request**, fill in the names exactly as the certification authority and C2PA have them, and click **Make the request**. A minute later **Download** the request and hand it to the authority.
5. Under **2. Chain from the certification authority**, click **Put the chain in**, paste what the authority returns and click **Check and put in**.
6. On **Settings**, under **Time-stamps** enter the authority's **Time-stamp authority (address)** (and its header, where it asks for one), set the mode to **Production** and click **Check and save**. Run the **Self-test** again.

Renewing every year, and what to do when the key or the access may be in the wrong hands: Runbooks, [Content Credentials: the signer](/help#content-credentials-the-signer).

### Log

**What AI media came with**, under **Operations → Content Credentials → Log**, shows whether AI-generated files arrived with provider credentials and how the portal handled them.

Every picture, sound and video the AI makes goes through the marking: the portal reads whether the file came with Content Credentials of its provider, passes those on unchanged, and signs what came without. The tab says when the portal last signed a file itself, and how many files in the last 24 hours were not made because no signature could be had (in red when there are any). No person, organisation or file is in the log.

The table shows the last 14 days per kind and provider: **Kind**, **Made by**, **Came with**, **Left with**, **Files** and **Last**.

- **Kind**: **Course cover**, **Slide picture**, **Avatar video**, **Lesson audio**, **Course narration**, **Read aloud**, **Uploaded file**, **Derived file** (made by the portal from another file, such as a preview frame) or **Self-test file**.
- **Came with**: **no Content Credentials**; Content Credentials of the provider, on the C2PA trust list or not on it; **Content Credentials that don't validate**; or not read (no C2PA library on the server).
- **Left with**: **signed by the portal**; **the provider's, unchanged** (also with "signer not recognised" or "doesn't validate"); **unchanged, not read**; **the label only, no signature**; or **not made (no signature could be had)**.

**The last files**, folded, lists the single files with **When**, **Kind**, **Made by**, **Size**, **Came with**, **Left with**, **Why no signature** and the **Mode** they were made in.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **The certificate or the key isn't usable.**, or a message naming an address, the certificate or the key | The access certificate, the access key or the chain doesn't fit, or an address isn't on the public internet | Correct what the message names; in the chain the signing certificate comes first |
| **The portal can't sign with these settings: …** | The portal tried the settings and failed (the key service refused, the certificate isn't for the key, …) | Read the reason; check the access in the key service's control panel; run the self-test after the fix |
| **Waiting for the portal to take them (within a minute).** stays | The portal doesn't run, or hasn't read the settings | Check the portal under [Server](/server) |
| **Update the portal first: it keeps this (a newer migration).** | The portal's database is older than the console | Update the portal |
| **The console can't seal secrets: its CONSOLE_KMS_KEY is missing.** | The key file is missing on the console's server | Put `/etc/academy/keys/console-kms-key.env` back from its copy |
| The log counts files *not made because no signature could be had* | Production mode, and signing failed (no time-stamp, key service unreachable) | Look at **Status**; if the time-stamp authority is down, wait, or switch to **Test** until it is back |

## Learning app models

**Where:** Operations → Learning app models



The local models the learning app may run on a phone or tablet, one entry each. The app speaks only to the portal, so it never downloads a model from its maker: the portal fetches each file from its source itself, keeps it only when its size and SHA-256 match what is entered here, and serves it to signed-in people only. The app gets a catalog signed by the portal with the models that are listed and whose file is there. The catalog's version is under the title. Auditors read the list (*You can read the list; admins and operations change it.*).

The page has two tabs, **Models** and **Signing keys**, each with its number of entries.

### Models

A search field filters the list by name, id, maker, family or file name. Each model is one line: its name, maker, licence and size, where its file stands, and whether it is listed.

| File | What it means |
| --- | --- |
| **Waiting to be fetched** | New or changed: the portal fetches it soon |
| **Fetching** | On its way, with a progress bar (*… of … (… %)*); while a file is on its way the page reads again every few seconds |
| **File there** | Fetched and checked; the opened line says when |
| **Failed** | Fetching failed, for example because the size or the SHA-256 didn't match or the source was unreachable; the opened line has the reason |

| Listing | What it means |
| --- | --- |
| **In the app's catalog** | Listed, and the file is there: the app offers it |
| **Listed: in the catalog once the file is there** | Listed, the file still missing |
| **Hidden** | Not in the app's catalog |

Click a line to open it: the id, the file's name and size, the family, the least memory, links to the **model card** and the **licence**, the details the app shows, and the buttons. *No details yet* means that under "Details" the app shows only the name, maker and licence.

- **List in the app** puts the model into the app's catalog as soon as its file is there; **Hide from the app** takes it out and keeps the file.
- **Fetch again** appears only when fetching failed. Correct the entry first if its values were wrong.
- **Edit** opens the form.
- **Delete** asks first, then removes the model for good: the app no longer offers it and the portal deletes its file. To keep it, hide it instead.

### Add a model



1. Click **+ Add a model** above the list. The form opens in a pop-up with three parts.
2. The basics:
   - **Id in the app**: lower-case letters, digits, dots, underscores and hyphens, for example `ministral-3-3b-instruct-2512-q4_k_m`. It can't be changed later: to use another, add the model anew and delete this one.
   - **Name**: as people see it.
   - **Family**: the app picks its prompt template by it, for example `ministral-3`.
   - **Format**: **GGUF (llama.cpp)**, which runs through llama.cpp, or **LiteRT-LM**, Google's format for phones (CPU or GPU).
   - **Made by**: who made the model, for example Mistral AI.
   - **Licence (SPDX id)** as in the SPDX list, for example `Apache-2.0`, and **Licence text (address)**.
   - **Model card (address)**: the maker's documentation of the model; optional, `https://` only.
   - **Least memory of the device (MB)**, 512 to 65536: below it the app doesn't offer the model.
3. **The file**: **File name** (ending in `.gguf` or `.litertlm`, as the format says), **Size (bytes)** (the exact number of bytes, not GB), **SHA-256** (64 hexadecimal digits) and **Source address** (`https://` only). Copy size and SHA-256 from the maker's page: on Hugging Face, open the file and read its LFS details ("Size of remote file" in bytes and the SHA256); the source address there is the file's `resolve/main` address. The portal keeps the file only when both match.
4. **What the model is**, all optional; the app shows these under a small "Details" while it downloads the model. Take them only from the maker's model card and leave out what it doesn't say:
   - **Version** (the maker's, for example `25.12`) and **Released on**;
   - **Parameters** of the language model, as a whole number (`3400000000` for 3.4B);
   - **Quantisation** of the listed file, for example `Q4_K_M`;
   - **Context (tokens)**: the longest context, for example `262144` for 256k;
   - **Languages**: BCP 47 codes as the card names them, separated by commas, for example `de, en, pt-BR`;
   - **What the file can do**: **Chat**, **Instructions**, **Function calls**, **JSON output**, **Pictures** (only if the catalog also serves the image encoder) and **Reasoning**;
   - **In short, German** and **In short, English**: one or two sentences on what the model is good for, at most 400 characters each.
5. Click **Save**. The model starts hidden, **Waiting to be fetched**.
6. Once its line says **File there**, open it and click **List in the app**.

Changing the file's name, size, SHA-256 or source address makes the portal fetch the file anew and delete the old one; saving asks once more. Until the new file is there the app's catalog leaves the model out. Changing only the other fields keeps the file. Every change goes into the console's log.

### Signing keys

The portal signs the app's catalog with ES256 (P-256). Each key is one line: **Active key**, or *Retired* with the date, its kind and when it was made. Open it for its `kid`, `x`, `y` and the **Public key (JWK)**, each with a copy button. The app has the public key in its code, so a new key needs a new app version: copy it from here for the app's developers. Retired keys stay, so older app versions keep working. The private key never leaves the portal. With no key yet, the tab says the portal makes one when the app first asks for the catalog.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **Failed** with a size or SHA-256 mismatch | The values entered don't match the file at the source | Copy size and SHA-256 again from the maker's page, **Edit**, **Save**: the portal fetches anew |
| **Failed** with a network error | The source was unreachable | **Fetch again** |
| **A model with this id is there already.** | The id is taken | Choose another id |
| **The file must end like its format: .gguf for GGUF, .litertlm for LiteRT-LM.** | File name and format don't fit | Correct one of them |
| **Only a file whose fetching failed is fetched again.** | **Fetch again** on a file that didn't fail | Wait for it |
| **Check the fields.** | A field doesn't meet its rule (the hint under it says which) | Correct the field |
| **Update the portal first: it keeps this (a newer migration).** | The portal is older than the console | Update the portal |

## Legal texts

**Where:** Operations → Legal texts



One folded line per document: **Imprint**, **Terms of use**, **Terms of sale**, **Privacy notice**, **Right of withdrawal**, **Cookie policy**, **Acceptable use** and **Disclaimer**. The website shows every published document at `/legal/<document>` and in its footer; the portal's footer links the imprint, privacy notice, cookie policy and terms of use. A document that isn't published has no page and no link.

Each line says its source: for Termly whether it is **synced daily** or **not synced** and its **last fetch** (red when it failed); for own texts how many languages are written, which, and the **main language**. A line is amber when it needs attention: the imprint or the privacy notice not published, or an own text with no text yet. Auditors read; admins and operations change.

### Choose a document's source

1. Click the document's line to open it.
2. Choose its **Source**:
   - **Not published**: no page and no link. For the imprint and the privacy notice the page warns that they are required by law for a public website (imprint: e-Commerce Directive Art. 5; privacy notice: GDPR Art. 13). For the right of withdrawal it says that `/legal/withdrawal` then answers 404 and the links before buying Pro point at the terms of use, which then have to contain the right of withdrawal.
   - **Termly**: a policy kept at Termly. Enter the **Termly id or address**: the policy's address at Termly works too, the console takes the id from it.
   - **Own text**: written here in Markdown, one text per language.
3. The line shows **Unsaved changes**; click **Save**.

### Termly

- With **Sync with Termly once a day** ticked, the console fetches the text every day. Without it, the last fetched text stays until you fetch again.
- **Fetch now**, in the document's part, fetches it at once. **Fetch all from Termly now**, at the top right of the page, fetches every Termly document and says how many were fetched and how many came with a changed text.
- The line under the field says what the pages show: the name, Termly's version and when it was published, when it was fetched and last checked. Until the first fetch the pages show Termly's own viewer. A failed fetch shows in red with Termly's answer.

### Write an own text

1. Choose **Own text**, **Save**, and choose the **Main language (for readers whose language has no text)**.
2. Type a two-letter code in the small **Language (two letters)** field, for example `en`, and click **Write a text in this language**.
3. The editor opens over the whole page: **Heading (empty: the document's usual name)**, then **Text (Markdown)**. The hint under it shows what is allowed: `## ` starts a section, `- ` a list item, `**bold**`, `*italic*`, links, tables with `|`; two spaces at a line's end break the line. `{company}`, `{address}`, `{email}`, `{phone}`, `{cancelUrl}` and `{product}` are filled in from the operator's data ([Operator](/operator)).
4. **Preview**, bottom left, shows the text beside it as the pages will; **Hide preview** closes it. For the right of withdrawal, an empty text offers **Start from the portal's template**: the model withdrawal information in the language you are writing (German, English or Estonian; for any other language the English one), with when the right ends early and the ways to withdraw. Review it with counsel before you save.
5. Click **Save**.



Each written language is one line with its heading, *translated by DeepL from …* for a machine translation, and when it was changed. **Edit** opens the editor; **Remove** asks first (readers of that language then get the main language). A document with **Own text** but no text yet isn't shown anywhere.

### Translate with DeepL



1. Click **Translate with DeepL** under the document's texts.
2. Choose **From** (a text written by hand is offered first) and tick the languages under **Into**.
3. Tick **Also replace texts written by hand** only if hand-written texts in those languages should be replaced; otherwise they are kept.
4. Click **Translate**. The dialog says how many were translated, kept and failed.

Translations are marked as machine-translated on the pages, naming the original; earlier translations are replaced. This needs the platform's DeepL key (AI → DeepL): without it the dialog says only *Set up the platform's DeepL key (AI → DeepL) to translate texts.*

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **One of the fields has no Termly id.** | The id or address has no Termly id in it | Copy the policy's id or address from Termly again |
| **Last fetch failed (…): …** in red | Termly didn't answer, or has no published policy with this id | Check the policy is published at Termly, then **Fetch now** |
| **The text has nothing to show: write some text, not only marks or HTML.** | The Markdown is empty once cleaned | Write some text |
| **The platform has no DeepL key yet (AI → DeepL).** | No DeepL key | Set one up under [DeepL](/ai/deepl) |
| **DeepL didn't answer. Try again later.** | DeepL failed | Try again later |

## Live

**Where:** Operations → Live

The servers of ours that carry live connections, so that a browser talks only to us. Two tabs: **Relay nodes** and **RTC targets**. Auditors read; admins and operations change.

### Relay nodes



A relay node holds a live conversation or a live transcription between the browser and the AI provider. Each node registers itself with its first report and reports every 15 seconds; the portal sends a new session only to a node that is **On**, reports and has room.

Each node is one line:

- **On** or **Off**;
- **Reports**, or **No report for …** when its last report is older than 45 seconds (hover it for the time);
- its region, address, the sessions it carries against its capacity, and its version;
- from the portal's sessions: *Last 24 hours: … sessions, … min, … failed · … open now*.

**Sessions** opens the node's last 50 sessions, **Hide sessions** closes them: provider, mode (conversation, transcription or avatar), the organisation or **platform learner**, when it started, how long it ran and how it ended (**running**, **not connected yet**, or the end reason). Who took part and what was said are never kept.

- **Switch off** asks first: no new session goes to the node, the running ones finish.
- **Switch on** brings it back; it takes sessions once it reports.

A node switched on that hasn't reported for two minutes shows on [Attention](/attention) as **A relay node is silent**. A node that should be gone for good: **Switch off**, stop its service on its server, and leave it **Off**; its line stays as a record. Setting up more nodes: Runbooks, [Relay nodes on more servers](/help#relay-nodes-on-more-servers).

### RTC targets



The servers the portal's live sessions use for audio and video, in three groups: **Media servers (LiveKit)**, our own **TURN servers** (coturn) and **Fixed TURN entries** (for example a hosted TURN service). The portal talks only to the targets set here, so a media server can be taken out, moved to a server of its own or to a cluster without a deploy.

Until the first target is saved here, or the import of the portal's settings ran (`install.sh --portal-settings` turns the portal's `LIVEKIT_*`, `TURN_URLS`, `TURN_SECRET` and `ICE_SERVERS` into the targets `env-livekit`, `env-turn` and `env-ice-…`, once), the portal uses the servers of its own settings, and the tab says so. From then on it uses only the targets here, within a minute of a change. A group with no target means none: with no media server, rooms connect peer to peer through the TURN server.

Each target is one line with its state (**Active**, **Draining** or **Off**), for a media server **One server** or **Cluster**, its addresses and region, and the portal's last probe, which runs every minute: **Reachable · … ms** (for a media server also its rooms and participants), **Not reachable:** with the error, **Not probed yet**, or **No probe since …** when the last probe is older than five minutes. A target in use (active or draining) that isn't reachable or isn't probed shows on [Attention](/attention).

On a line, the buttons for the other states:

- **Activate**: new live sessions may use it. Of several active media servers, a new session goes to the one with the fewest rooms at its last probe.
- **Drain** (asks first): the sessions already on it stay until they end; no new one comes. Use it before moving a media server.
- **Switch off** (asks first): nothing uses it; a session that was on it moves to another target the next time someone connects.

Click a target's name to edit it. **Remove** is in its dialog only when the target is off; it asks first and can't be undone.

### Add a media server or TURN server



1. Click **+ Add media server**, **+ Add TURN server** or **+ Add TURN entry**.
2. Fill in the **Name** (lower-case letters, digits and dashes, unique, for example `rtc-par-1`) and, if you like, **Region (optional)**.
3. For a media server: **Address for browsers (wss://)**, for example `wss://rtc.example.com`; **Server API (when not at the same host, optional)**, for example its address in our private network, `http://10.0.0.5:7880`; LiveKit's **API key** and **API secret**; and **Deployment**: **One server**, or **Cluster** for several LiveKit servers behind one address.
4. For a TURN server: **Addresses (turn: or turns:, separated by commas)**, for example `turns:turn.example.com:5349?transport=tcp, turn:turn.example.com:3478?transport=udp`, and coturn's **Static auth secret (coturn)**; the portal gives each person short-lived credentials with it.
5. For a fixed TURN entry: its addresses, **User name (optional)** and **Credential (optional)**, handed to browsers as they are.
6. Add a **Note (optional)** for the team and click **Add**. A new target starts **Active**.

Secrets are sealed and never shown again; when editing, leave the field empty to keep the saved one (**Saved: leave empty to keep it**). A target's kind can't be changed: add a new one.

### Move a media server

1. Install the new media server (below) and add it with **+ Add media server**.
2. **Drain** the old one.
3. Wait until its line shows 0 rooms.
4. **Switch off** the old one, click its name and **Remove** it.

**A media server of its own** is installed on that server from a checkout of the portal's repository: `sudo ./install.sh --roles rtc`. Its summary names the key, the file with the secret (`sudo cat /etc/academy/livekit-keys`) and the address to enter here. A **cluster** is several such servers that share their own Redis (never the platform's) and the first server's key and secret, behind one load balancer whose address is the target here. The portal's `docs/rtc-servers.md` has the whole way. On each media server, and on a portal server with LiveKit beside it, run `academy-network check`, `apply` and `confirm` once more after the update, so LiveKit's media ports open.

**Our own TURN server** comes the same way, on a machine of its own: `sudo ./install.sh --roles turn` from the portal's checkout. Its summary names the addresses for **+ Add TURN server** and the file with the secret (`sudo cat /etc/academy/turn-secret`).

These steps happen in the servers' shells; the console can't check them. Media and TURN servers then show under [Server](/server) like every other server, with the role live:

1. Their installer sets up the host probe when it gets `HOST_PROBE_CLIENT_CERT`, a copy of this console's `/etc/academy/admin/host-probe/client.crt`.
2. Add their private addresses to `LIVE_ADDRS` in the console server's `/etc/academy/roles.env` and run `sudo deploy/update.sh` in the console's checkout.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **The console has no key to seal secrets (CONSOLE_KMS_KEY): targets can't be added or changed.** | The key file is missing on the console's server; the add buttons are gone | Put `/etc/academy/keys/console-kms-key.env` back from its copy |
| **Not reachable: …** | The portal's probe failed | Check the server and its firewall; the error says what failed |
| **No probe since …** | The portal hasn't probed for five minutes | Check that the portal runs |
| **No report for …** on a relay node | The node stopped reporting | Look at its unit `academy-relay` on its server |
| **That name is taken already.** | Another target has the name | Choose another |
| **A media server or TURN server needs its secret.** | A new target without its secret | Enter the secret |
| **A target's kind can't be changed; add a new one.** | — | Add a new target |
| **Switch it off first.** | Removing a target in use | **Switch off**, then **Remove** |

## Mail

**Where:** Operations → Mail. Admins and operations change it; auditors read it.



All of the platform's mail is set here: one SMTP server or Microsoft 365, the sender, and how answers to tickets come back. The portal, the website and the console each read it and send by themselves, within 30 seconds of a change, without a restart. Nothing else sends: their settings files name no mail server.

The line at the top says how things stand: **The applications send through the SMTP server.** (or Microsoft 365), **Nothing saved yet: no application can send mail (sign-in links, invitations and notices wait).**, or **The saved way can't send:** with the reason. A red box over the tabs names each application whose last mail failed, with the reason and, where the console knows it, what to change.

Three tabs: **Sending**, **Applications** and **Answers**.

### Sending

The first box is the choice of **How the platform sends**:

- **An SMTP server**: every application connects to one SMTP server, signed in with its user name and password. TLS is required; only a server in the private network may be reached without it.
- **Microsoft 365**: every application sends through Microsoft Graph as an Entra ID app with the Mail.Send application permission.

Then the **Sender address** and the **Sender name**, and one folded part per way; its line shows what is saved, or **Not set**.

**An SMTP server**:

- **Server** and **Port**.
- **TLS**: **TLS from the start (usually port 465)**, **STARTTLS, required (usually port 587)**, or **No TLS (private network only)**. **No TLS** is only for a relay on the same machine or in the private network (127/8, 10/8, 172.16/12, 192.168/16, fc00::/7): the page warns then, and refuses it for any other server. When you type a host on this machine (such as `127.0.0.1`), the page chooses **No TLS** by itself: a local relay such as Postfix usually takes mail without TLS and refuses STARTTLS.
- **User name** and **Password**. Without a user name the server is used without signing in (a relay that knows our address). The password is sealed at once and never shown again. The server's certificate is always checked.

**Microsoft 365**: the Entra ID app's **Tenant (directory) ID** and **Application (client) ID**, the **Mailbox to send from** and the **Client secret**. The app itself is registered in Microsoft Entra (application permission Mail.Send, limited to that mailbox); the console can't check that.

The bar at the bottom says **All saved** with **Saved …** (or **Nothing saved yet**), and **Unsaved changes** while you change something; **Discard** puts the saved values back.

### Set up sending

1. Choose **An SMTP server** or **Microsoft 365**.
2. Fill in **Sender address** and **Sender name**.
3. Open the chosen way's part and fill it in.
4. Click **Save** in the bar at the bottom. With an SMTP server, the console then connects to it the way the applications will and shows the result.
5. Click **Send a test to me**. The console sends a test to your own email through the saved way and says whether it went out or why not.

**Check the connection** (SMTP, once saved) connects to the server the way the portal, the website and the console will (TLS as set, sign-in) and sends nothing. Both buttons are greyed out while there are unsaved changes. A new server or user name needs its password again; leave a secret field empty to keep the saved one.

### Applications



One folded line each for the **Admin console**, the **Portal** and the **Website**: **Sent …** when its last mail went out, **Failing since …** when its last attempt failed, or **Nothing reported yet** (it hasn't sent since its update). Open a line for the **Way** it used, **Last sent**, **Last failure** and the **Reason** (without addresses or content). A failing line opens by itself.

### Answers



Whether and how people answer a ticket by replying to its email. The console reads the mailbox every minute, writes each answer into its ticket and deletes the mail.

The choice of **How answers come back**:

- **Off**: ticket emails carry no reply address; people answer on the ticket's page.
- **A mailbox over IMAP**: the console reads the mailbox over IMAP with TLS (port 993) and deletes each mail it read. Fields: **Server**, **Port**, **User name**, **Password**.
- **A Microsoft 365 mailbox**: the console reads the mailbox through Microsoft Graph with the app under Sending → Microsoft 365, which then needs Mail.ReadWrite. Exchange Online has no IMAP with a password.
- **A mail server on this machine (Maildir)**: a mail server you install on the console's machine delivers the answers into a Maildir; the console reads and deletes them there. Field: **Maildir folder**.

For each way two more fields:

- **Address answers go to**, for example `support@academy.example.com`. Reply addresses are plus addresses of it (`support+…@…`), so the mailbox must take those.
- **DMARC check's authserv-id**: the name the server that checks DMARC writes into its Authentication-Results header. Only mails whose header from that server says `dmarc=pass` count. For Microsoft 365 it may stay empty: Exchange's own header counts.

Click **Save answers**. The line at the bottom says when the mailbox was last read and what came of it (*… answers taken, … refused*), or why the last read failed.

An answer counts only from the address the ticket's mail went to, with DMARC passed, at most 25 MB; automatic replies and bounces are dropped, and attachments are not taken (the ticket says to upload them in the portal). Refused mails are deleted too; the console's log names why, never their content.

**The mail server on this machine**, a folded part under the Maildir way, has what that server needs; the console installs nothing:

1. **Point MX at this machine**: the address's domain (or a subdomain for answers) gets an MX record to this machine; port 25 open inbound. The line under the steps says whether the MX record points here yet.
2. **Install a mail server**: Postfix, Sendmail or another, delivering the address and every plus address of it into the Maildir. The console's `docs/answers-by-email.md` has a Postfix example.
3. **Let the console read and delete**: the group `academy-admin` may read and delete in the Maildir; the command is there to copy.
4. **Check DMARC**: a milter such as rspamd or OpenDMARC adds Authentication-Results with its authserv-id and removes forged ones; enter that authserv-id above.

These steps happen in DNS and in the server's shell; the console checks only the MX record.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **The console can't seal the mail's secrets: its MAIL_SETTINGS_KEY is missing.** | The key file is missing on the console's server | Put `/etc/academy/keys/mail-settings-key.env` back from its copy; until then nothing can send |
| **The mail's secrets are still sealed with the console's old key …** | An older installation | The console seals them again at its next start, once both key files are in place |
| **The saved way can't send: TLS is required for an SMTP server outside the private network** | **No TLS** with a server on the internet | Choose STARTTLS or TLS from the start |
| A failing application, with the advice to set TLS to **No TLS (private network only)** | STARTTLS chosen for a local relay that offers none (Postfix answers 502) | Set **TLS** to **No TLS (private network only)** and save |
| The advice to use the server's submission port | The server offers no STARTTLS on this port, or doesn't speak TLS from the start on it | Port 587 with STARTTLS, or 465 with TLS from the start |
| **Enter the SMTP server's host, port and TLS mode.** | The SMTP part is incomplete | Fill it in |
| **Enter the SMTP server's password (a new server or user name needs it again).** | Server or user name changed | Enter the password |
| **Microsoft 365 needs the tenant, the app's ID and the mailbox.** or **Enter the app's client secret.** | The Microsoft 365 part is incomplete | Fill it in |
| **Save how the platform sends first (Sending).** | Answers saved before sending | Set up **Sending** first |
| **Enter the IMAP mailbox's server, port, user name and password.** | IMAP fields missing | Fill them in |
| **The last read failed (…): …** | The console couldn't read the mailbox | Check the password, the app's permission or the Maildir's rights |

## Maintenance

**Where:** Operations → Maintenance



Maintenance windows (the portal's ADR 0284): times when the portal is locked while the team works on it. During a lock nobody signs in, everyone is signed out, the portal's background work rests and nothing writes, so a restore from the backup loses no data. The console stays open. An announced window locks by itself at its start; the lock ends only when an administrator ends it. The whole way is under [Maintenance windows, from start to end](/help#maintenance-windows-from-start-to-end).

Admins, operations and auditors see the page. Admins and operations plan, announce, change and cancel windows, and set a lock's new planned end. Locking, test accounts, ending a lock and the deploy rule are for platform administrators only, each within ten minutes of a second step: **Confirm it's you** on the page (your **Password** and **Six-digit code**, then **Confirm**, or **Confirm with a passkey**); then it says until when you are confirmed. Everyone else sees a line saying so instead.

The band at the top shows the **Portal** (**Open, not locked**, or the lock's phase and since when), the **Next window** (its start and phase, or **None planned**) and the **Deploys** (**Only in a window** or **After every merge**, with how many wait). Below it three tabs: **Windows** (drafts, announced and locked windows), **Past** (ended and cancelled ones, read only) and **Settings**.

Each window is one folded line, `from – until`, with its phase, how many live sessions fall into it ("live sessions: …"), **announced** or **not announced**, and **runs past its end** when it does. A locked window is open. Inside: the team's reason, the note for everyone per language, who planned, announced, locked, ended or cancelled it and when, and the mails sent (announced, about the change, about the cancellation, about their live sessions, failed).

| Phase | What it means |
| --- | --- |
| **Draft** | Saved, not announced. A draft never locks by itself and shows nowhere outside the team. |
| **Announced** | Everyone was mailed; the portal locks at the start. |
| **Begins within the hour** | Announced, and the start is less than an hour away. |
| **Locked** | The lock is under way. |
| **Locked, testing** | The lock is under way and test accounts may sign in. |
| **Ended** | The lock was ended; the portal is open again. |
| **Cancelled** | Cancelled before it locked. |

While a window is announced or locked, a bar over every page of the console says so to the watching team; it reads again every 30 seconds. During a lock it warns that what you change in the console is lost by a restore. [Attention](/attention) lists a lock under way and announced windows.

### Plan a window



1. Click **+ Plan a window** at the top right. A dialog opens; it suggests a start three days ahead and 90 minutes.
2. Enter the **Start** and the **Planned end**, in your browser's time. The start must lie in the future, the end after it and at most 24 hours later. A window may not overlap another one that is neither ended nor cancelled.
3. Write the **Reason (for the team)**: 3 to 2,000 characters. Only the team sees it.
4. If you like, fill in the **Note for everyone (optional, plain text, no links, at most 300 characters)**, one field per language (English, Deutsch, Français, Español, Italiano, Eesti), in one paragraph. It goes to everyone, by mail and on the maintenance page.
5. Click **Save as draft**. Nothing is sent yet.

### Announce it

1. Open the draft and click **Announce and mail everyone**. The page asks first: the mail can't be called back.
2. If the start is less than 48 hours away, the page asks why at such short notice. Without a reason the window isn't announced. The reason stays in the window's record (**Short notice:**).

The **Settings** tab says how many people get the announcement: one mail per address, for accounts with a confirmed address and a membership in force. Once announced, the window locks the portal by itself at its start.

### Change or cancel it

While a window is a draft, announced or begins within the hour:

- **Change** opens its start, planned end, reason and notes, with the same rules as planning; click **Save**. Moving an announced window mails everyone told of it again. Moving an announced window to less than 48 hours ahead is refused unless it was announced with a reason for the short notice: if the work must come sooner, cancel the window and plan and announce a new one with its reason.
- **Cancel the window** asks first. Everyone told of it gets a mail that it doesn't take place.

A lock under way can't be cancelled; it is ended (below).

### Lock

An announced window locks at its start. To lock earlier (administrators):

- **Lock now** on a window asks first: everyone is signed out at once, and nobody can sign in until you end the lock. A draft also needs the reason for locking without an announcement; it is added to the team's reason. The planned end becomes at least 15 minutes from now.
- **Lock now (emergency)** at the top right, while no lock is under way, makes a window that locks at once, without an announcement. Enter the **Planned end** (it suggests an hour from now), the **Reason (for the team)** and, if you like, the notes, click **Lock now** and confirm once more. People signed in see a warning only for the minute before they are signed out.



Only one lock can be under way at a time.

### During a lock



The open window shows what the work needs:

- **Live sessions in this window**: title, organisation, host with email, start and length. Each open or locked window lists its own. Once a window is announced, the portal mails the hosts, presenters and registered participants of these sessions, in their language, that their session falls into the maintenance; a person with several such sessions gets one mail listing them. A move that brings further sessions into the window mails their people too; nobody gets it twice for one window. The hosts move or cancel their sessions themselves.
- **Is the portal quiet?**: each count before its name: **Course factory steps under way**, **Lab sessions open**, **Live sessions marked live** and **Platform jobs under way**. Until all four are 0 it says *Not quiet yet: wait until all four are 0.*; then **Quiet: nothing writes any more. Take the backup now.** A live session marked live counts too: its room closes at the lock, and what it writes should be in before the backup.
- **Backups**: backup and restore run on the server as root, never from the console, which starts nothing on the server. The steps are on the page: wait until the portal is quiet; on the server run `sudo academy-maintenance backup <window id>`; to restore, only if the change went wrong, `sudo academy-maintenance restore <backup id>`. The server refuses both unless the window is locked. **Window id** and **Backup id** each have a **Copy** button. Reload the page to see a backup listed with when it started, its status (running, done or failed), size, the start of its checksum, an error if any, and when it was restored. What a backup holds: Runbooks, [The maintenance backup](/help#the-maintenance-backup).
- **Test accounts** (administrators): click **Test accounts**, enter the addresses of accounts that may sign in during the lock to check the portal (at most 20, separated by spaces, commas, semicolons or new lines) and click **Let these accounts in**. An address without an account is refused. The phase becomes **Locked, testing**; everyone else stays out. Save an empty list to let nobody in. Test accounts aren't counted in [User numbers (DSA)](/dsa/recipients).
- **New planned end** (admins and operations): enter a time in the future and click **Show the new end**; the maintenance page shows it. When a lock runs past its planned end, its line says **runs past its end** and the maintenance page says it takes longer.

### End the lock

The lock never ends by itself. Click **End the lock and open the portal** (administrators). The page asks first: everyone can sign in again and the portal's background work starts. Without a finished backup for the window it asks once more. The window then moves to **Past**.



### Settings and deploys



The **Settings** tab shows how many people get an announcement and that it comes at least 48 hours ahead (closer only with a reason).

- **Times in the mails**: each mail names the window's times in its recipient's own time zone (the one they chose in the portal, else their device's), with the platform's zone beside them where it differs. There is nothing to set.
- **Portal deploys only in a maintenance window** (administrators; the page asks first). **Deploy the portal only in maintenance windows** switches it on: after a merge the portal is deployed only while a window is locked, or at once when the pull request's title begins with `Hotfix: `; other deploys wait, and during the next lock you run Actions → CI → Run workflow on main in the portal's repository (on the Git server, outside the console). **Deploy the portal after every merge again** switches it off: every merge into the portal's main is deployed at once (a short restart, during which nginx shows its maintenance page). **Deploys waiting for the next window** lists each waiting commit with its subject and since when.

Every step on this page goes into the console's log under [Changes](/logs/changes). An AI agent with an MCP token can only read the windows: planning, locking and ending happen on this page.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **Another maintenance window overlaps this time, or another lock is under way.** | Times overlap, or a lock runs | Choose other times, or end the lock first |
| **That time lies in the past.** | Start or new end in the past | Choose a later time |
| **Less than 48 hours ahead: give the reason for the short notice.** | Short notice without a reason | Give the reason, or plan later |
| **Locking without an announcement needs a reason.** | **Lock now** on a draft without a reason | Give the reason |
| **This window was announced already.** | Announced twice | Nothing to do |
| **This window is locked, ended or cancelled already.** | The window changed meanwhile | Reload the page |
| **This window isn't locked.** | Test accounts, a new end or ending on a window that isn't locked | Reload the page |
| **No account has one of these addresses.** | A test account's address is wrong | Correct it |
| **Confirm it's you first: your password and code, or a passkey.** | The second step is older than ten minutes | **Confirm it's you**, then try again |
| The server refuses `academy-maintenance backup` | The window isn't locked | Lock it first |

## Providers

**Where:** Operations → Providers



The service providers that receive personal data, one entry each, grouped by area. Two documents read this register:

- the **privacy policy**: its own text has the placeholder `{providers}` where the table of the active providers ticked **Listed in the privacy policy** goes, in the text's language;
- **Annex 3 part A** of the data processing agreement: the active providers ticked **Annex 3 sub-processor**.

The portal and the website read changes within half a minute. Auditors read the register (*You can read the register; admins and operations change it.*).

Each area is a folded part with its number of entries; its line says how many are active, in the privacy policy and sub-processors. The areas, in the order the privacy policy lists them: **Hosting**, **Email**, **Code lab**, **AI language models**, **Speech recognition and reading aloud**, **AI avatars and videos**, **AI pictures**, **Stock pictures**, **Translation**, **Embedded videos**, **Payments**, **Website assistant**, **Website statistics**, **Sign-in** and **Other**; within an area by position. Only areas with entries are shown.

Each entry is one line: its name, company and country; the marks **Inactive**, **Not in the privacy policy** (active, but not listed) and **Annex 3 sub-processor** where they apply; the purpose in English; the safeguard for transfers, how long the provider keeps data, and *not used for training* where ticked.

### Add or change a provider



1. Click **+ Add a provider** at the top, or **Edit** on an entry (or the entry itself).
2. Fill in the fields:
   - **Name**: the brand people know, for example the service's name. **Company**: the one the contract is with, with its **Company address (one line)**.
   - **Area**, and **Position in the area** (empty: last in its area).
   - **Where the data is processed**: a two-letter country code, for example `FR`, or `EU`.
   - **Safeguard for transfers**: **None needed: processing in the EU/EEA**, **Adequacy decision of the European Commission**, **EU-US Data Privacy Framework**, **Standard contractual clauses of the European Commission**, or **EU-US Data Privacy Framework and standard contractual clauses**.
   - **Kept by the provider (days)**: empty means **Kept as its terms allow**, `0` **Not stored**, a number *Kept up to … days*.
   - **The provider's privacy page**: an `https://` address only.
   - **Purpose**: what the provider does with the data, one sentence per language, text only, at most 500 characters. **English** is required. **Translate from English** fills in German, French, Spanish, Italian and Estonian with DeepL (set up under AI → DeepL); check and correct them before you save. Nothing is saved until you do.
   - **Not used to train its models**, **Listed in the privacy policy**, and **Active**: only active providers are shown anywhere; untick it to keep an entry on record.
   - **Annex 3 sub-processor**: the provider processes the organisations' data on the operator's behalf. Ticked, the agreement's own fields appear, in English: **Service**, **Location** and **When used** (empty: always).
   - **Data processing agreement signed on** and **Note** are internal: shown only here.
3. Click **Save**.

**Delete**, at the bottom of an entry's dialog, removes it for good after asking (to keep it on record, untick **Active** instead). Every change goes into the console's log.

:::caution
When you add, change, deactivate or delete an Annex 3 sub-processor, the page reminds you after saving: raise the revision of the agreement on the [Operator](/operator) page (**Open Operator**) and tell the organisations at least 30 days before the change takes effect (§ 8 of the agreement). **Dismiss** hides the reminder.
:::

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **Set up DeepL under AI → DeepL to translate.** beside a greyed-out **Translate from English** | No DeepL key | Set one up under [DeepL](/ai/deepl), or write the languages by hand |
| *DeepL didn't translate …* | DeepL failed for those languages | Fill them in by hand or try again |
| **Update the portal first: it keeps this (a newer migration).** | The portal is older than the console | Update the portal |
| **That is gone.** | The entry was deleted meanwhile | Reload the page |

## Proxies

**Where:** Operations → Proxies



Proxies for sites that block the server's address. The portal tries them in the listed order, each up to its monthly number of requests, only in the areas switched on and only after a block. It takes a change within a minute. Three tabs: **Proxies**, **Areas** and **Recent uses**. Auditors read; admins and operations change.

### Proxies

Each proxy is one line with **On** or **Off**, its host and port, and this month's requests against its number (*… of … this month*). On it:

- **↑** and **↓** move it up or down in the order.
- **Check** reads a test page through the proxy and shows the answer at the top of the page (*The proxy answered: …* or *The check failed: …*). The check appears under **Recent uses** too.
- **Edit** (or the proxy's name) opens a dialog: change the **Name** or the **Requests a month**, tick **On** to switch it on or off, or type a new **Address** (empty keeps the saved one), then click **Save**. **Remove** there deletes it after asking.

### Add a proxy



1. On **Proxies**, click **+ Add proxy**.
2. Enter a **Name**, the **Requests a month** (it suggests 2000: the most you want to use of the provider's plan) and the **Address** as the provider gives it, `http://user:password@host:port`.
3. Click **Add**. The proxy starts switched on, last in the order. The address is sealed and never shown again; only its host and port are.
4. Click **Check** on its line.

### Areas



Under **Areas that use proxies**, tick where proxies may be used:

- **Course factory knowledge base**: reading sources for the course factory (on by default);
- **Shop pages and pictures of materials**: product pages and pictures for material kits;
- **Link previews on the community board**.

A tick takes effect at once; there is nothing else to save.

### Recent uses



The last 30 uses: **When**, **Area** (by its name, as on the **Areas** tab), **Proxy** (*removed* for a proxy deleted since), **Address read**, **Why** (the block that made the portal use a proxy, or `check`) and **Result**.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| *The check failed: …* | The proxy refused or timed out, or its sign-in is wrong | Check the address and the plan at the provider; type the address anew under **Edit** |
| **The console can't seal secrets: its CONSOLE_KMS_KEY is missing.** | The key file is missing | Put it back from its copy |
| A proxy at its number (*… of …*) | Its requests for the month are used up; the portal skips it | Raise **Requests a month** if the plan allows, or add another proxy |

## Slack

**Where:** Operations → Slack



The platform's Slack app. Organisations install it into their workspace; people get messages and a Home tab there. The line under the title says **Set up, last changed …** or **No Slack app is set up.** Auditors read; admins and operations change.

### Set up the Slack app

1. Create the app in Slack's developer pages (outside the console; not checked here).
2. Step 1 on the page, *Enter these in the Slack app's settings.*: copy the **Event subscriptions request URL** and the **OAuth redirect URL** (each with a copy button) into the app's settings at Slack. If the page says the console doesn't know the portal API's address yet (`PORTAL_API_URL`), the next deploy copies it from the portal.
3. Step 2, *Copy the app's client ID and secrets from Slack into these fields.*: enter the **Client ID** (it looks like `1234567890.1234567890`), the **Client secret** and the **Signing secret** (each at least 16 characters).
4. Click **Save**. The secrets are sealed and never shown again. A new app needs both secrets; for the same client ID, empty secret fields keep the saved ones.

:::caution
**Remove the app** (it asks first) stops every installation in workspaces until an app is set up again.
:::

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **A new Slack app needs its client secret and signing secret.** | A new client ID without both secrets | Enter both |
| **The console can't seal secrets: its CONSOLE_KMS_KEY is missing.** | The key file is missing | Put it back from its copy |

## User numbers (DSA)

**Where:** Operations → User numbers (DSA). Admins, operations and auditors.



The average monthly active recipients of the service in the EU over the last six full months (Art. 24(3) DSA), as the Digital Services Coordinator or the Commission may ask for them. The portal counts every hour.

The large number is the average of the six full months before this one, with the months named. Under it:

- the average without the recipients whose country isn't known;
- a warning when fewer than six months are counted, naming the months missing;
- the month counting began (that month may be incomplete);
- **Download as CSV**: the method, the average and every month, for the answer.

The table has one line per month: **Month**, **In the EU**, **of them country unknown**, **Outside the EU**, **Left out (team, tests)** and when it was **Counted**. Months outside the six are greyed.

**Method**, folded at the bottom, says how the portal counts: every account that signed in during a month counts once (free learners and organisations' staff and learners alike); the platform's own team and the test accounts of maintenance windows are left out and shown apart; recipients without a known country count as in the EU, so the number errs on the high side.

### Answer a request for the user numbers

1. Open the page and check that six months are counted.
2. Click **Download as CSV**.
3. Send the average and the CSV to the authority that asked, from the contact point's address ([Operator](/operator)).

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **The portal doesn't count the DSA's user numbers yet: update it first (its migration 0379).** | The portal is too old | Update the portal |
| *Only … of the six months are counted* | Counting began recently, or the portal didn't run | Answer with the months there are, and say so |
