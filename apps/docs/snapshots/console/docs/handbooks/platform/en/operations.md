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

[Erasures](operations.erasures.section.md)

[Settings](operations.settings.section.md)
