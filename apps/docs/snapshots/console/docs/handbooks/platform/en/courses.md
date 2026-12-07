---
title: "Courses: materials, Creative Space and knowledge"
area: courses
order: 6
---

This part of the **Courses** area holds what the platform gives every course and every organisation
to work with: the standard material list, the platform's own Creative Space, and everything the course
factory reads from — its knowledge sources, the providers the platform pays for, the ranking of sites,
the glossary and the web search accounts. The topic kits and their jobs have a page of their own (The
course factory), and so do the lab's environments and references.

Who works here: members with the role **Global administrator** or **Courses** read and change these
pages. An **Auditor** reads them; their buttons are greyed out or not shown, and dialogs open with their
fields locked. A **Course reviewer** doesn't see this part of the area.

## How it fits together

These pages are four separate things that meet in the portal's courses.

**Standard materials.** A list of things courses often need (paper, pencils, scissors, a breadboard),
with a name and unit in each of the six interface languages, and an optional price, shop page and
picture. Organisations don't use the list directly: their administrators take single things or whole
categories from it into their own material catalog in the portal (Manage → Material catalog). What they
take becomes their own copy; later changes here don't reach it. Trainers then use the catalog in the
material kits of their courses and rooms. While an organisation keeps no catalog of its own, its kit
editor offers this list in the reader's language. Learners see a thing's picture from the platform's own
store, never from the shop, so a shop learns nothing about who looks at a list.

**Creative Space.** The portal's room for creative class work (a shared canvas, sketchbooks, boards,
projects, feedback). There are two kinds: each organisation's own, which its administrators switch on and
run in the portal, and the platform's, for platform accounts (people without an organisation). On this
console you only set the platform's: whether it is on, and who its trainers are — the platform accounts
that may open class rooms there.

**Knowledge.** The course factory writes courses from sources it reads. The platform's rule, the
**knowledge principle**, is that it keeps no knowledge: no page text, no quotes, no statements taken from
pages. It keeps only a register of sources — each address with its licence, what that allows, who let it
in, and a hash of its text to see a change — and reads the pages fresh for every piece of work. The
course factory finds its sources in this order:

1. The [Source register](/kits/sources): sources already let in, shared by the platform's topics.
2. The **sources by API** switched on under [Knowledge sources](/knowledge), for the course's field and
   language: public sources with an interface and terms that allow the use (Wikipedia, EUR-Lex,
   OpenAlex …).
3. The **knowledge providers** under [Knowledge providers](/knowledge/providers): sources the platform buys
   or subscribes to. What it uses from them goes into the register as a contract source, with the
   contract's rights and duties.
