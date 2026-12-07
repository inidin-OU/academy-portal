---
title: "Organisations and the portal's switches"
area: operations
order: 3
---

This part of Operations is where the platform team looks after the organisations on the platform and the portal as a whole: who signs up and how, which plan and switches each organisation has, how it leaves and is erased, who the operator behind the Academy is, the figure that stands for the AI, the switches that hold for everyone, and the closed beta. The other Operations pages (mail, legal texts, providers, proxies, live, maintenance and more) are in [Platform services](/help); the lab's nodes and images in the lab's own handbook page.

People with the **admin** and **operations** roles change these pages; **auditors** read every page, with the fields greyed out and the buttons missing. A few parts belong to another role's area even though they sit on these pages: an organisation's owner (support), its AI budget and review model (AI), its plan, add-ons and the end of beta plans (accounting). Roles add up: someone with operations and AI changes both.

## How it fits together

The Academy runs in one of two ways, set under [Operator](/operator) → **Mode**:

- **Organisations sign up** (the usual way): organisations create their own space in the portal and contract with the operator. Everything on this page applies.
- **One organisation**: the operator and its one organisation are the same company. Nobody signs up, there are no contracts with organisations, no marketplace and no free learners; the console creates the one organisation once, on the Organisations page.

### The life of an organisation

1. **Sign-up.** Someone fills in the portal's sign-up form for organisations (name, address name, the owner's email and password, the contracts). The portal sends an email with a link. Until the link is opened nothing of the organisation exists; the request waits 24 hours on the tab **Unconfirmed sign-ups** and is then deleted. While **Closed beta** is on under [Settings](/settings), the form also needs an unused beta code (see [Beta codes](/beta-codes)).
2. **Confirmation.** Opening the link makes the organisation, its owner (global administrator and trainer) and the accepted **Terms for Organisations** and **Data processing agreement**. A beta code's plan becomes the organisation's beta plan. If the email never arrives, the team sends it again or activates the sign-up by hand after checking the person.
3. **Audience.** At sign-up the organisation also says whether it trains only its own people (internal) or outsiders too (external); the portal hides the features and legal texts for outsiders from internal ones. The console shows the choice on the organisation's line and on its **Overview**, but doesn't change it: it is the organisation's own, under Manage in the portal, made by one of its global administrators.
4. **Plan and add-ons.** An organisation is on Free, on a subscription it books in the portal, on a plan the platform sets by hand, or on a beta plan. Add-ons (an own lab node, more storage, packs of course factory runs, onboarding, consulting) come on top: booked and paid in the portal, asked for and quoted by the team, or given with a plan set by hand.
5. **Switches per organisation**, on the organisation's details: its daily AI budget, whether it may use knowledge sources and how many, the review model the platform hosts for it, whether it may build its own lab images, and its company sign-ins. The protection mode of its knowledge sources is asked for by the organisation and decided on [Protection mode](/knowledge-protection).
6. **Contracts and restrictions.** The versions it accepted, notices of new versions, and restrictions the team imposes (hidden from the catalogue, marketplace sales suspended, contract terminated), each mailed to its global administrators.
7. **Leaving.** An organisation leaves when it switches to another provider (it asks in the portal) or when the platform terminates its contract. It keeps a time to retrieve its data. When that is over, the portal schedules the erasure 30 days later, mails the global administrators once when the schedule starts and again 7 days before, and files a preparation ticket in the platform's queue 7 days before. On the day the team erases it on [Erasures](/organisations/erasures). Earlier only on the controller's written instruction and with two people of the team.

| Where it stands | What the team sees | Who acts |
| --- | --- | --- |
| Signed up, email not opened | A line on **Unconfirmed sign-ups**: **Waiting**, **Expires soon**, **Expired** | The person opens the link; the team may resend, extend, activate or reject |
| Link opened | **Being confirmed** for a few minutes, then a line on **Organisations** | The portal |
| Active | Its line on **Organisations**, with plan and people | The organisation; the team sets plans, limits, switches, restrictions |
| Leaving, time to retrieve running | **Switching provider** on its **Contracts** tab, or a **Contract terminated** restriction | The organisation exports its data |
| Erasure scheduled | A line on **Erasures**: **Not yet**, **Notices missing**, **Own lab node: remove it first** | The portal sends the notices; the team removes an own lab node |
| Due | **Due** on **Erasures** | The team clicks **Erase now** |
| Erased | A line under **Erased lately** | Nobody: only the accounting records stay, in the accounting archive |

### The operator's facts and where they show up

[Operator](/operator) holds who runs this Academy. The portal reads it within half a minute and uses it in many places (portal behaviour, as its documentation describes it; not checked page by page):

- The **product name** and **logo** in the portal's header (without a logo, the name), the product name in the footer and on the console's own header; the **description** for search engines and link previews; the **website** links.
- The **contracts**: the company, its address, registry and VAT numbers, representative, governing law and courts, the data protection contact and officer, the sub-processors (Annex 3) and the measures (Annex 2). A missing fact appears in the contracts as "[to be confirmed by the operator]", and nobody can accept them until it is filled in: so no organisation can sign up either.
- The **withdrawal information** and other texts of the operator, which fill in company, address, email and phone.
- **Mails**: the data request mails and the platform's mail footers name the company; people's confirmed data requests go to the **Inbox for data requests**.
- The **Contact point under the DSA** on the website's contact page, the **Security contact** in the portal's `security.txt`, the source code address, the page about the web readers in the readers' User-Agent.

### What the settings switch for the whole portal

[Settings](/settings) holds what applies to every organisation and every person: who may sign up, how people may sign in, the second step for organisation admins and the age check, the limits for guests from other learning platforms, the LTI signing key, the default limits of every organisation, the lab policy for free learners, whose courses the public catalogue shows, what knowledge files may be, and how the course factory, AI agents in material kits and the source agent work. A switch takes effect at once; numbers within a minute. What is set for one organisation on its details wins over the default.

### The closed beta

