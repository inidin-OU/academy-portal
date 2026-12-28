## Pricing

**Where:** Finance → Pricing



The price list, in the tabs **Plans**, **Add-ons**, **Learners (Pro)**, **Courses on request**, **Course features** and **Cost assumptions**. Organisation prices are net per month, learners' prices gross. Each paid plan should keep its target contribution margin even if AI, hardware and traffic cost the cost buffer's times as much; margins that miss it show in red.

All tabs are one draft. While something is changed, the bar at the bottom says "Unsaved changes": click **Save** there, or **Discard**. "Saved." confirms it. The portal reads plans and prices on every use, the learners' AI limit and the platform's AI budget per day within a minute; the public price list may show the old prices for five minutes.

### Plans

Each plan (Free, Pro, Business, Enterprise) is one line with its price a month and a year, its learners and its margin at the buffer (amber when it misses the target). Click it to open:



- **Published**: only a published plan can be subscribed to in the portal, and only then do its quotas apply. Until then nothing changes for anyone.
- **Price per month (€ net)** and **Price per year (€ net, empty: none)**.
- **Monthly active learners included**, and **100 more learners (€/month, empty: none)**.
- **Support per month (minutes, for the calculation)** and **Share of the base operation (€/month)**: they only feed the calculation.
- **Quotas**: **Knowledge sources**, **Knowledge documents**, **Knowledge storage (MB)**, **Processed pages per month**, **Media storage (GB)**, **File delivery per month (GB)**, **Live participant hours per month**, **Participants per live room**, **Creative rooms at once**, **Lab places at once**, **Lab storage (GB)** and **Course factory runs per month (empty: no limit)**, which counts the courses the course factory makes for an organisation in a calendar month.
- **Included functions**: so far one, **Own mascot**: the plan's organisations may show their own mascot to their people instead of the platform's ([Mascot](/mascot)). By default it is on for Business and Enterprise. Unlike quotas, a function applies whether the plan is published or not, so also during the beta. Switching it off sends the plan's organisations back to the platform's figure at once; their set stays. The website's price list shows per plan whether it includes its own mascot.

Below them the calculation, as you type: **AI (companion)**, **Infrastructure**, **Support**, **Payment fees**, **Direct costs today** and at the buffer, **Margin today** and at the buffer, and the price that would reach the target margin at the buffer; for 100 more learners their margin too.

### Add-ons



**Add-ons for organisations**: what organisations can get besides their plan. The kinds are fixed by the portal; prices are net. Nothing is offered until **Offered** is ticked, and only with the plans ticked.

- **Own lab node** and **100 GB more storage**: **with the plan**, billed with the plan's subscription, monthly or yearly like the plan: **Price per month (€ net)**, **Price per year (€ net, empty: none)**, **Direct cost per unit and month (€)**.
- **25 course factory runs**, **Onboarding, Team (Pro)** and **Onboarding, Business**: **paid once** at Stripe Checkout in the portal: **Price once (€ net)**, **Direct cost per unit (€)**.
- **Onboarding, Enterprise**, **Consulting (hour)** and **Subject review (hour)**: **asked for** in the portal, quoted and invoiced by the team under [Add-on invoices](/finance/addon-invoices); nothing is charged there. **Price (€ net, empty: quoted)** or, by the hour, **Price per hour (€ net, empty: quoted)**, with **Direct cost per hour (€)**.

For each, also the **Highest quantity** an organisation can take, **For the plans**, and what one unit **Adds per unit** to the quotas (e.g. 25 course factory runs, valid 12 months; empty adds nothing to the quotas). Below each, the margin: **Price per month**, **Price per unit** or **Price per hour**, the **Direct cost**, the **Payment fees**, the **Margin**, for one billed with the plan also the **Margin, paid yearly**, and the price that reaches the target; red where it misses it.

**100 GB more storage** says **not bookable yet**: the portal has no way to order it until media move to object storage, so ticking **Offered** is refused. Its price and margin stay for planning, and it can be given by hand with a plan (see [Organisation plans](/finance/organisation-plans)). "Update the portal first: it doesn't keep add-ons yet." means the portal's database is older than the console.

### Learners (Pro)



- **AI requests per learner and day**: what one learner may ask the AI a day.
- **Platform AI per day at most (€)**: the platform's whole AI budget a day for its learners.
- **Pro per month (€ gross)**, **Pro first year (€ gross, empty: none)** and **Trial (days)**: the same values as on [Pro](/finance/premium).
- **Speaking minutes a day, free** and **Speaking minutes a day, Pro**: voice minutes for learners without and with Pro.

Below, what each costs and earns at the buffer: **A free learner (heavy use)**, **Pro, monthly** and **Pro, yearly (per month)**.

### Courses on request



A single course a learner asks the course factory for. Per size (**Short**, **Medium**, **Long**): **Price (€ gross)** and **Course points** (what it costs in points with Pro). Below: **Pro points per billing month** and **Pro discount on courses paid with money (%)**, for when the points don't reach.

### Course features



