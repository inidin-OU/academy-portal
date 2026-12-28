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

- **An SMTP server**: every application connects to one SMTP server, signed in with its user name and password. TLS 1.3 is required; only a relay on the same machine may be reached without TLS.
- **Microsoft 365**: every application sends through Microsoft Graph as an Entra ID app with the Mail.Send application permission.

Then the **Sender address** and the **Sender name**, and one folded part per way; its line shows what is saved, or **Not set**.

**An SMTP server**:

- **Server** and **Port**.
- **TLS**: **TLS from the start (usually port 465)**, **STARTTLS, required (usually port 587)**, or **No TLS (this machine only)**. **No TLS** is only for a relay on the same machine (`localhost`, 127/8, `::1`): the page refuses it for any other server, also one in the private network. Every connection with TLS uses TLS 1.3 with the post-quantum key exchange X25519MLKEM768 first (console ADR 0030): a server that offers only TLS 1.2 is refused, and one that can't do the post-quantum key exchange falls back to X25519 and is named in the console's log. When you type a host on this machine (such as `127.0.0.1`), the page chooses **No TLS** by itself: a local relay such as Postfix usually takes mail without TLS and refuses STARTTLS.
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



One folded line each for the **Admin console**, the **Portal** and the **Website**: **Sent …** when its last mail went out, **Failing since …** when its last attempt failed, or **Nothing reported yet** (it hasn't sent since its update). Open a line for the **Way** it used, **Last sent**, **Last failure** and the **Reason** (without addresses or content). A failing line opens by itself. Every single message, with its result, is in [Mail log](/logs/mail) under Logs (the recipient's domain only, 30 days).

### Answers



Whether and how people answer a ticket by replying to its email. The console reads the mailbox every minute, writes each answer into its ticket and deletes the mail.

The choice of **How answers come back**:

- **Off**: ticket emails carry no reply address; people answer on the ticket's page.
- **A mailbox over IMAP**: the console reads the mailbox over IMAP with TLS 1.3 (port 993) and deletes each mail it read. Fields: **Server**, **Port**, **User name**, **Password**.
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
| **The saved way can't send: TLS is required for an SMTP server that isn't on this machine** | **No TLS** with a server that isn't on this machine, in the private network too | Choose STARTTLS or TLS from the start |
| The advice that the server offers only TLS 1.2 or older | The server can't do TLS 1.3, which the platform requires | Ask the provider for TLS 1.3, or use another server or Microsoft 365 |
| A failing application, with the advice to set TLS to **No TLS (this machine only)** | STARTTLS chosen for a local relay that offers none (Postfix answers 502) | Set **TLS** to **No TLS (this machine only)** and save |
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
