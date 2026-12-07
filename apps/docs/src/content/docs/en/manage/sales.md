---
title: "Sales & payments"
sidebar:
  order: 6
---

**Where:** Menu → Finances → Sales & payments



**Sales** lists all purchases from your public catalog, one row each; you connect your Stripe account under **Payments**, on the tab “Payment methods”. Buyers pay on Stripe's secure page; the course unlocks once Stripe confirms the payment.

An organisation that trains only its own people sells nothing (Admin → Organisation → Profile, **Who uses the Academy**). If it sold before it changed to that, the entry is called **Earlier sales** and shows only **Sales**: the orders from before, with their refunds and invoices. If it never sold anything, the entry isn't there, and the page says why.

## How to

1. In the Stripe dashboard, copy the secret key under Developers → API keys.
2. Under Developers → Webhooks, add an endpoint with the address and events shown, and copy its signing secret.
3. Under **Payments** → “Payment methods”, in “Online payment (Stripe)”, click “Connect Stripe”. In the window, follow the steps, enter both keys and click “Connect Stripe”.
4. In the course editor, under Settings → Access & sales, choose “Anyone (public)” and a price.

## Fields and buttons

- **Sales list:** One row per order with the date (**Ordered on**), the buyer, the amount and its status. Above it: **Search buyer or course**, and filters by period (“Any time”, “Last 30 days”, “Last 12 months”), by status (**Any status**) and by what was sold (courses or live sessions). 50 rows show at first; “Show … more” shows the next.
- **Order window:** A click on a row opens the order: what was sold, the buyer and email, the amount, the status, when it was ordered and paid, and the right of withdrawal the buyer waived (which statement and when). For mentoring and live sessions it says **Buyer requested an early start**: the buyer asked for the service to begin within the withdrawal period.
- **Change keys and tax settings:** Once Stripe is connected, this button opens the same window again. The page shows your VAT and invoice options; “Disconnect” sits next to the button.
- **Secret key:** sk_live_… (or sk_test_… to try it out).
- **Webhook signing secret:** whsec_… of the webhook endpoint.
- **Add VAT with Stripe Tax:** Activate it in Stripe first; prices then include tax.
- **Invoices:** Stripe issues an invoice in your name for every purchase; learners find it under Purchases & invoices.

:::tip
- To try it out: test keys and the test card 4242 4242 4242 4242.
- Before paying, buyers tick a box about the right of withdrawal: for a course or course offer that access starts at once and the right ends with it; for mentoring, and for a live session that starts within 14 days, that it starts within the withdrawal period. Without it there is no purchase. The order keeps it (shown in the order window), and the purchase confirmation by email names it, the seller and your terms of sale and withdrawal information.
:::
