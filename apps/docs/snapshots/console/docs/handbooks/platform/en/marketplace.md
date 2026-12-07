---
title: "The marketplace"
area: finance
order: 8.5
---

As a marketplace, organisations sell their courses, live sessions and mentoring through the platform's payment accounts: the money comes in there, and the platform pays each organisation its share. Without the marketplace each organisation sells only with its own payment account, and the platform is no middleman. Administrators decide whether and how the platform runs it; the finance team (the role **Finance**) books balances, pays out and reports; auditors read.

## How the marketplace fits together

### Off by default: no middleman

A fresh platform has the marketplace off: "Off: organisations sell with their own accounts only." Each organisation connects its own Stripe (or Mollie, Viva, Adyen) account in the portal and is the seller; the platform sees nothing of that money. Switching the marketplace on makes the platform the seller or intermediary of other organisations' offers, with duties under consumer, commercial and platform law (withdrawal information, seller identification, reporting for platform operators under DAC7) and with VAT, invoices and bookkeeping for these sales. Whether to run the platform that way is your decision; Academy points it out and restricts nothing. Have it checked for your country.

### The chain

1. **The switch** ([Marketplace](/finance/marketplace), administrators): on or off, who sells (**Sale model**), and what organisations may use.
2. **The terms**: the payout ways, the commission, the holding period, the payout interval, refunds, disputes, seller data and invoices; for all organisations, or other ones per organisation as an **exception**. Changes of the main terms reach organisations only after 15 days' notice.
3. **A sale**: a buyer pays in the portal through the platform's account. Each order keeps the sale model, commission and terms that applied to it. Academy (or Stripe) calculates the tax with the [Tax rates](/finance/marketplace/tax-rates) and issues the buyer's invoice.
4. **The balance** ([Balances and claims](/finance/marketplace/balances)): each sale books the organisation's share, held until the holding period ends, then available. Refunds and disputes take it back; a negative balance becomes a claim.
5. **The payout** ([Payout runs](/finance/marketplace/runs)): weekly or monthly a run pays each organisation its available share, once its seller data is complete; with a statement (self-billing) or against its invoice. Each month the platform issues its commission invoice to organisations selling as seller.
6. **The report** ([Sellers' report](/finance/marketplace/seller-report)): once a year, what every seller sold and got, for the platform operators' report (DAC7).

### The two sale models

| | The organisation sells, the platform arranges the sale (agency) | The platform sells in its own name (resale) |
| --- | --- | --- |
| Seller towards the buyer | The organisation | The platform |
| Buyer's invoice and its tax | In the organisation's name; it owes the tax | The platform's; the platform owes the tax |
| Duties towards consumers | The organisation's | The platform's |
| What the platform earns | A commission, invoiced monthly | The difference: the organisation supplies the platform and gets its share |

Until someone chooses, sales are booked as resale. A change applies to new orders only.

### A payout's states

A run is **waiting for release**, then **released** (or **cancelled**). Each payout in it is **ready**, **withheld** (seller data missing, no self-billing agreement, or no ready account at the provider), **released**, **paid**, **failed** or **cancelled**.

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Global administrator | Everything | The switch, the payout settings, the exceptions, the tax rates, who schedules runs; and all accounting does |
| Finance (accounting) | Everything | Prepares, releases and cancels runs, marks payouts, reminds sellers, records settlements, opens commission invoices, downloads the files |
| Auditor | Everything | Nothing; no SEPA file and no report files with full tax numbers and IBANs |

Others see the administrators' settings with the line "Only the platform's administrators change these settings."

### Where it meets the portal

Organisations choose, where they may, between their own account and the marketplace under Finances → Sales & payments in the portal, fill in their seller data there, agree to self-billing, connect their account at the payout provider, see their balance, statements and commission invoices, and get the mails about changed terms and missing seller data. Buyers see only the checkout and their invoice.

## Marketplace

**Where:** Finance → Marketplace



The line at the top shows the marketplace **on** or **off**, the sale model (or "No sale model chosen"), the payout ways (or "No payout way chosen"), and links to [Balances and claims](/finance/marketplace/balances) and [Payout runs](/finance/marketplace/runs). Below it, **Announced changes of the terms**, then the tabs **Switch**, **Payout ways**, **Commission and schedule**, **Refunds and disputes**, **Seller data and invoices** and **Exceptions**. Everything on this page is changed by administrators only.

### Announced changes of the terms



While the marketplace is on, a new **Sale model**, **Commission (share)**, **Commission (fixed per sale)**, who bears the provider's fees (**Payment service fees borne by**), **Holding period**, **Payouts** (the interval), **Commission on refunds** or **Costs of disputes borne by** doesn't apply at once (Terms for Organisations, Annex C). Saving records it as an announced change: the portal mails the global administrators of every organisation it affects, in their language, and applies it 15 days after that mail, for sales from then on. Everything else you save applies at once. While the marketplace is off, everything is saved at once.

The line, with the number of changes and when the next takes effect, opens on a click and lists each change: for **The platform's defaults** or one organisation, each term from its old value to the new, who asked and when, and its state: "The organisations are being mailed; it takes effect 15 days after that.", "Mailed to … organisation(s) on …; takes effect on …", "Took effect on …" or "Withdrawn on …".

One change of the defaults, and one per exception, can be open at a time. To announce another, **Withdraw** the open one first: it asks, and the organisations already told get a mail that it doesn't come. Removing an exception sets its own commission and sale model back to the defaults the same way.

### Switch

**Status** says since when and by whom the marketplace is on, or that it is off. Without a Stripe account the page says "The platform has no Stripe account yet; organisations can sell through it only once it is connected." with **Go to the payment providers**.

To switch the marketplace on:

1. Read **Before you switch the marketplace on**: the platform becomes seller or intermediary, VAT, invoices and bookkeeping lie with the platform, how the money reaches organisations is set in the payout settings, and the decision is yours.
2. Under **Who sells**, choose "The organisation sells, the platform arranges the sale" or "The platform sells in its own name" (see The two sale models, above). It has to be chosen before switching on.
3. Under **What organisations may use**, choose:
   - **Their choice: own account or marketplace**: each organisation decides under Finances → Sales & payments.
   - **Marketplace only**: organisations don't connect their own account; single ones may as an exception.
   - **Own account, marketplace as an exception**: as without the marketplace; single organisations may sell through the platform as an exception.
4. Set up the payout settings (the next tabs) and the [Tax rates](/finance/marketplace/tax-rates) first, if Academy issues the invoices.
5. Tick "I have read the notes and know that the legal and tax duties then lie with the platform." and click **Switch the marketplace on**.

While it is on, **Save** keeps changes to who sells and what organisations may use ("Saved."), and **Switch the marketplace off** asks first. Organisations then sell only with their own account; open orders through the platform are still confirmed.

### The payout settings

The tabs **Payout ways**, **Commission and schedule**, **Refunds and disputes** and **Seller data and invoices** are one form. Change what you need on any of them, then click **Save payout settings** in the bar at the bottom; the bar says "Unsaved changes: they apply on every tab of the payout settings." until you do, then "Payout settings saved.". The settings apply to all organisations unless an exception says otherwise; each order keeps what applied to it. Which rules apply to VAT, reporting duties, payment services and consumer protection depends on your country and partly on the buyers' and organisations': Academy supplies the figures, seller data and exports and checks no law.

### Payout ways



The payment providers organisations' money may go out with. Turn on one or more with **+ Add payout way** (choose under **Which payout way?**) and **Remove**. Where several are on, each organisation picks one.

- **Stripe Connect**: you sign up yourself. Platforms in the EEA, Switzerland and the UK; sellers in other regions only with limits. Stripe calculates tax and issues invoices, also for organisations.
- **Mollie Connect**: a partner account; whether Connect is available for your country, Mollie's partner team tells you. Money can be held for at most 90 days; no private individuals as sellers.
- **Mangopay**: a contract through sales; platforms in the EEA and the UK. Money can be held without a time limit; private individuals can sell. Its webhooks are not signed.
- **Adyen for Platforms**: a contract through sales, with a minimum invoice; platform and payouts fully controlled by API.
- **Viva.com**: a contract and a review of the marketplace; all sellers of a marketplace need the same currency.
- **Manual: statements and a payout file**: Academy prepares statements and a SEPA file; the money leaves your bank. With the organisation as seller this can be a payment service needing a licence, and providers' terms don't allow collecting money for others outside their marketplace products.

Each provider's account is connected under [Payment providers](/finance/providers). Mollie, Mangopay, Adyen and Viva take marketplace payments only where Academy calculates tax and issues the invoices (on **Seller data and invoices**); the page warns when that isn't set.

With **Stripe** on, three choices:

- The dashboard organisations get: **Express dashboard for organisations** (a light dashboard by Stripe; the platform sets the payout schedule), **Full Stripe dashboard** (the organisation manages its account in Stripe itself) or **No Stripe dashboard** (everything runs through Academy; private individuals in the Netherlands can only sell this way).
- Who bears losses: **Stripe bears losses (managed risk)** (Stripe checks organisations and carries losses from balances that can't be recovered) or **The platform bears losses** (needed for some charge types; Stripe first asks you to acknowledge the liability in your platform profile).
- How the payment runs when the organisation sells: **Payment on the organisation's account** (it bears Stripe's fee and disputes; invoice and tax run on its account) or **Payment through the platform for the organisation** (the platform bears Stripe's fee and disputes and issues the invoice in the organisation's name).

**Klarna** is a payment method of the providers, not a provider of its own: tick it for each provider where you have Klarna. It is only for consumers: Academy never offers it on organisations' purchases (plans).

### Commission and schedule



- **Commission**: **Percent of the net price** (on the price without VAT; 0 for no commission) and a **Fixed amount per sale (€)**. Then who bears the provider's fees: **The platform bears the provider's fees** (out of the commission) or **The organisation bears the provider's fees** (added to the commission).
- **Hold and payouts**: **Days until a share can be paid out** (counted from the payment; for a live session not before its date; withdrawal periods differ by country), **Minimum payout (€)** (smaller balances wait for the next run), **Weekly** or **Monthly** runs, and **Accounting releases each run** (a person releases each run under Payout runs) or **Runs are released automatically** (each run goes out as soon as it is prepared).
- With manual payouts, **The platform's bank account for manual payouts** the SEPA file pays from: **Account holder of the payouts**, **IBAN** and **BIC (optional)**.

:::caution
Mollie holds money for at most 90 days: with Mollie on, keep the days until a share can be paid out at 89 or fewer. The page warns otherwise.
:::

### Refunds and disputes



- **Refunds and disputes**: **Refund with all fees** (a refund returns the commission in proportion, the provider's fees in it too: the platform bears what the provider keeps) or **Keep the commission** (a refund takes back only the organisation's share).
- **Until someone refunds too often**: once a buyer, or one organisation's sales, had this many refunds within the period, further refunds keep the commission. **Refunds per buyer**, **Refunds per organisation** and **Within days**; 0 turns a limit off.
- **Disputes and claims**: **The organisation bears disputes** (amount and fee of a dispute come off its balance; a won dispute is credited back) or **The platform bears disputes** (the platform carries amount and fee), and the **Days until a negative balance becomes a claim** (until then it is set off against later payouts).

### Seller data and invoices



- **Required seller data**: the fields an organisation must fill in before it is paid: legal name, address, country, tax number, VAT number, registration number, IBAN. Payouts wait until they are filled and, with self-billing, agreed to.
- **Billing the organisation's side**: **Academy issues the statement (self-billing)** (needs the organisation's agreement; its form is set by the law that applies) or **The organisation invoices the platform** (Academy shows what to invoice and pays on the organisation's invoice).
- **Tax and invoices**: **Stripe calculates tax and issues the invoices** (Stripe Tax and Stripe's invoices, where Stripe can; not for sales charged on organisations' accounts) or **Academy calculates tax and issues the invoices** (with the tax rates: the buyer's invoice in the seller's name, numbered per seller, and the monthly commission invoice to organisations selling as seller).
- The platform's details on its own invoices (resale, commission) and the sellers' report: **The platform as issuer: name**, **Address**, **VAT number** and **Registration number**. The XML report takes the platform's country from the VAT number.

### Exceptions



**Exceptions per organisation**: an exception replaces the default for one organisation, e.g. its own account despite "Marketplace only", or other terms. Each line shows the organisation, what differs (own account, marketplace, seller, commission, providers) and how it sells now. Exceptions apply once the marketplace is on; you can prepare them already.



1. Click **+ Add exception**.
2. Under **Organisation**, pick it (**Choose an organisation …**) and add a **Note** (a contract, a ticket).
3. Set what differs; each field starts at **As by default**:
   - **Own account** and **Through the marketplace**: **As by default**, **Allowed** or **Not allowed**.
   - **Who sells**: **As by default** or one of the two models.
   - **Percent of the net price** and **Fixed amount per sale (€)**: empty keeps the default, shown greyed.
   - **Payment providers**: untick **As by default** to choose the providers this organisation may be paid through.
4. Click **Save exception**.

An exception has to change at least one default. Who sells and the commission follow the 15 days' notice while the marketplace is on. **Edit** opens one again; **Remove** asks first: "Remove the exception of …? It follows the defaults again. Its own commission and sale model go back to the defaults as an announced change: its administrators are mailed, and it applies 15 days later." (while the marketplace is off: "… It follows the defaults again, at once.").

## Balances and claims

**Where:** Finance → Marketplace → Balances and claims



What every organisation is owed from marketplace sales, in three tabs.

### Balances

Each organisation with marketplace sales: **Held** (shares still in their holding period), **Available** (what the next run can pay), **Total owed**, the platform's **Commission** on them, and its **Seller data**: **complete**, or the fields still missing (and "self-billing" while it hasn't agreed). Missing seller data withholds its payouts: ask the organisation to fill them in the portal, or let a run remind it. "No marketplace sales yet." until the first.

### Claims



Organisations whose balance is negative after refunds or disputes, with the amount, since when, and "older than the claim days" once it is past the days set in the payout settings. Later payouts set a claim off by themselves. When an organisation paid outside Academy (a transfer):

1. Click **Record settlement** on its line.
2. Enter the **Amount settled (€)** (at most what it owes) and **How was it settled? (e.g. transfer of 12 Nov)**.
3. Click **Record settlement**.

It is booked as an adjustment in the organisation's balance and kept in its audit trail.

### Commission invoices



**Commission invoice**: the platform's monthly commission invoice to an organisation selling as seller (agency), for a finished month. Choose the **Organisation** and the **Month** and click **Open the invoice** (a PDF).

:::caution
The commission invoice gets its number the first time someone who writes in finance (admin, accounting) opens it, once. Open it only when you mean to issue it. Auditors open only invoices already issued; the organisation's own download in the portal issues it too.
:::

A month ends at midnight in UTC on its last day. A sale whose payment is reported only after the month's invoice was issued gets a **corrective invoice** for that month: its own number from the same series, the month and the rate of the invoice it corrects, and a line naming that invoice. The portal issues it within six hours; opening the month here in accounting issues it at once. A month whose refunds outweigh its sales gets a **credit note** instead of an invoice: its own number from the same series, the refunds at the rate of the invoices of the refunded sales, and those invoices named on it; refunds of invoices at different rates get one credit note per rate. A month that comes to exactly nothing gets no document. Below the button the month's documents are listed, **Invoice …**, **Credit note …** and **Corrective invoice … for …**; each opens as a PDF.

## Payout runs

**Where:** Finance → Marketplace → Payout runs



A run pays each organisation its available, unpaid share as of its cutoff, from the minimum payout up. Organisations with incomplete seller data, without a self-billing agreement, or without a ready account at the provider are withheld; the run shows why ("no ready Stripe account", "no connected Mollie account", "no Mangopay account ready for payouts", "no Adyen account ready for payouts", "no Viva account ready for payouts", or the missing fields). Releasing a run books the payouts.

**Scheduled runs**, at the top, says who prepares the weekly or monthly run: "the portal prepares the weekly or monthly run (the console's timer is off)" or the console. Administrators switch it with **Let the console schedule** or **Let the portal schedule**; it asks first. From then on that side's timer prepares and releases the scheduled runs, and the other's stops; runs already prepared stay as they are. Never both.

**Show runs** narrows the list to **All**, **waiting for release**, **released** or **cancelled**. Each run is one line: "Run …", its provider, its total, the number of payouts and how many are withheld, who prepared it and when ("the schedule" for a scheduled one), who released it ("automatic release" when it went out by itself; only "released …" when the console's log names nobody, e.g. a run the portal's own timer released), and its state; open runs start open. Each payout shows the organisation, its amount and state.

### Pay out by SEPA file



1. Click **+ Prepare a run**, then **Prepare a SEPA run** in the dialog.
2. Check the payouts. If some are withheld, **Remind the withheld sellers** emails their organisations' administrators to complete their seller data, once per run.
3. Click **Release the run** and confirm: the amount is booked as paid out to the organisations.
4. Download the **SEPA file** and pay it from the platform's bank account.
5. When the bank has paid, mark each payout **Paid**; if a transfer failed, mark it **Failed** and say why (optional). A failed payout is booked back for the next run.

### Pay out through a provider

- **Prepare a Stripe run**: its release transfers the money to the organisations' Stripe accounts at once.
- **Prepare a Mollie run**, **Prepare a Mangopay run**, **Prepare an Adyen run**, **Prepare a Viva run**: the portal releases these for the console (it holds those providers' keys). While it works the run says "The portal is releasing this run. It can't be released again or cancelled meanwhile."; afterwards it lists **What the portal released:** each payout with the provider's reference, or "no reference from the provider: look at it there before settling it by hand". If it failed, the page says why.

A run is released once; only one run per provider can wait for release at a time. **Cancel the run** (it asks) leaves the shares unpaid for the next run. **CSV** downloads a run's payouts, **Statement** a payout's statement (PDF).

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "A payout run is waiting for release; release or cancel it first." | One of this provider is open | Release or cancel it |
| "Only a run waiting for release can be released or cancelled." | Released or cancelled already | Reload the page |
| "Release the run first." | The SEPA file of a run not released | Release it |
| "Enter the bank account payouts are paid from in the payout settings." | No account for the SEPA file | Fill in the bank account under Commission and schedule |
| "Only a released payout can be marked paid or failed." | The payout isn't released | Release the run first |
| "The portal is releasing this run already. Wait for its outcome." | A release is running | Wait, then reload |
| "The portal releases only Mollie, Mangopay, Adyen and Viva runs; this one is released here." | The wrong way of release | Release it here |
| "The sellers of this run were reminded already." / "This run withheld no organisation." | Once per run; nobody to remind | Nothing to do |
| "Connect the platform's Stripe account first." | A Stripe run without the platform's Stripe | Connect it under [Payment providers](/finance/providers) |
| "The console can't seal secrets: its CONSOLE_KMS_KEY is missing." | The console can't open the Stripe key or the sellers' data | Operations sets CONSOLE_KMS_KEY |

## Sellers' report

**Where:** Finance → Marketplace → Sellers' report



**Yearly sellers' report**: per organisation and **Year** (last year to start with), its marketplace sales: **Gross**, what was **Paid or credited** to it, the platform's **Commission**, the **Tax** in the sales, the number of **Sales**, and its **Seller data** (**complete** or what is missing). It is what the platform operators' report (DAC7 in the EU) asks for. "No marketplace sales in this year." if there were none.

Admins and accounting download **CSV** and **XML (OECD DPI)**; both carry full tax numbers and IBANs, and the console's log keeps each download. The XML needs the platform's details as issuer (name, address, and the VAT number its country comes from) in the payout settings.

1. Choose the year.
2. Check that each seller's data is complete; ask those with gaps to fill them in.
3. Download the XML, check it, and file it with your tax authority.

:::caution
The XML follows the structure of the OECD's schema for platform operators' reporting. Whether, where and in which schema version you have to file it depends on your country: check it against your tax authority's requirements before filing.
:::

| What you see | Why | What to do |
| --- | --- | --- |
| "Enter the platform's name and address as issuer in the payout settings first." | No issuer for the XML | Fill it in under Seller data and invoices |
| "The platform's country isn't known: enter its VAT number as issuer in the payout settings." | No VAT number to take the country from | Enter the VAT number |
| "The portal keeps no copy of a seller's tax number and IBAN for the console: …" | The organisation uses its own key service, its keys are gone, or the portal hasn't moved the data yet | Ask the organisation, or wait for the portal's update |

## Tax rates

**Where:** Finance → Marketplace → Tax rates



The rates Academy calculates with when it issues the invoices, per **Country** (two letters, `*` for any other) and **Kind** of sale (**any**, **course**, **live session**, **mentoring**, **commission**), with the **Rate (%)** and a **Note on the invoice** (e.g. a reverse-charge line). Prices are gross: the rate's share of the price is the tax. The most specific rate wins: the country and kind, then the country for any kind, then `*`. The commission invoice uses the kind **commission** for the organisation's country. "No rates yet: Academy then calculates no tax."

Only administrators change them:

1. **Add a rate**, fill in its fields; **Remove** drops one.
2. Click **Save rates** ("Tax rates saved."). Each country and kind may have one rate only.

Academy checks no law; which rates apply where depends on your country's rules and the buyers'. Clarify it with your tax adviser.

## When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| "First confirm the notes about the legal and tax duties." | The tick before switching on is missing | Read the notes and tick it |
| "First choose who sells." | No sale model | Choose under **Who sells** |
| "A change of these terms is announced already: withdraw it first, or wait until it takes effect." | One open change per defaults or exception | **Withdraw** the open one, or wait |
| "An exception has to change at least one of the defaults." | Everything left at **As by default** | Change a field, or don't add it |
| "Each country and kind may have one rate only." | Two rates for the same country and kind | Remove one |
| "There is no commission invoice for this month (yet)." | No commission that month, or the month isn't over | Choose a finished month with sales |
| "The amount is more than the organisation owes." | A settlement above the claim | Enter at most the claim |
| "The portal's marketplace settings aren't in the database yet." | The portal is older than the console | Update the portal |
| "Only the platform's administrators change these settings." | You aren't an administrator | Ask one |
