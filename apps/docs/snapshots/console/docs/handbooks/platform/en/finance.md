---
title: "Finance"
area: finance
order: 8
---

The platform's own money: what organisations and the platform's own learners pay, the prices and vouchers they pay with, the payment providers the money comes through, and the records the platform has to keep for its books. The marketplace, where organisations sell their courses through the platform, has a page of its own: [The marketplace](/finance/marketplace).

The platform's finance team works here: people with the role **Finance** (accounting) and the **Global administrator**. Auditors read every page but change nothing; where they can't act, the page says "You can look at this, but not change it." The accounting archive is for accounting alone.

## How it fits together

### Where the money comes from

| What is paid | Who pays | How | What the ledger calls it |
| --- | --- | --- | --- |
| An organisation's plan (Free, Pro, Business, Enterprise) and the add-ons billed with it | Organisations, net | A Stripe subscription, monthly or yearly, from the portal; or a plan set by hand by the team | **Organisation plan** |
| Add-ons paid once (packs of course factory runs, onboarding) | Organisations, net | Stripe Checkout in the portal | **Organisation add-on** |
| Add-ons asked for (consulting, subject review, Enterprise onboarding) | Organisations, net | A Stripe invoice the team writes under [Add-on invoices](/finance/addon-invoices) | **Organisation add-on** |
| Pro for learners | The platform's own learners (accounts without an organisation), gross | A Stripe subscription, with a trial | **Pro** |
| A single course on request | The platform's own learners, gross | Stripe Checkout, or course points | **Course on request** |
| Features of a course on request (read aloud, audio version, conversation of two voices) | The platform's own learners, gross | Course points, or money | **Course features** |
| An organisation's own course, sold through the marketplace | Anyone the organisation sells to | Through the platform's payment accounts | **Organisation's sale** |

Everything else Stripe reports lands as **Other**. In the console, the plan the portal's website shows as "Team" is called **Pro** (its key is `pro`); don't mix it up with Pro for learners.

Course points are no money. They pay for courses on request and their features, have no money value and can't be bought: they come with Pro each billing month, from free vouchers of points and as goodwill from the team, and lapse when their lot expires. Organisations have no points: their courses on request carry their own price. Vouchers take a percentage or an amount off Pro, an organisation's plan or a course on request, or hand a learner points.

### Which provider does what

- **Stripe** is the platform's own account: it takes Pro, organisation plans, add-ons, courses on request and their features (the companion's orders), and can also carry the marketplace (Stripe Connect). Every payment it reports goes into the payments ledger the finance pages read.
- **Mollie**, **Mangopay**, **Adyen for Platforms** and **Viva.com** are for the marketplace only: they pay organisations their share of what they sold. They take marketplace payments only where Academy calculates tax and issues the invoices.
- **Manual: statements and a payout file**: no provider. Academy prepares statements and a SEPA file, and the money leaves the platform's bank.

The keys are entered under [Payment providers](/finance/providers), sealed for the portal and never shown again. The portal reads them every minute.

### Prices and when they apply

All prices are set under [Pricing](/finance/pricing) and saved together. Organisation prices are net, learners' prices gross. The portal reads plans and prices on every use; the public price list on the website may show the old prices for five minutes. A plan is bookable, and its quotas apply, only while it is **Published**; an add-on is offered only while it is **Offered**. Pro's price, trial and terms can also be changed under [Pro](/finance/premium); it is the same setting.

Public installations start with all prices, costs, discounts, budgets and plan quotas at **zero**. Plans, add-ons and paid course features are unpublished. The operator must enter their own values and explicitly publish the offers they want to make available. No hosted-service price list is included.

### The life of a payment

1. A learner or an organisation pays in the portal (Stripe Checkout or a subscription), or the team sends an invoice.
2. Stripe tells the portal through the webhook. The portal books it in its payments ledger: **Paid**, **Failed**, **Refunded** or **Void**.
3. The console shows it at once under [Finance overview](/finance) and [Payments](/finance/payments), and with the buyer under [Customers](/finance/customers) or [Paying accounts](/learners).
4. For the books, **Download CSV** under Payments gives the rows.
5. If the account or organisation is erased later, the invoices, orders and payments it names move into the locked [Accounting archive](/finance/archive) and stay seven years after the end of their financial year.

If the webhook lacks events, payments don't reach the portal: [Payment providers](/finance/providers) warns about it.

### The accounting archive and how long records stay

