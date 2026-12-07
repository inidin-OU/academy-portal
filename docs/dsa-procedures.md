# DSA procedures

The operator's procedures under the Digital Services Act and the platform-to-business Regulation (contact point, reports of illegal content, orders from authorities, Art. 18 notifications, user numbers, changes of the marketplace's terms) are the platform team's and live in the admin console's handbook: **Runbooks → DSA procedures** (the console's `docs/handbooks/platform/en/runbooks.md`). The decisions behind them: ADR 0331.

What stays here, because it is the portal's code:

- The website's page **Contact point (DSA)** (`/legal/contact-point`) names the operator's DSA contact email (the console's Operator page), else its general email; the portal's footer links it on every signed-in page.
- The user numbers (Art. 24(3)) are counted every hour by `apps/api/src/compliance/dsa-recipients.ts`: a recipient is an account that signed in during the month (free learners and organisation staff alike) or a membership without an account, each once per month (UTC); the platform's team and the test accounts of maintenance windows are counted apart; a recipient without a known country counts as in the EU.
- A change of the marketplace's terms is mailed to the global administrators of every organisation it affects and applied 15 days after the mail, for sales from then on.