What a course on request can have besides itself, for points or money: **Read aloud** (every lesson read aloud as it stands), **Audio version (one voice)** (a script for listening, with spoken review questions, offline in the learning app) and **Conversation of two voices**. For each, per course size, **Points** and **List price (€ gross)**, with about what a point is worth in Pro; **Who may buy it** (**Pro**, **Learners without Pro**; none: nobody); and **Offered**. Pro pays money less its discount on courses. Organisations have no points: their courses carry their own price.

### Cost assumptions



What the margins are calculated with. Replace these assumptions with measured values (AI usage, DeepL characters, storage, live hours, support time) as soon as there are some.

- AI: **AI input per 1M tokens**, **AI output per 1M tokens**, **Input tokens per request**, **Output tokens per request**, companion requests per learner and month (typical) and the AI requests of a heavy learner per month.
- Translation: **DeepL per 1M characters**, the course factory's sense check of a translation and its language course explanations written anew (both per 1M characters), **Characters per translation** and new translations per learner and month. The course factory takes its prices from here too.
- Infrastructure: **Base operation per month**, **Storage per GB and month**, **Delivery per GB**, **Live per participant hour**, **Knowledge processing per page**.
- People and payments: **Support per hour**, **Payment fee** (%), **Payment fee per charge**, **Average VAT of learners**, Pro functions and Pro support per learner and month.
- The yardstick: **Cost buffer (factor)** (how many times costs may rise) and **Target margin at the buffer** (%).

## Payment providers

**Where:** Finance → Payment providers



The platform's own accounts at the payment providers: Stripe for Pro, plans and the companion's orders; Mollie, Mangopay, Adyen and Viva for the marketplace. Keys are sealed for the portal and never shown again; each key is checked with the provider before it is stored. The portal reads these accounts again every minute: a change takes effect there within a minute. Connecting one is for accounting and the admins.

**Connected providers** lists only the connected ones, each folded to one line with its state; amber means something wants doing. "No payment provider is connected yet." until the first.

### Connect a provider



1. Click **+ Add payment provider** and pick it under **Which provider?**.
2. The dialog **Connect …** shows the setup as numbered steps. Step 1, **Enter these addresses at …**: copy the webhook addresses into the provider's dashboard (marked "Not known" while the console doesn't have the portal API's address).
3. Step 2, **Enter the keys from … and connect**: fill in the keys and click **Connect**. A failure shows in the dialog.



On success the dialog closes and the provider opens in the list with its addresses to copy. What you do in the provider's own dashboard is outside the console; the steps below follow the console's texts and weren't checked against the providers' dashboards.

Click a connected provider to open it: a badge shows **Test mode** or **Sandbox**; **Dashboard** opens the provider's own; its facts show the **Account**, the key's hint and when it was changed. **Change keys** opens its keys in a dialog; click **Save** there. **Disconnect** asks first; the portal stops using the account within a minute.

### Stripe

Takes Pro, organisation plans, the companion's orders and, as a marketplace, organisations' sales (Stripe Connect).

- Keys: **Secret key** (`sk_live_…`, `sk_test_…` or a restricted `rk_…` key; a test key puts the account in test mode) and **Webhook signing secret** (`whsec_…`, from the webhook endpoint you add in Stripe with the **Webhook address** and the events the dialog lists).
- Options: "Stripe calculates and collects tax (Stripe Tax, set up in Stripe)" and "Stripe issues an invoice for every one-off payment". To change only the options, leave both keys empty.
- Facts: the **Webhook** (whether it sends everything needed, what it lacks), the **Last event**, **Stripe calculates tax** and **Stripe Tax in the account** ("set up", "not set up" with what is missing, or "Stripe couldn't be asked"), **Invoices from Stripe**, and **Past payments read**.
- **Read past payments** fills the ledger from Stripe's past invoices and checkouts; it says how many it read and recorded.
- **Connect webhook** ("set up" or "not set up"): for marketplace sales charged on organisations' connected accounts, an endpoint in Stripe "listening to events on connected accounts" with its own signing secret. Copy its address into Stripe, then **Enter the signing secret**, paste **Its signing secret** and save; **Forget the secret** removes it.

:::caution
With automatic tax on, Stripe refuses every payment until Stripe Tax is set up in the account. Finish it in Stripe under Settings → Tax, or switch automatic tax off.
:::

### Mollie