Records that name a buyer stay with the account or organisation while it exists. When one is erased, the portal moves its invoices, orders and payment records into the accounting archive: locked, readable for accounting only, with the organisation's seller details. The applicable accounting requirements asks for seven years after the end of the financial year; the portal deletes them then (a record of 2026 on 1 January 2034). The console reads the archive and changes nothing in it.

### Who does what

| Role | Reads | Changes |
| --- | --- | --- |
| Global administrator | Every finance page except the accounting archive | Everything here, and alone the marketplace's switch, payout settings, exceptions, tax rates and who schedules payout runs |
| Finance (accounting) | Every finance page, and alone the accounting archive | Everything here except what only administrators decide |
| Auditor | Every finance page except the accounting archive | Nothing; no files with full seller data |
| Support | Nothing here | Pro by hand, on [People](/people) from the person's ticket |
| Accounting, besides finance | [Organisation quotas](/ai/quotas) under AI, **Plan and add-ons** on [Organisations](/organisations), **Beta plans** on [Beta codes](/beta-codes) | The AI quotas, plans and factory runs, the end of the beta plans |

### Where it meets the portal

- Organisations see their plan, add-ons, invoices and payments in the portal under their finances, buy add-ons there or ask for a quote, and redeem vouchers at checkout.
- The platform's own learners see Pro and their course points (with the reason of goodwill points), and buy courses on request and features there.
- Cancellations and withdrawals come in through the portal's public form and show under [Pro](/finance/premium).

## Finance overview

**Where:** Finance → Finance overview



The platform's own money at a glance: what learners and organisations paid through the platform's Stripe account, from the portal's payments ledger, and its subscriptions. Amounts are what was paid less refunds, tax included.

Four figures stand on top:

- **Monthly recurring revenue**: active and overdue subscriptions of Pro and organisation plans; yearly ones counted by month.
- **This month**: what came in since the first of the month, with last month's below for comparison.
- **Overdue**: what Pro and organisation plan subscriptions owe that are past due, and how many of each.
- **Failed in 30 days**: the sum of payments that failed in 30 days, their number, and what was refunded in that time.

### Subscriptions and kinds

**Subscriptions** counts **Pro, active**, **Pro, on trial**, **Organisation plans, active** and those **Ending at the period's end** (cancelled, still running to the end of the period they paid). **This month by what was paid for** splits this month's money by kind, with the number of payments: **Pro**, **Organisation plan**, **Organisation add-on**, **Course on request**, **Course features**, **Organisation's sale** and **Other** (see How it fits together, above). "No payments yet." means the ledger is empty: Stripe isn't connected, or nothing was paid yet.

### Latest payments

The eight newest payments, as in [Payments](/finance/payments). **All payments →** leads there.

### What the languages cost and bring



The measurements for the price report: how much a learner reads per hour, which languages courses are ordered in, how far topics are translated and what translations cost in fact.

- **Characters per learning hour**: the median over the topics with approved blocks, with the lowest and highest.
- **Translation per million characters**: what translations cost in fact, checks included, beside the DeepL price set under [Pricing](/finance/pricing).
- **Course orders by language**: each language with its orders, those of the last 30 days and those done.
- **Topics by languages**: how many topics are there in one, two, three or four and more languages, and how many were ordered in that many.
- **Translations by language**: jobs, characters and cost per language, and how many were written anew by a model (language courses).

## Payments

**Where:** Finance → Payments



Every payment in the platform's Stripe account, newest first, 100 at a time.

The filters, then **Apply**:

