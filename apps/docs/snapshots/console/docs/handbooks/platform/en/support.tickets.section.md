## Tickets

**Where:** Support → Tickets



Support tickets in the platform's queue: from organisations' administrators, from free learners, handed on by organisations, and reported messages. An organisation's own queue stays with its administrators and isn't shown here.

### The list

- **Show** filters by status: **Not done** (everything not resolved or closed; the start), **All**, **New**, **In work**, **Waiting**, **Resolved**, **Closed**.
- **Category** shows one kind, or **All**: **Question**, **Problem**, **Access**, **Billing**, **Content**, **Other**, **Reported message** (a message reported in the portal), **Server** (an alert the portal or the console filed itself, an AI outage among them), **Complaint**, **Data protection notice** (a platform account restricted processing or had it lifted) and **Request or instruction about data**. **Reported message**, **Server** and **Data protection notice** are filed by the portal or the console, never chosen by a person.

Urgent and high tickets come first, then the most recently changed. Each line shows the number, the subject, the status, the priority (**Low**, **Normal**, **High**, **Urgent**), the category, **Handed on by the organisation** where that applies, **Answer overdue** or **Solution overdue** when a deadline has passed, the reporter and organisation, and when it last changed. Click a ticket to open it. **No tickets.** when none fits.

### Opening a ticket for an account

For someone who can't sign in, and so can't open a ticket in the portal, and who wrote by email or through the website. Admins and support:

1. Click **Open a ticket for an account** at the top of the list.
2. Enter **The person's email, exactly as they wrote it**, a **Subject**, the **Category** (**Access** to start with) and **Your first message to them**.
3. Click **Open the ticket**.



If a platform account has that address, the ticket opens in the platform's queue in its name, with your message as the first answer, and the person is emailed: they can answer by email, or in the portal once they can sign in. Then work from that ticket (*A platform account from its ticket* under People). If no platform account has the address, nothing is opened and nobody is emailed. Either way the page says the same: **Done. If a platform account has this address, its ticket is in the list and the person has been emailed.** An organisation's account with that address is never taken: its organisation helps it. The console's log keeps who opened a ticket and for which account, never the address typed.

### A ticket's page

**Where:** Support → Tickets → a ticket



**All tickets** at the top leads back. The conversation fills the page: the reporter's messages (**Reporter**), the organisation's (**Organisation**), the platform team's (**Platform team**, with the name of who wrote), and internal notes on a yellow background (**Internal note**). Attachments are listed under **Attachments (open them in the portal)** with their size. A click opens the file in a new tab through a link the console signs, valid five minutes; the portal sends the file from its store.

Beside it (below it on a small screen):