The platform's Mollie account for the marketplace: its **API key** (`live_…` or `test_…`) takes what the platform sells itself; its OAuth app connects organisations' own Mollie accounts. Enter the **OAuth client id** (`app_…`) and **OAuth client secret**, and copy the **Redirect address of the OAuth app** into Mollie. Leave the API key empty to change only the OAuth app; **Remove the OAuth app** drops it (organisations can't connect their Mollie accounts then).

### Mangopay

One Mangopay account holds every seller's wallet. Enter the **Client id**, the **API key**, an **Email for webhook problems**, and tick **Sandbox** for Mangopay's test system. Saving points Mangopay's webhooks at the portal; the facts say how many point there. **Point the webhooks again** when some are missing.

### Adyen for Platforms

The merchant account, the balance platform and the liable balance account, three API keys and the HMAC keys of the two webhooks. Everything is entered again on a change. Tick **Live** for the live system, then: **Live Checkout prefix** (live only), **Merchant account**, **Balance platform**, **Liable balance account**, **Checkout API key**, **Balance platform API key**, **Legal Entity Management API key**, **Standard webhook HMAC key** and **Balance platform webhook HMAC key**. Copy the **Standard webhook address** and the **Balance platform webhook address** into Adyen. The facts show both **HMAC keys**; without them the portal accepts no webhook.

### Viva.com

The marketplace account sells with resale, the ISV account lets organisations sell with their own Viva accounts (agency); either can be left out, so tick **Marketplace account**, **ISV account** or both, and **Live** for the live system. Everything is entered again on a change.

- For both: **Name shown to sellers** and **Logo address**.
- **Marketplace account**: **Merchant id**, **API key**, **Payment source code** (as Viva's Self Care shows it), **Smart Checkout client id** and **Smart Checkout client secret**. Set up the marketplace webhook in Self Care with the address shown, and give the payment source the **Payment source's success address** and **Payment source's failure address**.
- **ISV account**: **ISV client id**, **ISV client secret**, **Reseller id** and **Reseller API key**. The **ISV webhook (registered by Academy)** is registered by saving; **Register the ISV webhooks again** when the facts say they are missing.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "Stripe didn't accept this secret key." | Wrong, revoked or the other mode's key | Copy the key again from Stripe's dashboard |
| "Enter the Stripe secret key and the webhook signing secret." | A first connection needs both | Fill in both |
| "Stripe Tax isn't set up in this Stripe account yet. …" | Automatic tax ticked, Stripe Tax unfinished | Finish it in Stripe under Settings → Tax, or untick it |
| "The webhook is incomplete: payments can be missed" | The endpoint in Stripe lacks events | Save the keys again (it adds them), or add them in Stripe |
| "No endpoint in Stripe points at the portal …" | No webhook added yet | Add it in Stripe with the address and events shown |
| "The webhook can't be read with this key …" | A restricted key may not read endpoints | Check the endpoint in Stripe's dashboard by hand |
| "Not known: the console doesn't have the portal API's address (PORTAL_API_URL)." | The console's environment lacks it | Operations sets PORTAL_API_URL on the console |
| "The console can't seal secrets: its CONSOLE_KMS_KEY is missing." | The console has no key | Operations sets CONSOLE_KMS_KEY |
| "The stored keys aren't sealed with the console's key yet: …" | Keys from before the console's key | The portal's deploy moves them (console-keys rekey), or enter them again |
| "Mollie didn't accept this API key." / "Mangopay didn't accept this client id and API key." / "Adyen didn't accept one of the keys." / "Viva didn't accept the credentials." | Wrong keys, or the other system's | Check live or test and copy again |
| "Adyen refused the account's details. …" | Merchant account or balance platform wrong | Check both in Adyen |
| "The provider couldn't be reached to check the keys. Try again." | The provider didn't answer | Try again later |

## When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "No payments yet." on the overview | Stripe isn't connected, or its webhook doesn't reach the portal | Connect Stripe under [Payment providers](/finance/providers) and check the webhook |
| "Say why first: a purpose and the ticket number or a few words." | The archive without a purpose | Fill in **Why you open people's data** |
| "The date is in the past." | **Until** of Premium lies before today | Choose a later day, or leave it empty |
| "This code is taken." | A voucher with this code exists | Choose another code, or leave it empty |
| "An organisation only buys a plan; a learner never buys one." | A voucher for one organisation on something else than a plan, or for one learner on a plan | Change **For** or **Who may redeem it** |
| "That is gone." | No learner with that email (a platform account of its own), no organisation with that address, or a voucher already revoked | Check the email or the address |
| "The portal's price list isn't set up in the database yet." | The portal's database lacks its price list | Update the portal first |
| "Update the portal first: it keeps this (a newer migration)." | The console is newer than the portal | Update the portal |
| "The portal can't sell this add-on yet: give it by hand with a plan instead." | **Offered** ticked for 100 GB more storage | Untick it; give it with a plan |
| "This add-on needs its price: …" / "That is more than the add-on's highest quantity." / "Only add-ons billed with a plan can be given with one." | An add-on without its price, or given beyond its limit or not billed with a plan | Enter the price, or stay within **Highest quantity** |
| "Connect the platform's Stripe account first." | Add-on invoices or Pro without Stripe | Connect Stripe |
| "The organisation has nobody the invoice can go to." | No Stripe customer and no one who asked | Ask the organisation for its billing contact in the ticket |
| "Stripe has this invoice with other lines already. Send it with those lines." | A started send made the invoice already | Click **Finish sending** with the lines shown |
| "Stripe's invoice for this request was voided: …" | Someone voided it in Stripe | Look at it in Stripe before anything is sent again |
| "This request has its invoice already." / "Only an add-on asked for that still waits gets an invoice here." | Sent already, or not waiting | Look under **Invoices sent** |
| "Stripe couldn't be read. Try again later." | Stripe didn't answer | Try **Read from Stripe** again later |