4. The **web search** under [Web search](/web-search): Mojeek first, Brave Search as fallback. Each hit is
   checked (robots.txt, reservations, its licence or the site's terms) before it may go into the
   register; a page whose use is unclear is neither used nor kept.

Every source gets its rank (**Official**, **Expert**, **General**, **Low**) from the
[Trusted sites](/knowledge/trust): when two sources disagree, the higher rank wins. The
[Glossary](/knowledge/terms) decides how technical terms are written in each language, for all later
courses.

| Part | Who changes it | Who reads it | What organisations see |
| --- | --- | --- | --- |
| Standard materials | Courses, Global administrator | Auditor too | They take things into their own catalog |
| Creative Space (platform) | Courses, Global administrator | Auditor too | Nothing: their own Creative Space is theirs |
| Sources by API, providers, trusted sites, glossary | Courses, Global administrator | Auditor too | Not the lists; their course runs also ask the sources by API |
| Web search accounts | Courses, Global administrator | Auditor too | Nothing |

Organisations never see the platform's register, providers or keys, and the platform never sees
theirs: an organisation connects its own knowledge providers under Administration in the portal, and
what its course runs read stays the organisation's. Terms an organisation's run finds serve that run
only; they don't go into this glossary.

The portal takes a change on these pages without a release: the sources by API and the trusted sites
within a minute, the providers and the search accounts at the very next search. Every change goes into
the console's log ([Console activity](/logs/console)); a key only as set, kept or removed.

## Creative Space

**Where:** Courses → Creative Space



The page has two parts: the switch, and the trainers.

### The switch

The line at the top says the state:

- **On: platform accounts can work in Creative Space.** Platform accounts see Creative Space in the
  portal and work in the rooms they belong to.
- **Off: platform accounts don't see Creative Space.** The area is hidden for every platform account.

**Switch on** or **Switch off** asks first ("Switch the platform's Creative Space on for every platform
account?"); confirm with the same label. It acts on the portal's next request. An organisation's
Creative Space doesn't change with it: that switch is its administrators' in the portal.

### Trainers

The **Trainers** are the platform accounts that may open class rooms in the platform's Creative Space
and run them. Each line shows the name, the email and **since** when the account is a trainer. With no
one appointed, the page says **No trainers yet.**

To appoint a trainer:

1. Make sure the person has a platform account (signed up without an organisation) and has set up a
   second step in the portal (an authenticator app or a passkey, under My account). The portal checks
   it again whenever the role is used.
2. Type the account's email into **Email of a platform account** and click **Add**.
3. The person shows in the list. They open their class rooms in the portal themselves.

Members of the platform team can't take part in Creative Space with their team account; someone on the
team who also teaches there needs a separate platform account.

To take someone out, click **Remove** on their line and confirm ("Take … out of the trainers? Their
trainer memberships end with it."). Every room membership they held as a trainer ends at once. Adding
them again later makes them a trainer again, but doesn't bring those room memberships back.

## Knowledge sources

**Where:** Courses → Knowledge sources



What the course factory reads: its register of sources, and the sources it asks through their own
interface. Under this page in the menu are [Knowledge providers](/knowledge/providers),
[Trusted sites](/knowledge/trust) and [Glossary](/knowledge/terms).

### The register

Four numbers about the platform's [Source register](/kits/sources):

- **Sources**: sources in use (checked and current, or changed since their last check).
- **Courses resting on them**: the platform's topics with modules in the module catalogue.
- **Statements**: the checkable statements of those modules, each resting on a source or on a model's
  check.
- **Up for review**: statements waiting for a person, for example because their source changed or was
  withdrawn. It turns amber when there are any; they are handled in the course factory.

Under them: "For each source the portal keeps its address, licence, what it allows and a hash of its
text, never the text itself." The link beside it shows how many web search accounts there are (or **No
web search account yet.**) and opens [Web search](/web-search).

### Sources by API

Sources asked through their own interface, under terms that allow it. For a run in their fields and
languages, their pages come before the web search's. The list is fixed in the portal's code, with what a
review of each one's terms found. It is on three tabs, each with its count:

- **Connected**: built into the portal and ready to switch on.
- **Next**: reviewed, but not built yet. Nothing to set.
- **Blocked**: "Not without permission or a licence". Nothing to set; each line says what is missing.



Each source is one line: its name and, for a connected one, **On** or **Off**, its **Trust** (for
example "Trust: Official") and, where it takes a key, **Key stored**, **Key needed** (amber: it answers
only with a key, and none is stored) or **Key optional**. Below the name are the conditions of its terms.
**Terms** opens the source's own terms page in a new tab.

The conditions, as they show:

| Condition | What it means for courses |
| --- | --- |
| **Name the source** | Each use names the source (attribution). |
| **Share alike** | Text taken over would put the course under the same licence, so only facts are used. |
| **Mark changes** | A changed text must say it was changed. |
| **Say the text isn't binding** | The source's texts are not the official version (for example a law portal's consolidated text). |
| **Licence per item** | Each record has a licence of its own, read per item. |
| **Summaries only** | Only summaries in our own words, no text. |
| **Own key** | The source wants a key of the platform's own. |
| **Bulk at night only** | Large amounts only in the source's night window. |
| **Announce bulk use** | Large amounts must be announced to the source first. |
| **Written permission needed** | Not usable without the provider's written permission (a reason to block). |
| **Commercial licence needed** | Not usable without a paid licence (a reason to block). |
| **Non-commercial only** | The terms exclude commercial use (a reason to block). |
| **No endorsement implied** | Courses must not suggest that the source endorses them. |
| **Preview, may change** | The interface is a preview and can change without notice. |
| **Written by an AI, not a source to cite** | The content is generated by a model, so it can't be a source. |
| **No conditions** | The terms ask nothing in particular. |

### Set up a connected source

Only connected sources have **Settings** (on the line, or click its name). The dialog **Settings of …**
holds:



- **Use this source in course runs**: ticked, the factory asks it; unticked, it is skipped.
- **API key** (or **New API key** when one is stored), only for sources that take one. The line under it
  says "No key needed.", that a key is optional (with one the source allows more requests) or that a key
  is needed. A stored key is never shown: the field stays empty, "A key is stored." shows, and leaving
  it empty keeps the stored key. **Remove the stored key** deletes it.
- **Contact**: an email address or page that goes into the User-Agent of every request. Where the
  source asks for one ("The source asks for a contact."), give an address that someone reads.
- **Trust**: the rank its pages get. Leave the suggested one unless you know better.
- **Requests per minute**: how fast the factory may ask (1 to 600). Keep within the source's terms.
- **Languages**: which of de, en, fr, es, it, et the source is asked in. At least one.
- **Fields**: the subject fields it serves — **Law**, **Tax**, **Health**, **Security**,
  **Standards**, **Products**, **Technology**, **Science**, **Business**, **General**. None ticked: every
  field.

To switch a source on:

1. Click **Settings** on its line.
2. Tick **Use this source in course runs**.
3. If it shows **Key needed**, enter the **API key** (you get it from the source's own site; that part
   happens there). Give a **Contact** if the source asks for one.
4. Check **Languages**, **Fields**, **Trust** and **Requests per minute**, then click **Save**.
5. The line shows **On**. The portal's nodes use it within a minute.

## Knowledge providers

**Where:** Courses → Knowledge sources → Knowledge providers



Sources the platform buys or subscribes to — a specialist publisher, a paid database — asked through
their own interface: a **REST search** or an **MCP server**. Their content is read for the work at hand
and never kept. The course factory asks the switched-on providers before the web search; each result it
uses goes into the [Source register](/kits/sources) as a contract source, carrying the contract's rights,
duties and cautions and the provider's trust. When the providers bring enough, the web isn't searched.

Each provider is one folded line: its name, its interface and address, "This month: … calls, … €", when
it was last changed, and **On** or **Off**. Click the line to unfold it: it shows what the contract
allows and, for writers, **Try a search**. With none set up, the page says **No providers yet.**

### Add or change a provider

1. Click **+ Add a provider** at the top, or **Change** on a provider's line. The dialog has four parts.
2. **Connection**:
   - **Name** (2 to 120 characters) and **Interface**: **REST search** or **MCP server**.
   - **Address (https)**: the search address or the MCP server's address. Only https.
   - **Header for the key**: the header the key goes in, for example `Authorization` or `X-API-Key`.
     Empty: no key is sent.
   - **Key**: with its prefix, for example `Bearer …`. It is sealed and never shown again; with a key
     stored, leaving the field empty keeps it, and **Remove the stored key** deletes it.
   - For a REST search: **Method** (`GET` sends the search text as a parameter, `POST` in a JSON body),
     **Query parameter** (the parameter's name, `q` if empty) and **Fixed parameters**, one `name=value`
     per line, sent with every search.
   - For an MCP server: **Search tool** (the tool's name, required), **Query argument** (the tool's
     argument for the search text, `query` if empty), **Fetch tool** (optional: a tool that fetches a
     result's full text) and **Address argument** (the fetch tool's argument for the address, `url` if
     empty).
3. **Mapping**: where the answer keeps its results, as dot paths like `data.items` or `0.title`.
   **Results at** is the list (empty: the answer is the list); **Title at**, **Address at** and **Text at**
   are the fields of each result (`title`, `url` and `text` if empty).
4. **Rights and duties**: the contract, as you read it.
   - **What the contract allows** (required): a sentence or two. It shows on the provider's line and
     goes with every source taken from it.
   - **Duties**: one per line (for example "Name the publisher").
   - **What to watch**: cautions, such as an end date.
   - **Terms page** and **Contract notes** (contract number, volume, contact).
   - **Trust**: the rank its sources get (**Expert** unless you choose otherwise).
   - **Languages**: two letters each, separated by commas. Empty: every language.
5. **Costs**: **Cost per call (€)** and **Monthly cap (€)** (empty: no cap). A provider whose month
   would go over its cap isn't asked until the next month. Tick **Use in course runs** to switch it on.
6. Click **Save**.



The platform doesn't check the contract: what you enter is the platform's own statement of what it
bought, and it travels with every source taken from the provider. The provider's account, key and
contract are made in the provider's own systems; the console can't check those.

### Try a provider

Before switching a provider on, try it:

1. Unfold its line and open **Try a search**.
2. Type **A test search** (2 to 300 characters) and click **Try a search**. The portal searches; this can
   take a few seconds.
3. "It answered with … hits (nothing of it is kept):" lists each hit's title, address and how many
   characters of text came back. "Nothing came back: …" gives the provider's reason.

The test is a real query: it is recorded and counts towards the month's calls and cost.

**Remove** on a provider's line deletes it with its key, after asking ("Remove the provider …? Its key is
deleted.").

## Trusted sites

**Where:** Courses → Knowledge sources → Trusted sites



Each source gets its rank from its site: official (laws, authorities, standards bodies, vendors' own
documentation) before expert, before general, before low. When two sources disagree, the higher rank
wins; between sources of the same rank, the newer one decides. A site is official or expert only in the
fields it is responsible for; outside them it counts as a general source. A site on no list counts as
general.

The list joins the built-in entries, which come with the portal, and the team's own entries, which come
first. Use **Filter by host, group, note or field** to narrow it; "… of …" says how many show. Fields
are matched by the names the **Fields** column shows (for example "Law"). **No site matches.** when
nothing does.

The columns:

- **Host**: a host like `example.org` (with its subdomains) or a suffix like `.gouv.fr`; below it the
  group and note, if any.
- **Trust**: **Official**, **Expert**, **General** or **Low**.
- **Licence**: what the site publishes under, when the site says nothing itself: **Public domain**,
  **Official work** (laws and official texts, free to reuse), **CC0**, **CC BY**, **CC BY-SA**, **Open
  documentation**, **Copyrighted** — or **From the page**, when each page's own licence counts.
- **Responsible for**: the fields where its rank holds; "every field" when none are set.
- **Kind, check interval**: what kind of source it is, and how often its sources are checked again:
  **Legal act** (every day), **Authority** and **Vendor docs** (every 7 days), **Standard**, **Reference
  work**, **Article** and **Blog or forum** (every 30 days), **Textbook** (every 90 days) — unless the
  entry sets its own interval.
- **Entry**: **Built in** or **Own**.

### Add or change a site

1. Click **+ Add a site**, or **Change** in a site's row. Changing a built-in entry saves an own entry for
   the same host, which then comes first.
2. For a new site, enter the **Host**. A host can't be changed later; remove the entry and add a new one.
3. Set the **Trust** and the **Licence** (or **From the page**).
4. **Group** (optional): sites of one group don't confirm each other, since a statement needs two
   independent sources; give sites of one publisher the same group. **Note**: why the entry is there.
5. **Kind of source**: one of the kinds above, or **As its address suggests**. **Check every … days**
   (1 to 365; empty: as the kind suggests).
6. Tick what it is **Responsible for** (none ticked: every field) and click **Save**.



Saving ranks the register's sources on that host again at once (their licence stays as it was checked);
the portal's nodes take the new list within a minute. **Remove** is offered only for own entries: after
asking, the host's sources are ranked again by the built-in list if it knows the host, and as general
sources otherwise.

## Glossary

**Where:** Courses → Knowledge sources → Glossary



How courses write each technical term, per field and language. Course runs add the terms they find; a
term you save stays as you set it, for all later courses of that field and language. Each term has a
**Kind**:

- **Original**: kept as in the original language, as the field uses it (for example "Commit" in German).
- **Official**: the official term of the language, as the law uses it (for example "Verantwortlicher"
  for data controller).
- **Established**: an established term of the language (for example "cortafuegos" for firewall).
- **Product name**: a product's name, never translated.

**Search terms** searches the term and how it is written. **Field** (**All fields** or one) and
**Language** (**All languages** or one) filter the list; the count beside them shows how many are shown.
The table lists at most 500 terms, so narrow it with the filters. **No terms yet.** when there are none.

The columns: **Field**, **Language**, **Term** (with **Set by the team** under a term the team fixed,
and when it last changed), **Written as**, **Kind**.

To fix a term:

1. Click **Change** in its row. The dialog shows the term with its field and language.
2. Set **Written as** and the **Kind**, and click **Save**.
3. The term is marked **Set by the team**; later runs keep it as it is.



**Remove** deletes a term after asking ("Remove the term …?"). A later run that finds the term may add it
again, not fixed.

## Standard materials

**Where:** Courses → Standard materials



What courses often need, in every language of the interface (en, de, fr, es, it, et), with an optional
price, shop and picture. Organisations take things from it into their own catalog. Things are archived,
not deleted, since organisations' copies point back to them.

**Find a thing** searches the names in every language; **Show archived things** shows the archive too.
**Nothing yet.** when the list is empty.

Each thing is one line: its name (English, or the first language that has one), its **Category** and,
once archived, **Archived**. Below: the price per unit, the picture's state and when it last changed. The
picture's state is one of:

- **No picture**
- **Picture made with AI**
- **Own picture**: uploaded, or taken from a shop's page.
- **Picture queued**: waiting for the portal to make it with AI.
- **Picture failed: …**: with the reason the portal gave. Queue it again, or upload one.

Pictures show as text only: the console's pages load no images from the portal.

On each line: **Change**, **Archive** (or **Restore** for an archived thing), **Make a picture with AI**
(not for archived things, and greyed out while one is queued) and, when it has one, a link to its
**Shop page**.

### Add or change a thing

1. Click **+ Add a thing**, or **Change** on a thing. The form opens in a dialog.
2. Choose the **Category**: **Paper**, **Writing and drawing**, **Painting**, **Crafting**,
   **Modelling**, **Textiles**, **Office**, **Tech**, **Safety** or **Other**. Organisations browse and
   take things by category.
3. Give a **Price per unit (€)** if you know one. It is a reference price ("about …" in the portal), not
   a price anyone pays here.
4. Enter the **Shop page** (http or https), if there is a good one.
5. Optionally click **Read the shop's page**: the portal reads the page once (up to 20 seconds) and
   shows "Found on …:" with the title (or "no title"), the price (or "no price") and "a picture" (or "no
   picture"). **Take it into the form** copies the address, the title (only into an empty English name),
   the price (only when it is in euros) and the picture; **Cancel** drops it. Many big shops refuse such
   reads; then the page says so and you upload a picture instead.
6. **Picture**: **Upload a picture** (JPEG, PNG or WebP, at most 5 MB) or **Remove the picture**. The
   picture goes into the portal's store, but is kept on the thing only when you save.
7. Fill in **Names** and **Units** per language (at least one name). A missing language falls back to
   English, then German, in the portal.
8. Click **Save** at the bottom of the dialog. **Cancel** closes it without saving.



**Archive** takes a thing out of use; copies organisations already took stay in their catalogs.
**Restore** brings it back.

### Pictures made with AI

**Make a picture with AI** on a thing, or **Make pictures for all without one** at the top, queues
pictures; the portal makes them one at a time, in one fixed product-photo style, with the platform's
OpenAI provider. The console asks first ("Make pictures with AI? Each costs the platform's OpenAI
budget."), then says how many are queued. Archived things are left out.

These buttons need an OpenAI provider for the platform's AI under [AI providers](/ai) (at OpenAI's own
address, with a key). Without one they are greyed out and the page says "Pictures with AI need an OpenAI
provider for the platform's AI."

## Web search

**Where:** Courses → Web search



The accounts the course factory searches the web with. Mojeek comes first: its own index, a British
provider, and its terms allow use with AI. Brave Search is the fallback. They answer in the listed order:
the next one is asked when the one before fails, finds too little or has used its month's budget. The
portal reads them again for every search. Without an account the factory finds no new sources on the web
(the tab's count turns amber and the page says so); sources by API and providers still answer.

The page has two tabs: **Accounts** and **Try the search**.

### Accounts

Under **Search accounts (…)** each account is one line: its place in the order and its name, its
provider, "Key …" (the key's start and end, so you can recognise it), this month's queries and euros
against its budget ("of … €", or "no limit"), "no price set" when it has no price, and "Checked …: it
answered." or, in amber, "Last check failed: …".

- **↑** (Up) and **↓** (Down) move an account in the order.
- **Check** sends one query with the stored key and keeps the result on the line. It costs one query at
  the provider.
- **Change** (or the account's name) opens it.

To add an account:

1. Click **+ Add a search account**. Step 1 of 2 asks **Which search service?**: **Mojeek
   (recommended)** or **Brave Search**, each with its published price.
2. Step 2: enter the **API key** from the provider's own dashboard (that part happens there, not in the
   console). It is checked with one query, then sealed; it is never shown again. **Back** returns to the
   services.
3. Optionally give a **Name** (without one, the provider's name is used). The **Price per 1,000
   queries (€)** is filled in with the published price; change it to your contract's. Set a **Monthly
   budget (€)** (empty: no limit).
4. Click **Check key and add**. The new account goes to the end of the order.



To change an account, open it: change its **Name**, enter a **New API key** (empty keeps the stored key;
a new one is checked first), its **Price per 1,000 queries (€)** or its **Monthly budget (€)**, and click
**Save**. **Remove** in the same dialog deletes the account with its key, after asking.

### Try the search

One real query through the accounts in their order, to see what the factory would find. Type a **Search
term** and click **Search**: the hits show with their address, date and snippet, and "Answered by …"
names the provider that answered; **No results.** when none came back. It costs one query and counts in
the month's use.



## When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "No platform account has this email. …" when adding a trainer | The email belongs to no account without an organisation. | Ask the person for the email of their platform account, or to sign up without an organisation first. |
| "This account has no second step yet …" | Trainers need an authenticator app or a passkey. | The person sets one up under My account in the portal; then add them again. |
| "Set up an OpenAI provider for the platform's AI first." | No OpenAI provider for the platform's AI. | Add one under [AI providers](/ai), then queue the pictures. |
| **Picture failed: …** on a thing | The portal couldn't make the picture. | Click **Make a picture with AI** again, or upload one. |
| "Only JPEG, PNG or WebP pictures." / "A picture has at most 5 MB." | The file's type or size. | Convert or shrink it and upload again. |
| "Only http and https addresses." | The shop page isn't a web address. | Enter the full address with `https://`. |
| "The page couldn't be read, or shows nothing to take. …" | The shop refuses reads by servers. | Upload a picture and enter the price by hand. |
| "The portal couldn't do this." | The portal's job for the upload, the shop page or the test search failed. | Try again; if it keeps failing, ask operations whether the portal runs. |
| "This source can't be switched on: …" | The source is under **Next** or **Blocked**. | Only **Connected** sources switch on. |
| "Check the fields." when saving a source | It needs a key and none is stored, or no language is ticked. | Enter the **API key**, tick at least one language. |
| "The provider didn't accept this key." | The search service refused the key. | Copy the key again from the provider's dashboard. |
| "The provider answered with an error. Try again later." | The search service failed (for example its rate limit). | Try **Check** later. |
| "The console can't seal secrets: its CONSOLE_KMS_KEY is missing." | The console has no key to seal keys with. | Operations sets the console's `CONSOLE_KMS_KEY`; until then no key can be stored. |
| "Add a search account first." on **Try the search** | There is no search account. | Add one on **Accounts**. |
| **Last check failed: …** on an account | The last **Check** got an error. | Read the reason; check the key and budget at the provider, then **Check** again. |
| "Nothing came back: …" when trying a provider | Wrong address, key or mapping. | Check **Address (https)**, the key's header and prefix, and the dot paths under **Mapping**. |
| **Key needed** in amber on a source | The source answers only with a key, and none is stored. | Enter it under **Settings**. |
| **Up for review** above zero | Statements wait for a person. | Handle them in the course factory ([Source register](/kits/sources)). |
