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
