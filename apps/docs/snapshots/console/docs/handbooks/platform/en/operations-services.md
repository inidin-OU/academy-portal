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

[Live](operations-services.live.section.md)

[Proxies](operations-services.proxies.section.md)