While **Closed beta** is ticked, nobody signs up without a code: organisations and free learners alike, whatever **New organisations** and **Free learners** say. People ask in two ways: they write to the team, and the team makes a code on [Beta codes](/beta-codes) and sends it; or they fill in the website's beta form, and the team answers on [Beta applications](/beta-applications), where the website mails the code or a decline. A code is spent by one sign-up. The code's plan becomes the organisation's beta plan; when the beta ends, accounting sets one end date for all beta plans.

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Admin | Everything here | Everything here, also the mascot |
| Operations | Everything here except the add-ons and packs of an organisation | Organisations' knowledge, lab images, company sign-ins, contracts and restrictions; sign-ups; erasures; operator; settings; beta codes and applications; protection mode |
| AI | On Organisations: the list, the AI budget and the review model | AI budget, review model |
| Accounting | On Organisations: the list, the AI budget and **Plan and add-ons**; on Beta codes: only **Beta plans** | AI budget, plan set by hand, factory runs given, end of the beta plans |
| Support | On Organisations: the list and the owner | The organisation's owner |
| Auditor | Everything here, open codes masked | Nothing |

## Organisations

**Where:** Operations → Organisations



Every organisation on the platform, one line each. Operations, admins and auditors see everything here; AI, accounting and support open the page for their own part and see only that (see *An organisation's details* below). The line under the title says how the platform is run: "organisations sign up themselves" or "as one organisation", with **Change under Operator**, a link to [Operator](/operator). Every change made here is also written to the organisation's own audit trail, where its administrators read it.

The page has two tabs: **Organisations** and **Unconfirmed sign-ups** (with the number of sign-ups that need someone).

Above them, **Platform accounts** counts the accounts without an organisation: **All**, **Pro**, **Free**, **New this month** (with **New last month** below it), **Active in 30 days** and **Deletion requested**. The months are the platform's, from midnight on the 1st in
its zone (Europe/Paris unless set otherwise); **Active in 30 days** is the last 30 × 24 hours up to now. Figures only, no names: operations sees how many there are, admins and auditors also get **All accounts**, the way to [Accounts](/accounts).

### The list

Each line shows the organisation's name, its plan (**Free**, **Pro**, **Business** or **Enterprise**), whom it trains (**Internal** or **External**), **No owner** when it has no global administrator (for those who see the owner), and below it the address name with `people · active · courses`: everyone in it, those who signed in within 30 days, and its published courses. Type into **Find by name or address** to narrow the list. Click a line to open the organisation's details. A link to `/organisations?id=<id>` opens one organisation's details directly.

### Creating the organisation of a single instance

Only when the platform runs as **One organisation** and that organisation isn't there yet, the page says so in a yellow line ("nobody can sign up for it") and shows **+ New organisation** at the top right.

1. Click **+ New organisation**. **Create the organisation** opens.
2. Fill in **Name**, **Address (lower case, digits, dashes)** (3 to 63 characters, starting and ending with a letter or digit), **Owner's name** and **Owner's email**.
3. Click **Create**. While "The portal is creating it…" shows, the portal makes the organisation with its owner, who becomes its global administrator and trainer, and emails the owner an invitation to set a password.
4. The dialog says the organisation is there and the owner has the invitation, or that the invitation couldn't be sent: then the owner uses "Forgot password" in the portal. Close it.

Where organisations sign up, the button isn't there, and the console creates none.

### An organisation's details



The details open in a dialog with the organisation's name, its address name and plan, and up to six tabs: **Overview**, **AI and knowledge**, **Lab**, **Company sign-ins** (with how many), **Plan and add-ons** and **Contracts**. Each role sees the tabs and parts of the functions it holds, and only those; each change opens its own small dialog:

| Part | Who sees it | Who changes it |
| --- | --- | --- |
| Overview (created, last sign-in, plan, who uses the Academy) | Everyone who opens the page | — |
| Owner | Admin, operations, support, auditor | Admin, or support |
| AI tokens used, AI budget | Admin, operations, AI, accounting, auditor | Admin, AI or accounting |
| Review model hosted by the platform | Admin, operations, AI, auditor | Admin, or AI |
| Knowledge sources and limits, **Lab**, **Company sign-ins**, **Contracts** | Admin, operations, auditor | Admin, or operations |
| **Plan and add-ons** (plan set by the platform, factory runs) | Admin, accounting, auditor | Admin, or accounting |



### Overview

**Created**, **Last sign-in** (the latest of its people), **Time zone** (the organisation's own, set by its administrators: its plan month and deadlines count in it; read only here), **AI tokens** ("today · in 30 days", all its people together, today in the organisation's own time zone; for those who see the AI budget), the **Plan** that applies with where it comes from, **Who uses the Academy**, and the **Owner** (for those who see it).

**Who uses the Academy** is **Internal: its own people only** or **External: outsiders too**, followed by **confirmed** and the date a global administrator of the organisation chose it. Organisations that were there before the choice existed were sorted by their data (a published page, free learners, sales, priced or public offers make them external); until one of their administrators confirms it, the line says **taken from its data, not confirmed yet** in amber. The organisation changes it itself in the portal; the console only shows it.

The plan's source is one of four:

- **set by the platform**: a plan set by hand on **Plan and add-ons**, with its end date if it has one;
- **enabled during the beta phase**: a beta plan from the code it signed up with;
- **subscription**: a plan the organisation booked in the portal, with the end of its period;
- **no plan**: Free.

The **Owner** is the organisation's first global administrator, with name and email; **No owner** in amber when it has none.

### Changing the owner



An organisation needs an owner to be run: when its only global administrator left or can't be reached, the team makes another person of it the owner. This needs the organisation's instruction.

1. On **Overview**, click **Change owner**. **Change the owner of …** opens.
2. Under **Why you open people's data**, choose the purpose and give the ticket number (or a few words). The console's log keeps it with whom it listed.
3. Click **Show its people**.
4. Give the organisation's instruction: the ticket one of its global administrators opened. When none can be reached (the last one left, or their company removed them), tick **No administrator of the organisation can be reached** and say how you checked you may act.
5. Confirm with your password and code, or a passkey, if the dialog asks.
6. Choose the person under **Owner** and click **Make owner**.

The person becomes a global administrator of the organisation. Customers of the organisation, erased and suspended people can't own one. The organisation's audit trail keeps the step with the ticket or your note, and its other global administrators get an email.

### AI and knowledge



**AI budget** shows the budget in force: "tokens · euros a day". Without its own token budget it reads "… (the platform's default)", the default set under [Settings](/settings) → **Defaults**; without a euro cap, "no euro limit".

The same budget is on [Organisation quotas](/ai/quotas) under AI, for all organisations in one list. To change it: click **Change AI budget**. The dialog **AI budget** has **Tokens per day** (empty: the platform's default, which the dialog names) and **Euros per day** (empty: no euro limit). Both cap the organisation's own AI, all its people together, per day. Click **Save**; the portal applies it at once.

**Knowledge sources** shows three numbers, each with its limit below it (or "no limit"): **Documents** its sources hold, **Storage** its documents' passages take, and **File reads today**.

- **The organisation may use knowledge sources**: untick it to take knowledge sources away from the organisation; its administrators can't switch them on any more. Ticked but "it has them switched off" means the platform allows them and the organisation hasn't turned them on.
- **Change limits** opens **Knowledge limits** with **Most documents**, **Most storage (MB)** and **Most file reads a day**. Leave a field empty for the default under [Settings](/settings) → **Defaults**. Click **Save**.

### Review model hosted by the platform

Organisations whose documents are sensitive have their documents read first by a review model in a network they trust, not by the AI providers. The organisation can run its own; this part sets one the platform hosts for it, in the platform's own network: a vLLM, Ollama or llama.cpp server. The platform has no review model of its own to offer: set one up only for an organisation that ordered it as an additional service; that order sets out its terms (where it runs, what it keeps, any sub-processor), and the data processing agreement (2026-12-1, Annex 2 no. 7) refers to it. The organisation sees which model, never the address or the key, and switches it on and off itself; while it is on, its own review model is locked.

With none set up, the part says "None set up: the organisation uses its own review model, if any." With one:

- **Server**: the state (**Ready**; **Changed: set it again** when the server's certificate or address changed since it was set; **Not reachable**), the kind of server and the model.
- **Address**: the address set, and what the last check saw ("Seen at … , certificate …, own authority / public authorities", when it was checked), with the last error in amber.
- **The organisation's switch**: "On: it reads the organisation's documents" or "Off: the organisation uses its own review model", with when and by whom it was switched.
- **Set**: when and by whom it was set up.



To set one up or change it (admin or AI):

1. Click **Set up** (or **Change**).
2. **Address**: the server's https address in the platform's network, without the key (private addresses are fine here).
3. **Model**: the model's name as the server lists it.
4. **Key**: the server's API key, at least 8 characters ("The server's API key, at least 8 characters. Empty for a server that asks for none."). When one is set, the line under the field says "A key is set: leave empty to keep it."
5. **Certificate of the internal authority (PEM)**: only when the platform's own authority issued the server's certificate. Paste the authority's root certificate, not the server's own; when the server doesn't send its intermediate certificate along, paste the intermediate and the root one after the other. Leave it empty for a public one; one set stays unless you tick **Use the public authorities instead**.
6. Click **Save**. The console checks the server first: it must answer at the https address, be vLLM, Ollama or llama.cpp, and list the model. Only then is it saved; the key is sealed. A name with an IPv6 and an IPv4 address is tried on both, so a server that listens on IPv4 only is reached too; the address shown is the one the check reached.

When the check fails, the dialog names the reason under its message. "The server could not be reached, or its certificate isn't trusted" has three usual causes: the server speaks plain http (vLLM, Ollama and llama.cpp have no TLS of their own: a proxy such as Caddy or nginx must stand before them), the certificate doesn't name the address as given (an IP address must be in the certificate as an IP address, a name as that name), or the certificate pasted isn't the authority that issued the server's one.

**Check again** checks the server now and updates the state. **Remove** asks first ("The organisation's own review model serves again, if it has one. With the protection mode on and none of its own, its documents wait.") and takes it away.

:::note
The server itself (installing vLLM, Ollama or llama.cpp, its certificate and key) is set up on the server, outside the console.
:::

### Lab



**Own lab images** decides whether the organisation's administrators may build lab images of their own. **Own lab nodes** counts the organisation's own lab servers that aren't removed ("none yet" in amber), with a link to [Lab nodes](/lab/nodes).

Tick **The organisation may build its own lab images, for its own lab nodes**: its administrators then find Lab images under Manage in the portal. There they copy one of the platform's images or write a Dockerfile of their own, and choose which version each of the organisation's own nodes builds and runs. Its images never go on the platform's shared nodes, so without an own node they run nowhere. Courses and lab sessions of the organisation go to its own nodes when it has any, else to the shared ones. Untick it to take the function away.

### Company sign-ins



The organisation's own sign-ins (Microsoft Entra, Google, OIDC or SAML), which its administrators set up in the portal: one line each with its name, the provider and its confirmed domains. A sign-in that is off shows **Off**.

To stop one at once (say it was misused, or the organisation asks while nobody of it can sign in): click **Switch off** on its line and confirm **Switch off the company sign-in …?**. Sign-ins under way end; people of that domain sign in another way until the organisation's administrators switch it on again in the portal. Whether organisations may set up company sign-ins at all is the switch **Company sign-ins** under [Settings](/settings).

### Plan and add-ons



**Plan** shows the plan in force and its source, as on **Overview**; **Add-ons given** lists the add-ons that come with a plan set here. A plan set here (**Plan set by the platform**) wins over a subscription while it lasts; without one, the subscription or Free applies. Those without the accounting role read "You can look at this, but not change it."



To set a plan by hand (admin or accounting), for example for a contract signed outside the portal:

1. Click **Set plan by hand**. **Plan of …** opens.
2. **Plan set by the platform**: **Free**, **Pro**, **Business** or **Enterprise**; or "None (subscription or Free)" to remove the plan set by hand.
3. **Packs of 100 learners**: extra learners on top of the plan's own (0 to 1,000 packs).
4. **Until (empty: open)**: the last day; it can't be in the past.
5. **Note (e.g. contract number)**: for the team, kept with the plan.
6. Under **Add-ons given with the plan**, the add-ons billed with a plan (for example **Own lab node**, **100 GB more storage**): how many come with this plan, without payment. 0 leaves one out. They end with the plan.
7. Click **Save**. The organisation's audit trail notes it. A beta plan set this way becomes an ordinary plan set by the platform.

Below, for admins, accounting and auditors:

- **Packs**: the course factory runs left from packs ("Course factory runs left from packs: …"). Open it for each pack: "… of … left, until …", and whether it was **bought** or given (with its note, or "given by the platform"). **Give factory runs** (admin or accounting) opens a dialog: **Runs** (1 to 10,000) and **Why (kept with the pack)**. The pack is valid 12 months.
- **Bought or asked for**: what the organisation bought or asked for lately, with **Add-on**, **Quantity**, **Net** (or "to be quoted"), **Status** and **Created**. It opens by itself when something waits. The states: **Checkout open** (the organisation started paying at Stripe and hasn't finished), **Paid**, **Paid and delivered**, **Asked for** (an add-on on request, waiting for the team's quote), **Refunded**, **Not paid** (the checkout ran out).

How plans and add-ons are priced and invoiced is under [Organisation plans](/finance/organisation-plans) and [Pricing](/finance/pricing).

### Contracts



**Terms for Organisations** and **Data processing agreement**: the version the organisation accepted, when and by whom ("version …, accepted … by …"), or "not accepted yet"; below it the latest notice of a new version: "told of version … on …, in effect from …".

**Restrictions** lists each restriction with its kind, since when, who imposed it, and **in force** or **lifted** (with when and by whom); "not mailed yet" while the mail is still on its way. Open a line for **What happened** and **The rule it breaks**, and for a lifted one **Why it's lifted (mailed to the organisation)**. "No restrictions." when there are none.



To impose a restriction (admin or operations), after the facts are established (a report, a ticket, a check):

1. Click **Impose a restriction**.
2. Choose the **Kind**. A kind already in force isn't offered.
   - **Hidden from the catalogue**: the organisation's courses leave the public catalogue.
   - **Marketplace sales suspended**: it can't sell courses on the marketplace.
   - **Contract terminated**: the contract ends; the organisation then has its time to retrieve its data, and its erasure follows.
3. **What happened**: the facts and circumstances, as the organisation will read them (10 to 4,000 characters).
4. **The rule it breaks**: a section of the Terms, Annex D or the law.
5. **Takes effect on (empty: now)**. A date in the past is refused.
6. For a termination only: **Why it can't wait 30 days (only for a termination with less notice)**.
7. Click **Impose and mail**. The organisation's global administrators get the facts and the rule by email, with the link to complain. The tab says "Mailed to the organisation's global administrators." or "Saved; the mail isn't confirmed yet (…)" when the mail is still on its way.

:::caution
A termination takes effect at least 30 days ahead. For less notice, fill in **Why it can't wait 30 days**: the reason is added to the rule the organisation reads.
:::

To lift a restriction: click **Lift** on its line, write **Why it's lifted (mailed to the organisation)** and click **Lift** in the dialog **Lift: …**. The organisation gets your note by email.

**Switching provider** appears when the organisation asked to move to another provider: "switch from …, transition until …, data retrievable until …", and "withdrawn" or "data erased …". Once the data can no longer be retrieved, the portal schedules the erasure: see [Erasures](/organisations/erasures). **Data erased and confirmed** is only for an erasure done by hand before that page existed: it marks the request as erased. **Exports** lists the organisation's recent data exports with their state.

### Unconfirmed sign-ups

**Where:** Operations → Organisations → **Unconfirmed sign-ups**



Organisations that signed up but haven't opened the link in their confirmation email. Nothing of them exists yet: no organisation, account or contract. A request lives 24 hours; then the portal deletes it and gives its beta code back. The tab's number counts the requests that need someone (all but those being confirmed). Type into **Find by email, name or address** to narrow the list.

Each line shows the organisation's name, its state, **Beta code** when the form used one (the code itself isn't shown), **Order on its way** while an action of the team is still being carried out, and below: the owner's email, the address name, when it signed up and the time left (or how long ago it ran out). The states:

- **Waiting**: the link hasn't been opened yet.
- **Expires soon**: less than 6 hours left.
- **Expired**: the time ran out, but the portal hasn't deleted it yet. You can still extend it or send the link again.
- **Being confirmed**: someone opened the link a moment ago; the portal is making the organisation. Look again in a few minutes.
- **Claimed but stuck**: the link was opened more than ten minutes ago, but the organisation wasn't finished (the portal stopped in between).



Click a line for its details: **Owner's email**, **Organisation**, **Address**, **Kind** (the kind of organisation, region and language), **Signed up**, **Expires**, **Claimed** (when the link was opened), and **Beta code used** (**Yes** or **No**). Admins and operations get the actions; each is an order the portal carries out, the dialog shows its result, and only one order at a time runs per sign-up. Every order is in the console's [log of changes](/logs/changes).

When the person says the email didn't arrive (our mail server failed, a spam folder, a filter):

1. **Send the link again** (for Waiting, Expires soon and Expired): confirm **Send the confirmation email again?**. The person gets a new email with a new link, valid for 24 hours; the earlier link stops working. If the mail server refuses it, nothing changes.
2. **Extend by 7 days**: confirm **Keep this sign-up 7 more days?**. The request then lives at least 7 days from now, so it doesn't vanish while you sort things out. The link keeps working.
3. **Reject** (all but Being confirmed): confirm **Reject this sign-up?**. The request is deleted and its beta code comes back, as when it expires; the person can sign up again. Reject a sign-up that is **Claimed but stuck**: its code comes back unless it already opened an organisation, and the person signs up again.

### Activating a sign-up without the email



**Activate without the email** (for Waiting and Expires soon) makes the organisation exactly as the link does: the organisation, its owner as global administrator and trainer, the beta code's plan, and the contracts as the form accepted them.

:::caution
This skips the proof that the person owns the address. Activate only after you checked the person through a channel tied to that address: they wrote to us from it, or they answered a call-back at a number you know is theirs. Never because someone asks on the phone or in a chat alone: anyone can claim an address.
:::

1. Open the sign-up and click **Activate without the email**. An expired one must be extended first.
2. Confirm with your password and code, or a passkey, if the dialog asks.
3. Write how you checked the person, at least 10 characters, e.g. "called the customer back, ticket 4711".
4. Tick **I checked the person through a channel tied to …** and click **Activate**. "The portal is making the organisation…" shows meanwhile.

The dialog then says the organisation is there, and how the owner signs in: with the password from the form; or by the email to set one; or, when that email couldn't be sent, with "Forgot password". The owner's address counts as confirmed by the platform team. Your reason and your email go into the console's log and into the new organisation's own audit trail (`operator.organisation_signup_activated`), where its administrators read them. A sign-up that is being confirmed, was claimed, or is gone can't be activated, so two clicks never make two organisations.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "The portal doesn't show its sign-ups to the console yet: update it first (its migration 0493)." | The portal is older than the console. | Update the portal. |
| "An order about this sign-up is still on its way. Wait for it to finish." | Someone else's order on the same sign-up isn't done. | Wait until **Order on its way** goes, then look again. |
| "This sign-up's time ran out. Extend it first, then activate it." | It expired. | **Extend by 7 days**, then activate. |
| "This sign-up is being confirmed right now. Look again in a few minutes." | The person opened the link. | Wait; the organisation appears on **Organisations**. |
| "This sign-up was claimed but its organisation wasn't finished. …" | The portal stopped while making it. | **Reject** it and ask the person to sign up again. |
| "This sign-up is no longer there: it was confirmed, rejected or expired." | Someone or the portal got there first. | Look for the organisation on **Organisations**. |
| "An organisation has this address already." | The address name is taken. | Choose another address. |
| "This platform runs as one organisation, and it has it already." | A single instance has its one organisation. | Nothing to create. |
| "Customers can't own an organisation." | The chosen person is the organisation's customer. | Choose one of its staff. |
| "This needs the organisation's instruction: …" | No ticket of its administrators and no note given. | Give the ticket, or tick that none can be reached and say how you checked. |
| "Confirm it's you first: your password and code, or a passkey." | The dialog's second step is older than ten minutes. | Confirm again in the dialog. |
| "Update the portal first: it keeps this (a newer migration)." when ticking own lab images | The portal hasn't got own lab images yet (its migration 0516). | Update the portal. |
| "The portal doesn't have review models hosted by the platform yet (its migration 0514)." | The portal is older. | Update the portal. |
| "The review model needs an https address." / "Give the server's address only: the key goes in its own field." | The address is http, or carries a key or a path with it. | Give the https address alone; the key in **Key**. |
| "The server could not be reached, or its certificate isn't trusted." | Not reachable from the console, or its certificate is issued by an authority the console doesn't know. | Check the network; paste the internal authority's certificate. |
| "The server refused the key." / "The server doesn't offer this model." / "The server is neither vLLM, Ollama nor llama.cpp." | Wrong key, a model name the server doesn't list, or another kind of server. | Correct the field and save again. |
| "A restriction can't take effect in the past." / "A termination takes effect at least 30 days ahead, unless you name why it can't wait." | The date is too early. | Choose a later date, or say why it can't wait. |
| "This restriction is in force already: lift it first." | That kind is in force. | Lift the old one or leave it. |
| "Only add-ons billed with a plan can be given with one." | An add-on that isn't billed with the plan. | Give factory runs as a pack instead. |

## Accounts

**Where:** Operations → Accounts

Everyone who registered on the platform without an organisation (free learners, and the platform's moderators and trainers), with what they gave at registration. The account belongs to the platform: admins and auditors look without a purpose, and looking isn't logged. What an admin does to an account is logged, and the person is emailed. Organisations' members aren't here; their organisation manages them.

1. Type part of an email or a name into **Email or name (empty: everyone)**, or leave it empty.
2. Click **Find**.

The line above the list says how many accounts there are, newest first, or how many were found. Each line shows the name, **Confirmed**, **Email not confirmed** or **Deletion requested**, **Free** or **Pro**, the email and **Registered …**. With more than 50, **Newer** and **Older** turn the pages. The search term never goes into the page's address.



Click a line to open the account. Its tabs:

- **Overview**: **Name**, **Email**, **Registered**, **Status**, **Plan** and **Second step** (**On** or **Off**). Nothing of what the person does on the platform: their learning is theirs.
- **Actions** (admins): **Sign out everywhere**, **Lift sign-in lockout**, **Email an access link** and, with a second step on, **Reset second step**. This is basic administration: no purpose is asked; each action is logged with your name, and the portal emails the person what was done. An access link only ever goes to the person's email.
- **Pro** (admins): **Give Premium** with **Until (empty: until ended)** and a **Note**, **Change Premium** or **End Premium**, as support does from a ticket. Pro the person bought can't be changed here.





Auditors see the list and **Overview**, without the buttons. Support has no list: it opens an account from the ticket the person reported ([Support → People](/help#a-platform-account-from-its-ticket)). Accounting sees the paying ones under [Paying accounts](/learners).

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

## Settings

**Where:** Operations → Settings



The portal's switches. The portal reads them on every use: a ticked or unticked switch takes effect at once, without a save button; the forms with numbers have their own save button, and the portal reads those within a minute. Each switch's hint shows its first sentence; **more** shows the rest. Under each number its default stands ("Default: …"). Five tabs: **Sign-up and sign-in**, **Safety**, **Defaults**, **Knowledge files** and **Course factory**; the address keeps the tab (`/settings#files`).

### Sign-up and sign-in

**Sign-up**:

- **New organisations**: anyone may register an organisation on the portal's sign-up page.
- **Free learners**: anyone may sign up as a learner without an organisation.
- **Closed beta**: organisations and free learners may sign up whatever the two switches above say, but only with an unused beta code. Each code opens one registration; after it the account works like any other. While it is on, an unticked switch above says "Open during the closed beta, with a beta code." Below it: links to [Beta codes](/beta-codes) and [Beta applications](/beta-applications).

**Sign-in**: how people may sign in to the portal.

- **Sign-in links by email**: a link instead of a password.
- **Passkeys**: sign-in with a device's passkey.
- **Google**, **Microsoft**, **GitHub**: sign-in with an account there. Each needs its sign-in app below.
- **Company sign-ins**: organisations may set up their own Entra, Google or OIDC sign-in.

**Sign-in apps**: the platform's own apps at Google, Microsoft and GitHub, which the three switches use. Each shows "set up" or "not set up".

1. Create the app in the provider's developer console (outside the console; not checked here) and enter the **Return address to enter at the provider:** this part shows.
2. Copy **Client ID** and **Client secret** as the provider shows them. For Microsoft also **Directory (common, organizations, consumers, a tenant id or a domain)**: `common` unless you set it.
3. Click **Save**. The secret is sealed and never shown again; for a saved app the field reads "kept; type a new one to replace it", and empty keeps it. The portal reads a change within a minute.

**Remove** asks first ("Remove this sign-in app? People can no longer sign in with this provider until a new one is saved.") and takes the app away.

### Safety



**Safety**:

- **Second step for organisation admins**: global admins of organisations must set up a second step.
- **Age check for minors**: the portal asks for the age group and protects minors.

**Limits per visit for guests from other learning platforms**: people who open a course from another organisation's learning platform (cmi5 or LTI) are guests: they have no account of their own, and the portal counts what one visit uses. These limits apply to every such visit, on every organisation:

- **AI questions**: questions to the course's AI help in one visit (0 to 10,000; 0 turns it off for guests).
- **Read-aloud minutes**: minutes of read-aloud and speech in one visit (0 to 10,000).

Click **Save limits**.

**LTI tool key**: the key the Academy signs its LTI messages with (LTI 1.3, RS256). Renew it when it may have leaked, or on a schedule:

1. Click **Renew the LTI tool key** (admins and operations).
2. **Renew the LTI tool key?** explains it: the portal makes a new signing key and uses it from now on. Click **Renew the LTI tool key** again.
3. The dialog shows "New key … (before: …)" with **Show the job**; the same line stays on the page.

The old keys stay in the tool's key list (JWKS), so learning platforms that read it keep working; the portal signs with the new key within ten minutes. The console's log and the platform's audit log keep who did it.

### Defaults



**Organisations' default limits**: what an organisation gets unless it is given its own under [Organisations](/organisations):

- **AI tokens a day**: per organisation, all its people together.
- **AI requests per person and minute**: above it, the person waits a moment.
- **Knowledge documents**: documents its knowledge sources may hold.
- **Knowledge storage (MB)**: what the passages of its documents may take.
- **Knowledge files read a day**: files the portal reads for it in a day.

**Lab policy**: who may run code in the lab, and how much. Free learners are people with a platform account of their own.

- **Free learners may run code**:
  - **Once a remote lab node of the shared pool is up, and then only there (recommended)**: their code never runs on the platform's own server.
  - **Always, also on the platform's own server**: also while no remote node is up.
  - **Never**: only people of organisations run code.
- **Runs a person may start a day**: in 24 hours.
- **Runs a person may have at once**: queued or running.

**Public catalogue**: whose public courses the portal's start page and catalogue show. Under **Organisation** choose one organisation (by name and address name), or **Every organisation's public courses**.

Each part has its own **Save**; the portal applies a change within a minute. Until a part is saved here, the portal's defaults hold; the installer's `install.sh --portal-settings` takes the portal's former environment settings over once.

### Knowledge files



**Files of knowledge sources**: before the portal reads a file an organisation's knowledge source sends, its bytes must match its name, it is scanned for malware and nothing in it may run. These limits say how large it may be; files past them are refused and named in the organisation's documents list. The portal reads them within half a minute.

- **Largest file (MB)**: never above the portal server's own ceiling (`KNOWLEDGE_MAX_FILE_MB`).
- **Office file unpacked (MB)**: what a Word, PowerPoint or Excel file may unpack to; guards against zip bombs.
- **Parts of an Office file**: how many parts its zip may hold.
- **Picture size (megapixels)**: pixels of a picture in millions; guards against decompression bombs.
- **Pictures described per document**: how many different pictures of one document, or stills of one film, the organisation's model describes (each is one call on its AI budget). 0 describes none.
- **Longest recording (minutes)**: recordings and films longer than this aren't heard; guards the organisation's speech recognition minutes.
- **Files per upload** and **Size per upload (MB)**: how many files, and how much together, one upload in the browser takes at once.
- **Largest text or CSV file (MB)**: text, Markdown, CSV and TSV, read in blocks; the organisation's storage still applies.
- **Largest Office file (MB)**: Word, PowerPoint, Excel and OpenDocument spreadsheets.
- **Largest PDF (MB)**: PDFs are read in batches of 50 pages.
- **Pages of a PDF read**: pages past this aren't read; the document says how many were left out.
- **Large file from (MB)**: Office files and PDFs from this size go to the document reader for large files where the server has one (20 GB of memory or more), with a longer deadline.
- **Spreadsheet unpacked (MB)**: what an Excel or OpenDocument spreadsheet may unpack to; the ratio check against zip bombs still applies.
- **Rows of a sheet with vectors**: sheets with more rows are found by full text only (IDs, names, numbers). 0: no rows get vectors.
- **Rows of a sheet kept**: rows past this aren't kept; the document says how many were left out.
- **Malware scan block (MB)**: files past the scanner's own limit (100 MB) are scanned in blocks of this size. Keep it under the scanner's limit.

Click **Save limits**.

### Course factory



**Course factory**:

- **Jobs at once**: how many jobs of the course factory run at the same time (1 to 4; never more than the portal server allows, `COMMONS_WORKERS`). Each works on one block; more at once finish a topic sooner at the same cost per block, with more calls to the AI providers at once. Jobs above a lower number end after their current step.
- **Statements without a source**: when no usable source proves a statement (never one about the law: that always needs a source), other AI providers judge it blind, never the one that wrote the block. **Providers asked** (1 to 4) and **Of them must agree** say how many; **Check with a web search (needs a search account)** adds a short web search that must not contradict them. The search's hits only check the models; they never become the statement's source and are not kept. With fewer providers set than asked, or the search on without a search account, the statement stays open for a reviewer.

Click **Save**.

**Material kits made by AI agents**: trainers can let their AI agent (MCP) create topics and versions of material kits. So that a runaway agent can't flood an organisation, the portal stops agents at these numbers per organisation and 24 hours; people working in the course studio aren't counted (the portal's ADR 0530).

- **Topics per day** (default 20) and **Versions per day** (default 300): 0 to 100,000; 0 stops agents creating them.

Click **Save limits**.

**Source agent**: the topic kits' source agent looks for sources on its own, on the platform's AI: verify jobs find sources for the statements of a topic's blocks, scout jobs look at topics nobody looked at for a month.

- **The source agent may start jobs**: unticked, it starts neither; jobs under way finish, and the source register's upkeep goes on.
- **Verify jobs a month (€)** and **Scout jobs a month (€)**: what each may spend a month (0 to 1,000; 0: none).

Click **Save**. How the course factory works is in its own handbook page.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "A new sign-in app needs its client secret." | First save without the secret. | Fill in **Client secret**. |
| "There is no organisation with this address name." | The public catalogue names an organisation that is gone. | Choose another. |
| "Check the fields." | A number outside its range. | Look at the field's hint. |
| Nobody can sign in with Google although **Google** is ticked | The sign-in app is "not set up". | Save the app under **Sign-in apps**. |

## Beta codes

**Where:** Operations → Settings → Beta codes



Codes for the closed beta. The line at the top says "The closed beta is on: signing up needs a code." or "The closed beta is off: the codes are not asked for. The sign-up switches in Settings decide.", with a link to [Settings](/settings). While it is on, the portal's sign-up pages show a field for the code. Turn it off and the two sign-up switches decide again; open codes stay and work again the next time.

Accounting opens this page for **Beta plans** alone (below, already unfolded) and sees no codes and no closed-beta line.



**Open**, **Used** and **All** filter the list; beside them "… open, … used", and "… run out unused" when codes ran out. **Open** lists every unused code, those that ran out too. The columns:

- **Code**: as `BETA-XXXX-XXXX-XXXX`, with a copy button while it is open; struck through once used. Auditors see an open code masked except its last four characters.
- **Plan**: the plan the organisation it opens gets, with "until …" when it has an end.
- **Note**: the team's note.
- **Made**: when it was made.
- **Used**: when it was used and whether it opened a **Free learner**'s account or an **Organisation** (with its name). It never names the person. An unused code shows "unused, valid until …", or in red "unused, ran out …".

### Making codes



1. Someone writes to the team and asks to take part.
2. Click **+ Make codes** at the top. In the pop-up:
   - **How many**: 1 to 100.
   - **Plan**: the plan the organisation a code opens gets as a beta plan; Enterprise unless you choose another. Free learners get no plan from it.
   - **Plan until (optional)**: empty, the plan runs until you set the beta's end (below).
   - **Note (optional)**: for the team only, e.g. the request it answers. Keep names and email addresses out of it.

   Below the fields: "Each code is valid for 30 days from when it is made; an unused code then runs out and can only be deleted."
3. Click **Make codes**. The pop-up shows **New codes: copy them out now** with a copy button each (**Copy all** for several). They stay in the list until they are used. Send one code to each person, then click **Done**.
4. The person types the code when signing up (dashes, spaces and lower case don't matter).

- **30 days**: a code works for 30 days from when it was made (the portal checks it at the sign-up). Send codes when someone asks, not in stock; for someone whose code ran out, make a new one and delete the old.
- **One use**: the sign-up spends its code. A wrong, made-up, used or run-out code is refused, and nobody can sign up without one. After the sign-up the account works like any other and never sees the code again.
- A free learner's code is spent when the account is made, before the email is confirmed; someone who typed a wrong email needs a new code. An organisation's code is spent when its email is confirmed; a sign-up that expires or is rejected gives it back.
- **Delete** removes an open code ("Delete …? Nobody can register with it any more."). A used code can't be deleted: it is the record of its registration.

Auditors read "You can read the codes; admins and operations make and delete them."

### Beta plans



**Beta plans** is the folded part below the codes; its summary says "… organisations on a beta plan, … without an end" and the ends set ("Ends set: …").

An organisation that signs up with a code gets the code's plan as a beta plan (its plan page says "closed beta"; on [Organisations](/organisations) its plan reads "enabled during the beta phase").

- **Before an end is set** the organisation tests the plan and can't book one of its own.
- **When the beta ends** (admins and accounting): first switch the platform's Stripe to live keys, then enter the date under **Beta plans end on** and click **Set for all**. The console asks first. Every running beta plan gets that end ("Set for … organisations."); each organisation's audit trail notes it. Within 15 minutes the people who run each organisation's finances get an email with the date (in their language), and once more a week before it; moving the date sends a new one. **Take the end back** clears it again (it asks first).
- **From then on** the organisation sees the date on its plan page and may book any plan, a smaller one too; the booked plan replaces the beta plan at once. After the date, without one, it is on Free and can book any time.
- Setting an organisation's plan by hand makes it an ordinary plan set by the platform, no beta plan any more.

Others read "Admins and accounting set the end."

:::caution
Set the end only after the platform's Stripe runs on live keys: otherwise an organisation could book in the sandbox.
:::

## Beta applications

**Where:** Operations → Settings → Beta applications



What people sent through the website's beta form. The website's confirmation mail promises them an answer within 24 hours, so answer each one here in time; the website mails the answer itself. The team's inbox still gets the website's notice of each new application.

**Waiting**, **Answered** and **All** filter the list; beside them "… waiting (… over 24 hours), … answered", in red when one is over 24 hours. Each line shows the name and email, the organisation, **Received** and when, and by when to answer ("Answer by …"), **Over 24 hours: answer now**, or the answer given.

1. Open **Waiting**: the applications not answered yet, the oldest first.
2. Click an application to open it: **Organisation**, **What they would like to explore** ("No message." when empty), "Sent from the website assistant's card." when it came from the website's assistant, with **Their conversation with the assistant** folded below. "The website hasn't sent their confirmation yet." means their address may not be confirmed yet.
3. Answer it with one of two buttons (admins and operations):
   - **Send a beta code**: choose the **Plan the code opens** (for an organisation, its beta plan; Enterprise unless you choose another; a learner on their own gets no plan) and, if you like, **Plan ends (optional)** (empty: until the beta's end date for all, under [Beta codes](/beta-codes) → **Beta plans**). Click **Send a beta code**. The console makes one code, as on Beta codes, with "Beta application" and the application's number as its note (never the name), and puts it on the application. The pop-up says "Code … is on its way to …".
   - **Decline**: confirm "Write to … that there is no place in the beta for now? This can't be undone."
4. Within a few minutes the website mails the answer, in English: the code with the links to sign up (an organisation at the portal's /signup, a learner at /register), or a short, kind decline. The application then shows **Beta code sent** or **Declined**, "Answered …", and "The website has sent the answer." (before: "The website sends the answer within a few minutes."). If the address can't be reached, the website tries again every five minutes.



- An application is answered once. When two people answer it at the same time, the second gets "This application is answered already.", and no second code is left behind.
- The code is in the list on [Beta codes](/beta-codes) like any other; it shows there as used once the person signs up with it. The website forgets it as soon as its mail is out.
- The website keeps an application 90 days, then deletes it.
- Auditors read "You can read the applications; admins and operations answer them."
- "The website hasn't got its beta applications here yet: deploy the website with its migration 0013, then this page fills." means the website on this server isn't up to date yet.

## Protection mode

**Where:** Operations → Settings → Protection mode



Organisations whose documents are always sensitive (clinics, practices, care services, law firms, tax advisers) ask in the portal for the protection mode of their knowledge sources, with a declaration in four parts. Approved, the portal reads their documents only through their own review model (theirs, or the one the platform hosts for them on [Organisations](/organisations) → **AI and knowledge**), and what is derived from case files waits for a person there. The team checks the declaration for plausibility; the legal basis stays the organisation's.

**Open**, **Decided** and **All** filter the requests ("No requests." when there are none). Each line shows the organisation, **Requested** and when, and the organisation's state: **Off**, **Requested**, **On** or **Declined**. Open it for the declaration:

- **Organisation and responsibility**: who the organisation is and who is responsible.
- **Purpose and legal basis**: what the documents are for and on what legal basis it processes them.
- **Contract and data flow**: the agreement with the platform and where the documents come from.
- **Readiness**: its review model and who reviews what is derived from case files.

### How to check a request

Decide each request within **10 working days**. An open line says how long it has waited ("open 3 working days"); from the 7th working day it shows "over 7 working days: decide within 10".

**Checked by the console** (on every open request, ✓ or ✗):

- **Data processing agreement**: the organisation accepted version 2026-12-1 or newer, the first that names the duties of the protection mode (professional secrecy, a hosted review model on a separate order). Otherwise "Data processing agreement: 2026-11-6 accepted, 2026-12-1 or newer needed" or "… none accepted …".
- **Review model**: one is set and ready, "its own" or "hosted by the platform" ("Review model ready (its own)"). Otherwise "Review model set (hosted by the platform) but not ready", or "No review model set" when the organisation has none. While the organisation has the hosted one switched on, only that one counts, as in the portal: if it isn't reachable, no review model is ready.

While either shows ✗, **Approve** stays greyed out with "Approving waits for the points above." Decline instead and say what is missing.

**The checklist** (in the approve dialog; every point must be ticked):

| Part | Check |
| --- | --- |
| Organisation and responsibility | The organisation and its data protection contact are named and match its data processing agreement |
| Purpose and legal basis | The purpose and the legal basis under Art. 6 GDPR are named |
| | For special categories of data, an exception under Art. 9(2) GDPR is named |
| | A data protection impact assessment was made, or why none is needed is given |
| | The professional secrecy and the law it follows from are named |
| Contract and data flow | The review model's server is in the EU/EEA, or a basis under Chapter V GDPR is named |
| | How data are deleted is described |
| Readiness | Who approves what is derived from case files is named |
| | The review model was tested |

You check plausibility, not the law: the legal basis stays the organisation's. Before the first approval, the platform's own undertakings of confidentiality (from everyone with access, and from sub-processors who could take note) must be signed; the data processing agreement promises them.

### Deciding a request



1. Read the four parts and the console's checks above.
2. Click **Approve** or **Decline**.
3. **Approve**: tick every point of the **Checklist**; a **Note to the organisation** is optional (what to keep in mind). The protection mode goes on: its documents are then read only through its review model; without a ready one they wait.
4. **Decline**: pick a **Standard text** ("Add a standard text …") and add to it, at least 20 characters. The standard texts: accept the current data processing agreement first; no review model is ready; the legal basis for special categories is missing; parts of the declaration are empty or contradict each other; the server is outside the EU/EEA without a basis. The organisation sees the note and may ask again with a better declaration.
5. Click **Approve** or **Decline** in the dialog.

The decision then shows on the line (**Approved** or **Declined**, when, by whom, the note), and the organisation's audit trail notes it together with the points you ticked.

The decision then shows on the line (**Approved** or **Declined**, when, by whom, the note), and the organisation's audit trail notes it.

To end an approved mode: open the request and click **Switch off**. Say why in **Note to the organisation** (at least 3 characters; kept in the organisation's log) and click **Switch off**. Documents are read as for any organisation again.

| What you see | Why | What to do |
| --- | --- | --- |
| "The portal hasn't got the protection mode yet: update it to its migration 0512, then this page fills." | The portal is older. | Update the portal. |
| "This request is decided already." | Someone decided it first. | Look under **Decided**. |
| "The protection mode isn't on for this organisation." | It was switched off already. | Nothing to do. |
| "Tick every point of the checklist to approve." | A point of the checklist is unticked. | Check that point, or decline and say what is missing. |
| "Say in the note, in at least 20 characters, what the organisation has to add." | The note of a decline is too short. | Pick a standard text and add to it. |
| "The organisation hasn't accepted the current data processing agreement or has no ready review model yet." | A prerequisite changed after the page loaded. | Reload; decline with the matching standard text if it stays. |