- **Reporter**: name and email. For a data protection notice also **Open the person's data protection view**.
- **Organisation**, or **No organisation**.
- **Who is on it**, or **Nobody**.
- **Page**: the portal page the ticket was sent from.
- **SLA**: **Answer by …** and **Solve by …** while they count.
- **Rated … of 5** with the reporter's comment, once rated.
- **Merged into #…** with a link, when it was merged.
- **Change**: status, priority and who is on it, and **Merge…**.
- **Platform log**, folded: every change with when and who: **Opened in the … queue**, **Status: …**, **Priority: …**, **Assigned** (someone was put on it; the portal's log of the ticket says so too, without naming who), **Nobody is on it** (taken off again), **Handed on to the platform**, **Merged with #…** and **Rated … of 5**.

Operations and auditors read the page and see **You read tickets; handling them is for support.**

### Answer a ticket

1. Read the conversation. For an access or account question, make sure who the person is before you act.
2. Write under **Answer**, or click **Prepared answers** and **Use** one.
3. Tick **Internal note (the reporter doesn't see it)** for a note to the team instead.
4. Click **Send**.
5. If the status should change (for example to **Waiting for the reporter**), set it under **Change** and click **Save**.

The reporter sees the answer under Help in the portal and gets an email about it, as from the portal's own team. A note sends nothing. The first answer stops the answer deadline and puts a **New** ticket **In work**. A line at the top then says how the email went: **The portal is emailing the reporter…**, **The reporter was emailed.**, or **Nobody was emailed: the reporter's membership was erased.** If the mail failed, the answer stands anyway: **The answer is saved, but the reporter's email failed: …**; the console tries the mail again.

### Prepared answers



**Prepared answers** under the answer field (with their number) opens them in a dialog, each with its title and the start of its text.

- **Use** adds the text below what you wrote in **Answer** and closes the dialog.
- To save what you have written in **Answer** as a new one, enter a **Title** and click **Save as prepared answer**.
- **Remove** deletes one at once.

The prepared answers are the platform team's, shared by everyone who handles tickets. **No prepared answers yet.** before the first.

### Status, priority and who is on it

Under **Change**, set the **Status** (**New**, **In work**, **Waiting for the reporter**, **Resolved**, **Closed**), the **Priority** (**Low**, **Normal**, **High**, **Urgent**) and **Who is on it**, then click **Save**. A new status reaches the reporter by email (**The change is saved, but the reporter's email failed: …** when it couldn't go out). The priority sets the deadlines (see [A ticket's life cycle](/help#a-ticket-s-life-cycle)).

**The console's administrators and support can be put on a ticket. The portal emails the one on it about the reporter's answers, or everyone of them while nobody is on it.**

### Merging



When the same person opened two tickets about one thing:

1. Open the ticket that should go.
2. Click **Merge…** under **Change**.
3. Enter the other ticket's number under **Merge into ticket number**.
4. Click **Merge** and confirm: **Merge this ticket into #…? Its messages move there and this one closes.**

Its messages and attachments move to the other ticket, this one is **Closed** with **Merged into #…**, and the page opens the other ticket. Both logs show **Merged with #…**. Only another ticket of the same person in the platform's queue can take it in, and neither may be merged already.

### A ticket handed on by an organisation



The organisation's administrators hand a ticket on from their queue in the portal. It comes in as **New**, with nobody on it and fresh deadlines, the badge **Handed on by the organisation**, and **Handed on to the platform** in the log. The conversation shows what the member and the administrators wrote. The organisation's administrators keep reading it and see the platform team's answers. The console can't hand a ticket back: answer it and resolve it here.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **Only another ticket of the same person in the platform's queue can take this one in.** | Another person's ticket, the same ticket, or one of them is merged already | Check the number; otherwise answer both tickets |
| **That is gone.** | No ticket of the platform's queue has this number or id | Check the number |
| **That person doesn't handle the platform's tickets.** | The person isn't admin or support, or is disabled | Choose someone else under **Who is on it** |
| **The answer is saved, but the reporter's email failed: The mail server refused the message. Try again later.** | The platform's mail didn't take it | Look at [Mail](/mail); the console tries again |
| **Nobody was emailed: the reporter's membership was erased.** | The reporter left the organisation | Nothing to do; the answer stays on the ticket |
| An attachment doesn't open | The link is older than five minutes, or the portal can't reach its store | Click it again; look at [Server](/server) |

## Community

**Where:** Support → Community



The platform's community areas: the general areas every platform account sees in the portal. Here the team decides their reports, mutes and unmutes people and names the moderators who keep order in the portal. The portal tells the people concerned (statements of reasons). Creative Space rooms are moderated by their owners and trainers, an organisation's areas by its administrators: neither shows here.

### Reports

Each open report of a post in a general area: the area, the topic and when; **Notice (Art. 16 DSA)** when the report is also a report under the Digital Services Act (it then shows under [Content moderation](/moderation) too); the post, or **(deleted)**; **Author** with the email; **Reported because** with the reporter's reason and name. **No open reports.** when there are none.



To decide a report:

1. Click **Decide** under it.
2. Choose the **Decision**: **Keep the post**, **Hide the post** or **Remove the post for good**.
3. Write **Why (the author reads this; 10 characters or more to hide or remove)**.
4. Choose the **Ground**, **Terms of use** or **The law**, and name **The rule or provision (optional)**.
5. Click **Decide**, or **Cancel**.

**One decision settles every report of the post and its notices. Hiding or removing sends the author a statement of reasons.** A removed post can't be brought back.



To mute the author of a reported post in its area (a report of a deleted account's post has no author to mute):

1. Click **Mute the author** under the report. The form says "Mute … in …: no posts there until the end."
2. Set **For days** (1 to 365; 7 to start with) and, if you like, **The rule or provision (optional)**.
3. Write **Why (the author reads this)**.
4. Click **Mute the author**, or **Cancel**.

"The portal mutes them and sends the statement of reasons. A moderator can't be muted." The person then shows on the **Muted** tab. Muting doesn't decide the report: decide it as well.

### General areas



The form at the top makes a new area: **Title**, **Description**, **Only moderators open topics** (for announcements), **Questions (an answer can be the solution)**, then **Make the area**. There are at most 100 general areas. The list shows each area with **… topics**, **Only moderators open topics** where set, and **archived**. **Archive** archives an area; **Open again** undoes it.

### Muted



The people muted in a general area: who, in which area, **until …** and why. The team mutes from a report (above), moderators in the portal; the person gets a statement of reasons either way. **End the mute** here lets the person post again. **Nobody is muted.** when nobody is.

### Moderators



**Platform accounts that moderate the general areas' content in the portal (hide posts, mute people). They are no part of the console's team.** Each with name, email and **since …**.

To name a moderator:

1. Make sure the person has a platform account (no organisation of its own) with a second step: an authenticator app or a passkey.
2. Enter the **Email of a platform account** and click **Add**.

**Remove** takes someone out after asking: **Take … out of the moderators?** **No moderators yet.** before the first.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **No platform account has this email. …** | The email belongs to an organisation's account, or to nobody | Ask for the person's platform account |
| **This account has no second step yet (authenticator app or passkey). …** | Moderators need one | The person sets it up under My account in the portal; then add them again |
| **Say why, in 10 characters or more: the author is told.** | Hiding and removing need a reason | Write the reason |
| **A moderator of the community can't be muted: take them off the list first.** | The author is one of the moderators | Remove them under **Moderators** first, if the mute is meant |
| **There are 100 general areas already.** | The limit | Archive or reuse an area |
| **This report is decided already.** | Someone decided it, maybe a moderator in the portal | Reload the page |
| **The portal is still working on the last request about this.** | A decision is on its way | Wait a moment |

## Data protection

**Where:** Support → Data protection



Consents, restrictions and objections across the platform, counted without names. A person's own state is under People → **Data protection** (see [A person's data protection view](/help#a-person-s-data-protection-view)). No purpose is needed: nobody's data is opened.

- The figures at the top: **Consents in force**, **Accounts restricting processing**, **Objecting to profiling** and **Open privacy tickets** (marked when there are any).
- **Consents per kind**: per **Kind** how many are **In force** and **Ended**, how many were **Given, 30 days** and **Ended, 30 days**, and **How they ended** (by the person, a newer text, words not on record, the unsubscribe link, erasure).
- **Restrictions and objections**: how many accounts restrict processing and object to profiling; **By purpose** and **By ground**; and for the platform's own accounts how many are restricted, the platform's open exceptions, and its liftings announced or in effect.
- **Privacy tickets**: how many of the data protection notices in the platform's queue are open. **Show the privacy tickets** opens [Tickets](/tickets) with the category **Data protection notice**.

## Retention

**Where:** Support → Data protection → Retention



How long the platform keeps its own data, what goes next and when, and the portal's daily sweep. Counts only: the sweep and this page name nobody. Read only. The organisations set their own periods for their data in the portal; the periods here are the portal's and change only with a new portal version.

The figures at the top: **Last run** (its date, and **the daily run** or **a run by hand**; marked when something failed), **Accounting archive records** (with the oldest's date) and **Due now, all kinds**.

### Plan

One folded line per kind of data, with **Kept**, **Then** and what is due. Open one for **Basis** (the law or reason), **Kept** (and from when: **after the last sign-in**, **after the end of the financial year**, **after it was made**, **after closing**, **after it came in**, **after the request** or **after it was last seen**), **Then**, **Done by** and **Next**.

| **Data** | **Kept** | **Then** | **Done by** |
| --- | --- | --- | --- |
| **Inactive free accounts** | 24 months after the last sign-in, **email 30 days before** | **erased** | **the portal's daily sweep** |
| **Orders, invoices, payment records** | 7 years after the end of the financial year | **locked (accounting only), then deleted** | **the portal's daily sweep** |
| **Server and access logs** | 30 days | **deleted** | **the server (set by each deploy)** |
| **AI usage records (no content)** | 13 months | **deleted** | **the portal's daily sweep** |
| **Companion conversations** | **no fixed period** | **until the person deletes it, at most with the account** | **the person** |
| **Support tickets (platform queue)** | 3 years after closing | **deleted** | **the portal's daily sweep** |
| **Declarations to cancel or withdraw** | 3 years after it came in | **deleted** | **the portal's daily sweep** |
| **Error events (errors and warnings, no content)** | 90 days after it was last seen | **reduced to its counts** | **the portal's daily sweep** |
| **Backups** | 12 months | **overwritten** | **the backups** |
| **A deleted account** | 48 hours after the request | **erased** | **the erasure** |

**Next** shows, from the sweep's last run, what is due now (**due now: …**), within 30 days, and the earliest date. For inactive free accounts also **mailed, waiting for their date: … · to be mailed within 30 days: …**, and for each kind what went in the last run. Kinds the sweep doesn't do say **not the sweep's**; before the sweep's first run, **after the next run**.

A free account nobody signed in to for 24 months gets an email 30 days before and is then erased; signing in once keeps it. Organisations' own accounts are never touched, and the sweep leaves restricted accounts alone. Invoices and payment records of erased people stay in the accounting archive, which only accounting reads ([Accounting archive](/finance/archive)).

### Runs



**Last run**: **Finished … (the daily run).** and the counts of what went (**accounts erased**, **accounts mailed**, **accounting records**, **AI usage records**, **AI outage entries** (the lines of [AI outages](/logs/ai-outages) that went with them), **tickets**, **declarations**, **kinds of errors reduced to their counts** (the kinds of [Errors and events](/logs/events) not seen for 90 days)), and **Failed, tried again tomorrow: …. The portal's log says why.** when a kind failed. Then the accounting archive's size. **The last runs** lists the runs with their counts (**nothing due** when nothing went) and **… failed**. **The sweep hasn't run yet.** on a fresh installation.

A kind that keeps failing needs the server looked at: the portal's log says why.

## Stuck deletions

**Where:** Support → Data protection → Stuck deletions



Deletions the portal couldn't finish yet: files of erased people the store refused, and erasures a restored backup undid that the portal couldn't run again. Ids, counts and codes only, never names. The portal keeps trying by itself; nothing here needs doing unless something stays stuck.

### Files

**Files of erased people**, with the figures **Waiting to be deleted** (every file still queued), **Failed at least once** and **Failed 5 times or more** (**The platform's team got a ticket.**). Then one line per kind of file with failures:

- **Kind of file**: **Profile photos**, **Proofs of external training**, **Assignment files**, **Mentoring files**, **Course covers**, **Course handouts**, **Videos**, **Presentations**, **Diagrams**, **SCORM packages**, **Learning packages**, **Files shared in live sessions**, **Translated documents**, **Lab saved states**, **Ticket attachments** or **Other**; **Ticket filed** when a ticket was opened about it.
- **Files** (in red in brackets: how many failed five times or more), **Attempts** (the most), **First try**, **Last try** and **Next try**.

The portal tries again, less often each time, at most hourly. **No file failed.** when nothing is stuck.

### Restored erasures



**Erasures to run again after a restore**: **The portal keeps a copy of the erasure log outside the database. After a restore it runs again every erasure the copy has and the database doesn't.** One that didn't work shows here with its **Erasure log entry** (**Membership**, **Account** or **Organisation**, and its id), its **Status** (**Running**, **Failed, tried again**, or **Handed to the platform job** with the link **Job**), **Attempts**, **First try**, **Last try**, **Next try** and the **Error** code. **Ticket filed** when the team got its urgent ticket. **None waiting.** when all ran.

### Retry now

**Retry now** (admins and operations) sets them due at once; the portal tries them within ten minutes. On **Files** it stands on each kind's line, with **Retry all now** for every kind; on **Restored erasures** once for all. The line then says **… set due again.** It changes nothing else.

:::tip
Retry only after the cause is fixed, for example once the object store is reachable again. Otherwise the next try fails like the last; the portal's log says why.
:::