- **Search**: a name, email, organisation or description, or part of one.
- **What**: **All**, or one kind (**Pro**, **Organisation plan**, **Organisation add-on**, **Course on request**, **Course features**, **Organisation's sale**, **Other**).
- **Status**: **All**, **Paid**, **Failed**, **Refunded** (all or part of it went back; the line under the amount says how much) or **Void** (an invoice cancelled before it was paid).
- **From** and **To**: days, both included.

The line above the table gives the number of payments and their net sum (what was paid less refunds). The columns are **Date**, **Customer**, **What** (the kind and Stripe's description), **Amount** (with the tax and what was refunded where there is some) and **Status**. A payment marked "test" comes from Stripe's test mode and is no real money. **Invoice** opens Stripe's invoice where there is one. A customer's name leads to them under [Customers](/finance/customers); an organisation's payment names the organisation. **Previous** and **Next** page through.

**Download CSV** gives the same rows for the books, filtered as shown: at most 20,000, oldest first, `;`-separated, amounts in euros with two decimals, with the date, kind, status, customer, email, organisation, description, amount, tax, refunded, net, currency, Stripe's id, the invoice, and for marketplace sales the sale model, the commission and the organisation's share. The console's log keeps each download.

## Customers

**Where:** Finance → Customers



Everyone who bought from the platform: Pro, courses on request and their features (paid with money), and anyone with a payment in the ledger, with what they paid and what is still open. Up to 200, the latest payers first.

To look someone up, type into **Find by name or email**, tick **Only with open amounts** to see only those who still owe something, and click **Apply**. Each line shows the name and email, when they last paid, their Pro status, what they paid in all, and in amber what is open: an overdue Pro subscription, or a failed payment not followed by a paid one.



Click a customer to open them in a dialog:

- **Subscriptions**: each Pro subscription with its amount per month or year, its status, and when it renews or ends.
- **Purchases**: features bought for a course ("Features for … · amount · status · date") and courses on request ("Course (size) · amount · status · date").
- **Payments**: their payments, as in [Payments](/finance/payments).

A customer's name in any payments list, and **All purchases and orders** on [Paying accounts](/learners), opens this dialog directly.

## Paying accounts

**Where:** Finance → Paying accounts

The platform accounts that pay: those with Pro now, or anything paid. They are the platform's customers, so the list needs no purpose and looking isn't logged. The free accounts aren't listed here, only counted: **Paying accounts**, **Pro now**, **Free accounts** and **All accounts** at the top. Administrators and auditors find every account under [Accounts](/accounts).

1. Type an email or a name into **Email or name**, or leave it empty for all.
2. Click **Find**.

Each account is one line with a badge: **Premium** with where it comes from (bought, or set by the team) and until when, or **Free** for someone who paid once but has no Pro now, and what they paid; below it the email and the last payment. "Nobody matches." means the search found no one.



Click an account to open it in a dialog with the tabs **Plan**, **Payments**, **Course points** and **Support tickets**.



### Plan

What the account has: "Premium, bought: the subscription below pays for it.", "Premium, set by the team without payment, until …" or "Free: nothing booked.". Below it the **Subscription** (status, amount and interval, when the period ends) and the **Note** of Premium the team gave.

Pro by hand isn't given here: support gives it from the person's ticket on [People](/people), an administrator under [Accounts](/accounts).

### Payments

The learner as a customer: **Paid**, **Refunded**, **Open** and the number of **Payments** (with how many failed), the last payment, each subscription since when, and the five newest payments. "No purchases yet: nothing was paid or ordered." if there are none. **All purchases and orders** opens the learner under [Customers](/finance/customers), **In the payments ledger** under [Payments](/finance/payments) with their email as the search.

### Course points

The learner's course points:

- **Points left**: what they can spend now.
- **Lots running**: lots not expired yet.
- **Next to expire**: the day the next lot with points left lapses, and how many points it has.
- **Feature purchases**: how many features they bought.

**Lots** lists each lot with where it came from: **Pro month** (the points of a billing month, with the month), **Given back** (points returned for a feature or course that failed), **Voucher** or **Goodwill** (with who gave it and the reason). Each shows what is left of it and when it expires or expired.

**Course features bought** lists each purchase: the course (or "Course not made yet" while it is still being made), the features with their state (**Read aloud**, **Audio version**, **Conversation**), what was paid in points or money, its status, and whether it came with the course or was added later.

To give goodwill points (an apology, a gesture):

1. Click **Give goodwill points**.
2. Enter **Points (1–200)**, **Days they last (1–365)** (90 to start with) and a **Reason (shown to the learner)**.
3. Click **Give the points**.

They come as a lot of their own; the learner sees the reason with it, and the console's log keeps who gave them.

### Support tickets

The account's newest tickets (up to eight) with their state; shown only to those who read support.

## Organisation plans

**Where:** Finance → Organisation plans



Every organisation's plan, this month's active learners against its limit, its media, and the state of its subscription, one line each. Search with **Find by name or address** and **Find**. The badge says the plan and where it comes from: **set by the platform**, **enabled during the beta phase**, **subscription** or **no plan** (Free).

Which plan applies: a plan the platform set by hand wins while it lasts; then a running subscription; else Free.



Click an organisation to open its plan in a dialog, the same as the plan on [Organisations](/organisations): the plan in force, a plan set by the platform with its packs and note, the add-ons given with it, its packs of course factory runs, and what it bought or asked for.

### Set a plan by hand

For an Enterprise contract, a partner or a test, without Stripe:



1. Click **Set plan by hand**.
2. Under **Plan set by the platform**, choose the plan.
3. Set **Packs of 100 learners** (extra learners on top of the plan's), **Until (empty: open)** and a **Note (e.g. contract number)**.
4. Under **Add-ons given with the plan**, set how many of each add-on billed with a plan (an own lab node, more storage) come with it without payment; 0 leaves one out, at most its **Highest quantity** from [Pricing](/finance/pricing). They end with the plan.
5. Click **Save**.

While it lasts it wins over a subscription; the portal reads it on every use. To take it away, choose **None (subscription or Free)** and save: the subscription or Free applies again.

### Packs and what was bought

**Packs** shows the course factory runs left from packs, each pack with what it has left and until when (bought, or given by the platform with its reason); a run that failed or was cancelled gives its run back. To give runs beyond the plan's month (as goodwill or by contract), click **Give factory runs**, enter **Runs** and **Why (kept with the pack)**, and click **Give factory runs**: they come as a pack of their own, valid 12 months, and both logs keep it.

**Bought or asked for** lists the last add-ons the organisation bought or asked for, with quantity, net amount ("to be quoted" for one asked for) and status: Checkout open, Paid, Paid and delivered, Asked for, Refunded, Not paid.

## Add-on invoices

**Where:** Finance → Add-on invoices



Add-ons organisations asked for to be quoted: consulting and subject review by the hour, and Enterprise onboarding. Nothing is charged when they ask; the team agrees the work, enters the lines and sends the invoice from the platform's Stripe account, and the organisation pays it within 14 days.

### Waiting for an invoice

Each request is one line with the organisation, the add-on (**Consulting (hour)**, **Subject review (hour)** or **Onboarding, Enterprise**), the rough quantity it gave, who asked and when, and a link to its ticket. A line marked "started" was begun but not finished.

To invoice one:

1. Agree the work with the organisation in its ticket.
2. Click **Write invoice** on its line. The dialog shows what the organisation wrote.
3. Enter the lines: **Description**, **Quantity (e.g. hours)** in whole numbers, and **Unit price (€ net)**. The first line starts with the add-on, the quantity asked for and its price from [Pricing](/finance/pricing). **Add a line** for more, up to 20; **Remove** drops one. The total shows below, net.
4. Click **Send invoice** and confirm. This can't be undone here.



The console sends the invoice from the platform's Stripe account, under the organisation's Stripe customer: the one of its plan or an earlier add-on, else a new one for whoever asked. Stripe mails it to that customer's email. Prices are net; tax is added as set for the Stripe account (Stripe Tax). The request then counts as done, and both logs keep the send. Once paid, the payment shows in the ledger as **Organisation add-on**.

If a send breaks off (Stripe can't be reached, say), the request stays waiting, marked "started": click **Finish sending**. Nothing is made twice. Once Stripe has the invoice, its lines can't be changed any more ("Stripe has this invoice's lines already: sending again finishes it with them.").

### Invoices sent



The last 100 with **Organisation**, **Invoice** (its number, a link to Stripe's page of it), **Net**, **Status** and **Sent**. **Read from Stripe** reads its state now: **Draft**, **Open**, **Paid**, **Void** or **Uncollectible**. "test" marks one from Stripe's test mode.

:::note
This needs the platform's Stripe account under [Payment providers](/finance/providers) and the console's own key (CONSOLE_KMS_KEY), which opens it. "Update the portal first: it doesn't keep add-on orders yet." means the portal's database is older than the console.
:::

## Pro

**Where:** Finance → Pro



Pro for the platform's own learners: its prices, the trial and its terms, and the cancellations and withdrawals that came in through the public form.

### Prices, trial and terms

The page says whether the platform's Stripe account is connected ("No Stripe account is connected: nobody can buy Pro yet." otherwise) and whether its webhook sends everything needed. **Prices** shows the price a month, the first year and the days of the trial; **Terms address (empty: Termly's)** the terms buyers accept.

To change them, click **Change prices and terms**:



- **Per month (€ gross)**: what a learner pays a month.
- **First year (€ gross, empty: none)**: a price for the first year paid at once; empty offers none.
- **Trial (days)**: free days before the first payment; 0 for none (at most 60).
- **Terms address (empty: Termly's)**: an https address of your own terms; empty uses the sales terms fetched from Termly.

Click **Save**. The portal reads these on every purchase. Without a terms address and without Termly's sales terms, Pro can't be bought. The same prices are on [Pricing](/finance/pricing) under **Learners (Pro)**.

### Cancellations and withdrawals



What came in through the public form, for every contract, those to look at on top. **All** or **Needs review** narrows the list. Each is one line: the name, **Cancellation**, **Cancellation for good cause** or **Withdrawal**, the contract (**Pro**, **Purchase from an organisation**, **Course on request or its features**), the outcome and when it came. Open it for the email, when it takes effect, what the person named the contract as, the reason, and where it was passed on.

The outcomes: **cancelled**, **withdrawn and refunded**, **had ended already**, **no contract found**, **withdrawal too late**, **passed on to the seller** (a purchase from an organisation went to it as a ticket) and **for the platform's team**.

Cancellations of Pro for good cause, late withdrawals, courses on request and their features, and whatever matched no seller are marked "Needs a look.": a person has to deal with them.

1. Open it and read what the person wrote.
2. Act: answer them, refund in Stripe where it is due, or pass on to the organisation what belongs to it.
3. Click **Mark as handled**. It then shows when it was handled.

## Accounting archive

**Where:** Finance → Accounting archive (the role **Finance** only; administrators and auditors don't see it)



Invoices, orders and payment records of erased accounts and organisations: marketplace invoices with the item sold, commission invoices, payouts, ledger entries, the orders and course payments they name, and the platform's own course requests and course features with the buyer's name. The organisation's seller details (legal name, address, VAT and registration numbers) are kept with its records. They stay locked, for accounting only, seven years after the end of their financial year (applicable accounting requirements), and the portal deletes them then.

### By financial year

The records counted per **Year** and **Record** kind, with **Records** (how many) and **Deleted on** (the day the portal deletes that year's). No names. "The archive is empty." until something is erased.

### Records

To see records, for an audit, a tax office's question or a customer's request for a copy:

1. State why at the top (**Purpose**, and a ticket number or a few words), as on [People](/people).
2. Choose a **Record** kind (**All records**, **Marketplace invoices**, **Commission invoices**, **Payouts**, **Ledger entries**, **Orders**, **Course payments**, **Course requests**, **Course features**) and a **Year** if you like.
3. Click **Show records**: at most 200, newest first, each with its kind, date, number, amount, buyer and item, why it is here (the organisation was erased, or the account was erased) and when it was archived.
4. **Details** shows a record as it was kept; **Hide** folds it again.

The console's log keeps each look with its purpose and the records shown. "No records match." means the filter found none.

## Vouchers

**Where:** Finance → Vouchers



The platform's vouchers: a percentage or an amount off Pro, an organisation's plan or a course on request, for anyone with the code, one learner or one organisation; on a subscription they work once or for some months. A voucher of points gives a learner course points, handed out free.

### Make a voucher



1. Click **+ New voucher**.
2. **Code**: 4 to 32 letters, digits and dashes; empty: one is made up.
3. **For**: **Everything**, **Pro**, **Organisation plan**, **Course on request** or **Course points (free)**.
4. For a discount: under **Discount**, **Percent off** (1–100) or **Amount off (€)**. For **Course points (free)**: **Points** (1–200) and **Days they last once redeemed** (1–365); such a voucher takes nothing off a price, each learner redeems it once, and never an organisation.
5. **Who may redeem it**: **Anyone with the code**, **One learner** (then **The learner's email**: a platform account of their own) or **One organisation** (then **The organisation's address**, its slug). An organisation only buys a plan, so its voucher is for **Organisation plan** or **Everything**; a learner never buys a plan.
6. **On a subscription**: **once** (the first payment) or **for some months** (then **Months**, 1–36).
7. Optionally **Valid until**, **Most redemptions** (empty: no limit; one for a voucher for one person) and a **Note**.
8. Click **Make the voucher**. The dialog shows the code to copy and pass on.

### The list

Search with **Find by code, note, learner or organisation**; **All**, **Not revoked** or **Revoked** narrows it. Each voucher is one line with its code, its state (**Active**, **Revoked** or **Used up or expired**), its value and what it is for. Click it to open: **For**, **Who may redeem it**, how often it was redeemed under **Most redemptions**, **Valid until** and its **Note**.

**Revoke** asks first, then stops further redemptions; where it already runs on a subscription, it runs out as agreed. A revoked voucher can't be made active again: make a new one.

[Pricing](finance.pricing.section.md)
