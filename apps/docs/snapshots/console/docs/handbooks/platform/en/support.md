---
title: "Helping people"
area: support
order: 4
---

The Support pages are where the platform team helps the people on the platform: it finds a person and acts on their account, writes to people, answers the tickets of the platform's queue, keeps the platform's community areas in order and handles the platform's data protection duties. Reports of illegal content and organisations' mascots have a page of their own in this handbook, under [Content moderation](/moderation).

Admins and support act on these pages. Operations and auditors open the same pages and read them without the buttons. One button is different: **Retry now** on [Stuck deletions](/privacy/erasures) is for admins and operations.

## How it fits together

### Who comes to the platform team with what

The portal sends each request to the people who can decide it. Members of an organisation go to their own organisation first; the platform team only sees what is the platform's.

| Who asks | Where their ticket goes | What the platform team sees |
| --- | --- | --- |
| A member of an organisation (learner, trainer, mentor) | The organisation's own queue: its administrators answer in the portal | Nothing, unless the organisation's administrators hand the ticket on |
| An organisation's administrator | The platform's queue | The ticket, under [Tickets](/tickets) |
| A free learner (a platform account without an organisation) | The platform's queue | The ticket |
| Anyone with a complaint | Always the platform's queue, at least **High** | The ticket, category **Complaint** |
| The portal itself | The platform's queue | A **Reported message**, a **Server** alert or a **Data protection notice** |
| The console itself | The platform's queue | A **Server** alert: a restore check, the malware scanner, or an AI chain that failed on every model ([AI outages](/logs/ai-outages)) |

So a member who writes "my lab does not start" reaches their organisation's administrators. If they can't solve it, they hand it on, and it arrives in the platform's queue as **New**, marked **Handed on by the organisation**. Support acts on a member's account only on the organisation's instruction (see [Person actions](/help#person-actions)).

The platform team works its tickets only in this console. The portal shows people their own tickets under Help, and an organisation's administrators their queue and what they handed on. The platform team doesn't answer by email: answer on the ticket's page.

### A ticket's life cycle

| Status | What it means | How it gets there |
| --- | --- | --- |
| **New** | Nobody has answered yet | A ticket is opened, or an organisation hands one on |
| **In work** | The platform team is on it | By itself with the first answer the reporter sees, or set by hand |
| **Waiting for the reporter** | The team asked something and waits | Set by hand; its deadlines don't count while it waits |
| **Resolved** | The team thinks it is solved | Set by hand; the reporter may rate it from 1 to 5 in the portal |
| **Closed** | Done | Set by hand, or by merging it into another ticket |

Every ticket has two deadlines, counted from when it was opened, by its priority:

| Priority | Answer by | Solve by |
| --- | --- | --- |
| **Urgent** | 1 hour | 8 hours |
| **High** | 4 hours | 24 hours |
| **Normal** | 8 hours | 72 hours |
| **Low** | 24 hours | 7 days |

The first answer the reporter sees stops the answer deadline; an internal note doesn't. When a deadline passes, the ticket shows **Answer overdue** or **Solution overdue**. **Resolved** and **Closed** tickets have no deadlines.

Every answer and every change of status reaches the reporter by email. The console sends these mails itself, in the reporter's language (English when they have none set), through the platform's mail ([Mail](/mail)). New tickets go by email to everyone in admin and support. When the reporter answers, the one who is on the ticket gets an email, or everyone in admin and support while nobody is on it. Where answers by email are switched on under [Mail](/mail), the reporter can also answer by replying to the email; the answer lands on the ticket.

Three years after it was closed, the portal's daily sweep deletes a ticket of the platform's queue with its attachments (see [Retention](/privacy/retention)).

### Messages

[Messages](/messages) are not tickets. They are conversations the platform team starts with one person, or with many at once as an announcement. The person answers in their messages in the portal. There is no email: people see the unread count in the portal. Write a message when the team has something to say; answer the ticket when the person asked.

### Data protection rights

People use their rights themselves in the portal, under My account → My data: they download a copy of their data (access), correct it, restrict processing (Art. 18 GDPR), object to profiling (Art. 21 GDPR) and delete their account (erasure). The console never sets, widens or narrows a restriction and never deletes an account for the person. What the platform team does:

- **Access and erasure asked for by email or ticket**: point the person to My account → My data, as the prepared answer "Copy of your data" does. A request or an instruction about an organisation's data comes as a ticket of the category **Request or instruction about data**; an organisation's erasure on instruction is handled under Organisations → [Erasures](/organisations/erasures).
- **Restriction of a platform account**: for an account without an organisation of its own the platform is the controller. A new restriction, or its end, arrives as a **Data protection notice**. Support reviews it and may record an exception or announce the lifting ([Deciding on a platform account's restriction](/help#deciding-on-a-platform-account-s-restriction)). An organisation's own accounts are decided by its administrators in the portal.
- **Removing a member from an organisation** on the organisation's instruction ([Person actions](/help#person-actions)).
- **Erasures that didn't finish** are watched under [Stuck deletions](/privacy/erasures).

### Retention and the daily sweep

How long the platform keeps its own data is the portal's plan; [Retention](/privacy/retention) shows it read only. Once a day the portal's sweep deletes or erases what is due: inactive free accounts (after an email 30 days before), accounting records seven years after their financial year, AI usage records after 13 months (with them the AI outages of the Logs area), platform tickets three years after closing, declarations to cancel or withdraw after three years. It keeps counts only and names nobody. Server logs, backups, the person's companion conversations and an account's erasure are done by others, as the plan says.

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Admin | Every Support page | Everything here; only admins block organisations' mascots |
| Support | Every Support page | Person actions, messages, tickets, community, restriction decisions, reports and measures |
| Operations | Every Support page | **Retry now** on Stuck deletions, the organisations' deadline for reports |
| Auditor | Every Support page | Nothing |

Opening a person's data needs a purpose, which the console's log keeps ([Platform log](/logs/platform); admins and auditors also find it under [Data access](/logs/access)).

## People

**Where:** Support → People



Everyone in every organisation: find someone by email, name or organisation, open them, and act on their account. The same people show, organised differently, under [Organisations](/organisations).

A platform account (without an organisation) isn't found here: support opens it from the ticket the person reported (see *A platform account from its ticket* below). Admins and auditors see every platform account under [Accounts](/accounts).

### Why you open people's data



Before you search, open someone's data protection view or act on someone, fill in **Why you open people's data**. The purposes to choose from:

- **The person asked for help**: a question or problem the person brought.
- **Sign-in help the person asked for**: a lockout, a lost second step, an access link.
- **A data protection request**: a request under the GDPR, or a **Data protection notice** ticket.
- **Security or suspected misuse**: an account that may be taken over or misused.
- **A legal duty or an authority's request**: a report under the Digital Services Act, an order of an authority.
- **A fault on the platform**: you look at someone's data to find a fault.
- **Checking the team's work**: you check what someone of the team did.
- **Something else (say what)**: anything else; **In a few words** then needs at least ten characters.

1. Choose the **Purpose** (it starts at **Choose…**).
2. Enter the **Ticket number** when you work on a ticket of the platform's queue.
3. Without a ticket, say **In a few words** why, at least five characters (for example "lost phone, asked by email").

The line below the fields says **Stated. It goes with everything you do on this page.** once it is complete; until then it says what is missing, and **Find** and the buttons stay off. Click **Done** and the form folds to one line with the purpose, the ticket and **Change**. Change the purpose when your reason changes.

The purpose goes with everything you do on the page. The console's log keeps it with whom it touched: for a search, the people it found, never the term you typed (it may name someone who isn't on the platform). The search term and the purpose travel in the request's headers, never in the page's address, so no server log keeps them. Opened from a ticket (a link with the ticket's number), the page fills in **The person asked for help** and the ticket for you, for a **Data protection notice** **A data protection request**.

:::note
There is no second person in the team to check what you do. Instead the purpose is recorded, and the person is emailed about every change support makes to their account.
:::

### Finding someone

1. State the purpose.
2. Type at least two characters of an email, a name or an organisation into **Email, name or organisation (at least 2 characters)**.
3. Click **Find**.

At most 50 people in organisations, found by email, name or organisation. Each line shows the name, the status, **Customer** when the person is one of the organisation's customers, the email, the organisation and **Last sign-in …** (or **Added …** when they never signed in). The status is **Invited** (never signed in), **Active** (has signed in) or **Deleted** (removed from the organisation). **Nobody matches.** means nothing was found.

### A platform account from its ticket

Support acts on a platform account only from a ticket that account reported. A few words as the purpose don't do.

1. Open the ticket under [Tickets](/tickets). Beside **Reporter**, click **Open the account** (for a **Data protection notice**: **Open the person's data protection view**).
2. People opens with the ticket filled in as the purpose and the box **The account of the ticket**. Click **Open the account**.

The account opens with the tabs **Overview** (what it registered with: name, email, registered, status, plan, second step), **Support actions**, **Pro**, **Data protection** and **Measures**. The console's log keeps the opening with the ticket. When the ticket wasn't reported by this account (a member of an organisation who wrote to the platform), only its data protection view opens.



Someone who can't sign in can't open a ticket in the portal. Open one for them first (*Opening a ticket for an account* under Tickets), then work from it.

### Pro by hand

On the tab **Pro** of an account opened from its ticket:

1. Click **Give Premium**.
2. Set **Until (empty: until ended)** and a **Note** (why).
3. Click **Give Premium** in the dialog.

**Change Premium** (then **Save**) changes what the team gave; **End Premium** stops it and asks first. A bought subscription stays and can't be changed here. The console's log keeps each change with the ticket.

### A person



Click a line to open the person in a dialog. Its tabs:

- **Overview**: **Organisation**, **Roles**, **Sign-in**, **Status**, **Last sign-in** and **Added**. **Sign-in** lists how they sign in: **Has a password**, **Two-step sign-in on**, **Signs in with …** and the providers (for example microsoft or google), or **Signs in through their learning platform** when they have no portal account. **Write a message** opens [Messages](/messages) with a new conversation to the person.
- **Support actions**: the buttons below. Only for admins and support, and not for a deleted person.
- **Data protection**: the person's data protection view. It opens with the button **Data protection**, so the opening is logged with the purpose you stated at that moment.
- **Measures**: the platform's measures on the account and the statements of reasons the person received. It opens with the button **Measures**. See Content moderation → Measures on a person.

When the purpose isn't stated yet, the dialog shows the purpose form above the tabs and says **State the purpose at the top of the page first.**

### Person actions



The buttons on **Support actions**. **The portal does what you ask here with its own sessions and mail, and emails the person what was done, with a way to report it if they didn't ask for it.** Each button asks first in a small dialog; while the portal works, **The portal is on it…** shows, then the outcome.

For a member of an organisation the organisation decides: support acts only on its instruction. The yellow box says so. Before the buttons work:

1. Put the number of the ticket one of the organisation's global administrators opened into the purpose's **Ticket number**. The portal checks it: open, in the platform's queue, opened by a global administrator of that organisation.
2. When no administrator can be reached, tick **No administrator of the organisation can be reached** instead and say in **How you checked you may act (at least 30 characters, kept in the organisation's log and emailed to its administrators)** how you checked it.
3. Confirm it's you with your **Password** and **Six-digit code**, or a passkey: **Steps on a member of an organisation need a fresh second step.** While a confirmation holds, the box says **Confirmed until …** instead.

Until then the line says **Give the organisation's ticket in the purpose, or how you checked it without one.** The organisation's audit log keeps each step with the ticket or your note, and its global administrators get an email. A platform account needs no instruction, but its own ticket: the buttons stay off with **Act on a platform account from the ticket it reported: give its number in the purpose above.** until it is there.

| Button | What happens |
| --- | --- |
| **Sign out everywhere** | Every session of the person ends. The person is emailed about it. |
| **Lift sign-in lockout** | The person can try to sign in again. The person is emailed first; if that email can't go out, the lockout stays. |
| **Email an access link** | The portal emails the person a one-time link back in: a new invitation when they never signed in, a password reset link, or a sign-in link. The outcome line says which. |
| **Reset second step** | Their authenticator and recovery codes are removed and their sessions end; they set it up again at their next sign-in. Shown only when they have a second step. The person is emailed first; if that email can't go out, nothing is reset. |
| **Remove from the organisation** | Members only. Their membership is erased; what they made stays, without their name. Their account goes too when nothing else needs it. The person is emailed at the address they had. Refused for the organisation's last global administrator. |

The email says what support did and when, names the ticket number if you gave one, and has a button to report it if the person didn't ask for it. Such a report reaches the platform's tickets as a **Complaint**. When the email to someone signed out or removed couldn't go out, the outcome adds **The person could not be emailed about it; tell them another way.**

:::caution
Lift a lockout or reset a second step only once you know it is really them. Removing someone from an organisation can't be undone.
:::

:::note
An access link only ever goes to the person's email. You never see it, so you can't pass it on.
:::

#### Reset the second step of an organisation's member

1. Open the ticket the organisation's global administrator opened, and check in it that the person asked.
2. On People, choose **Sign-in help the person asked for**, enter that ticket's number, click **Done**.
3. Find the person, open them, go to **Support actions**.
4. Confirm it's you with password and code in the yellow box.
5. Click **Reset second step** and confirm. When the outcome says it is reset, answer the ticket.

### A person's data protection view



The tab **Data protection**. The first line says whose it is: **A platform account: the platform is the controller of its own processing and decides on its restriction here.**, or **An account of …: its administrators decide on its restriction, in the portal. Shown here only.**, and **Member or learner at: …**. Then, each folded to one line that opens on a click:

- **Restriction of processing (Art. 18 GDPR)**: **Not restricted.**, or since when and on which ground the person restricted, and which purposes. The grounds are **accuracy contested (a)**, **unlawful processing (b)**, **needed for legal claims (c)** and **objection pending (d)**. The purposes are **AI processing**, **Evaluating learning**, **Reminders and notifications**, **Course work** and **Messages**. Below them the decisions:
  - **The platform's decisions** (platform accounts only): **Still restricted where the platform processes: …**, or **Nothing is restricted any more where the platform processes.**; each **Exception** with its purpose, ground, since when, who recorded it and the reason; a lifting with **Lifting announced on …; it takes effect on ….** or **Lifted since …**.
  - **Decisions of …** an organisation, for the processing in it, made by its administrators. For an organisation's account the view adds **The platform records no exceptions or liftings for an organisation's account.**
- **Objection to profiling (Art. 21 GDPR)**: **No objection.**, or **Objected on …: no learning estimates, adaptive path or recommendations from behaviour.**
- **Consents**: how many are in force and withdrawn, then each one, marked **In force** or **Ended**, with its kind, organisation, text version, when it was given and, once ended, when and how. The kinds are **Keeping speaking recordings**, **Public photo**, **Public trainer page**, **Organisation's offers by email** and **Course recommendations by email**. They end **by the person**, **given again to a newer text**, **switched off: words not on record** (the words agreed to weren't kept, so the consent no longer counts), by the **unsubscribe link** or by **erasure**. **No consents on record.** when there are none.
- **Recipients told (Art. 19 GDPR)**: whom the portal told of a **Correction**, **Erasure**, **Restriction** or **Restriction ended**: the organisation or **the platform**, when, and the ticket. **Nobody told yet.** when nobody was.
- **History**: the last changes: **Restricted**, **Restriction lifted by the person**, **Restriction changed**, **Objected to profiling**, **Objection withdrawn**, **Exception recorded**, **Exception ended**, **Lifting announced** and **Lifting taken back**, with the purposes and by whom.

Opening the view is recorded with the purpose. It keeps the purpose it was opened with; to record a new purpose, close the person and open them again.

### Deciding on a platform account's restriction

Only the person restricts, widens or narrows a restriction, in their account. For a platform account support reviews it and decides here, with the buttons under the restriction. Every decision is mailed to the person, who sees it with your reason under My account → My data.



To record an exception, when one of the grounds of Art. 18(2) applies to one purpose:

1. Click **Record an exception (Art. 18(2))**. A dialog opens.
2. Choose the **Purpose** (only those still restricted).
3. Choose the **Ground**: **the person's consent**, **legal claims**, **protecting another person's rights** or **important public interest**.
4. Write the **Reason (10 to 2000 characters, shown to the person)**.
5. Click **Record the exception** and confirm. The line says **The exception is recorded; the person was emailed.** That processing goes on where the platform processes.

**End the exception** under an exception restricts that purpose again at once: **The exception has ended; that processing is restricted again.**

To lift the restriction, when its ground no longer applies:

1. Click **Lift the restriction (Art. 18(3))**.
2. Write the **Reason (10 to 2000 characters, shown to the person)**.
3. Click **Announce the lifting** and confirm. The person is emailed first, with your reason; if that email can't go out, nothing changes. The line says **The lifting is announced; the person was emailed.**
4. It takes effect 7 days later. **Take the lifting back** undoes it, before or after it took effect: **The lifting is taken back.**

:::caution
These are legal decisions about a person's data. Record an exception only where a ground of Art. 18(2) really applies to that one purpose, and lift only when the ground of the restriction no longer applies.
:::

#### Handle a data protection notice

1. Open the ticket (category **Data protection notice**) on [Tickets](/tickets).
2. Click **Open the person's data protection view** beside **Reporter**. People opens with the ticket as the purpose and the box **The person of the privacy ticket**.
3. Click **Open data protection**, then **Data protection**.
4. Check the restriction. Record an exception or announce the lifting only where it is needed.
5. Answer the ticket, or set it to **Resolved**.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **Find** stays off | The purpose isn't complete | Choose a purpose and give a ticket number or five characters (ten for **Something else (say what)**) |
| **There is no ticket with this number in the platform's queue.** | The number is wrong, or the ticket is in an organisation's queue | Use the number of a ticket of the platform's queue, or write a note instead |
| **Not done: This needs the organisation's instruction: …** | A member of an organisation, without the organisation's ticket or note | Give the global administrator's ticket, or tick **No administrator of the organisation can be reached** with your note |
| **Not done: The instruction doesn't hold. …** | The ticket is closed, in another queue, or not opened by a global administrator of that organisation | Ask the organisation's administrator to open a ticket |
| **Not done: Confirm it's you first: your password and code, or a passkey.** | The fresh second step ran out | Confirm again in the yellow box |
| **Not done: This person has been erased already.** | Someone removed them already | Nothing to do |
| **Not done: This account belongs to an organisation: its administrators decide on its restriction, in the portal.** | Restriction decisions are only for platform accounts | Tell the person to ask their organisation |
| **Not done: There is an exception for this purpose already.** | Someone recorded one meanwhile | Close and open the person again |
| **Not done: The portal hasn't finished yet. …** | The portal is slow to do the job | Look again in a while: it goes on |
| **The person could not be emailed about it; tell them another way.** | The mail server refused | Tell the person on their ticket or by phone |
| **Update the portal first: it keeps this (a newer migration).** | The portal is older than the console | Operations updates the portal |

## Messages

**Where:** Support → Messages



Conversations of the platform team with people on the platform. Only the team starts them; the person answers in their messages in the portal. There is no email: people see the unread count in the portal. The texts are sealed with the console's own key.

### Conversations

The **Conversations** tab lists each conversation with its subject, the person and organisation, **… unread** for the person's answers the team hasn't read, when the last message came, and the start of the last message. The tab's badge counts all unread answers. **No conversations yet.** when there are none. Click a conversation to open it below its line:

- The team's messages show as **Team** with the name of who wrote (or **Platform team**); the person's with their name.
- Under the messages: **Read by the person …** with the time, or **Not read by the person yet**.
- To answer, write under **Answer** and click **Send**.

Opening a conversation marks it read for the team only when you can answer. Operations and auditors read without changing the unread count and see **You read conversations; answering is for support.** An announcement's conversation shows here only once the person answered it.

### Write to one person

1. On [People](/people), open the person and click **Write a message** on **Overview**.
2. Messages opens with the dialog **New conversation with …**.
3. Enter a **Subject** and the **Message**.
4. Click **Start the conversation**. The conversation opens in the list.

### Announcements



The **Announcements** tab sends one message to many people:

1. Click **+ New announcement**. A dialog opens.
2. Under **Who it reaches**, choose one of the audiences below; for **Everyone in one organisation** also pick the **Organisation**.
3. Enter a **Subject** and the **Message**.
4. Click **Send the announcement** and confirm: **Send this announcement now? It can't be taken back.** The dialog then says **Sent to … people.**

The audiences:

- **Everyone with an account**: every platform account and every account with a membership in use.
- **Every organisation's administrators**: the administrators and global administrators of every organisation.
- **Everyone in one organisation**: every account with a membership in use there.
- **People without an organisation**: the platform accounts.

Each person reached gets a conversation of their own with this subject and text and can answer there. The portal's platform team is never reached. The tab lists the sent announcements: who they reached, how many people were reached, how many read it, how many answered, and who sent it. **No announcements yet.** before the first one.

:::caution
An announcement can't be taken back once sent.
:::

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **The console can't seal secrets: its CONSOLE_KMS_KEY is missing.** | The console has no key of its own to seal messages | Operations sets the key on the console's server |
| **The stored keys aren't sealed with the console's key yet: …** | Older messages are still sealed the portal's way | The portal's deploy moves them (console-keys rekey) |
| **Write a message** missing | You only read the Support pages, or the person is deleted | Ask someone in support |

[Tickets](support.tickets.section.md)
