## Proxies

**Where:** Operations → Proxies



Proxies for sites that block the server's address. The portal tries them in the listed order, each up to its monthly number of requests, only in the areas switched on and only after a block. It takes a change within a minute. Three tabs: **Proxies**, **Areas** and **Recent uses**. Auditors read; admins and operations change.

### Proxies

Each proxy is one line with **On** or **Off**, its host and port, and this month's requests against its number (*… of … this month*). On it:

- **↑** and **↓** move it up or down in the order.
- **Check** reads a test page through the proxy and shows the answer at the top of the page (*The proxy answered: …* or *The check failed: …*). The check appears under **Recent uses** too.
- **Edit** (or the proxy's name) opens a dialog: change the **Name** or the **Requests a month**, tick **On** to switch it on or off, or type a new **Address** (empty keeps the saved one), then click **Save**. **Remove** there deletes it after asking.

### Add a proxy



1. On **Proxies**, click **+ Add proxy**.
2. Enter a **Name**, the **Requests a month** (it suggests 2000: the most you want to use of the provider's plan) and the **Address** as the provider gives it, `http://user:password@host:port`.
3. Click **Add**. The proxy starts switched on, last in the order. The address is sealed and never shown again; only its host and port are.
4. Click **Check** on its line.

### Areas



Under **Areas that use proxies**, tick where proxies may be used:

- **Course factory knowledge base**: reading sources for the course factory (on by default);
- **Shop pages and pictures of materials**: product pages and pictures for material kits;
- **Link previews on the community board**.

A tick takes effect at once; there is nothing else to save.

### Recent uses



The last 30 uses: **When**, **Area** (by its name, as on the **Areas** tab), **Proxy** (*removed* for a proxy deleted since), **Address read**, **Why** (the block that made the portal use a proxy, or `check`) and **Result**.

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| *The check failed: …* | The proxy refused or timed out, or its sign-in is wrong | Check the address and the plan at the provider; type the address anew under **Edit** |
| **The console can't seal secrets: its CONSOLE_KMS_KEY is missing.** | The key file is missing | Put it back from its copy |
| A proxy at its number (*… of …*) | Its requests for the month are used up; the portal skips it | Raise **Requests a month** if the plan allows, or add another proxy |

## Slack

**Where:** Operations → Slack



The platform's Slack app. Organisations install it into their workspace; people get messages and a Home tab there. The line under the title says **Set up, last changed …** or **No Slack app is set up.** Auditors read; admins and operations change.

### Set up the Slack app

1. Create the app in Slack's developer pages (outside the console; not checked here).
2. Step 1 on the page, *Enter these in the Slack app's settings.*: copy the **Event subscriptions request URL** and the **OAuth redirect URL** (each with a copy button) into the app's settings at Slack. If the page says the console doesn't know the portal API's address yet (`PORTAL_API_URL`), the next deploy copies it from the portal.
3. Step 2, *Copy the app's client ID and secrets from Slack into these fields.*: enter the **Client ID** (it looks like `1234567890.1234567890`), the **Client secret** and the **Signing secret** (each at least 16 characters).
4. Click **Save**. The secrets are sealed and never shown again. A new app needs both secrets; for the same client ID, empty secret fields keep the saved ones.

:::caution
**Remove the app** (it asks first) stops every installation in workspaces until an app is set up again.
:::

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **A new Slack app needs its client secret and signing secret.** | A new client ID without both secrets | Enter both |
| **The console can't seal secrets: its CONSOLE_KMS_KEY is missing.** | The key file is missing | Put it back from its copy |

## User numbers (DSA)

**Where:** Operations → User numbers (DSA). Admins, operations and auditors.



The average monthly active recipients of the service in the EU over the last six full months (Art. 24(3) DSA), as the Digital Services Coordinator or the Commission may ask for them. The portal counts every hour.

The large number is the average of the six full months before this one, with the months named. Under it:

- the average without the recipients whose country isn't known;
- a warning when fewer than six months are counted, naming the months missing;
- the month counting began (that month may be incomplete);
- **Download as CSV**: the method, the average and every month, for the answer.

The table has one line per month: **Month**, **In the EU**, **of them country unknown**, **Outside the EU**, **Left out (team, tests)** and when it was **Counted**. Months outside the six are greyed.

**Method**, folded at the bottom, says how the portal counts: every account that signed in during a month counts once (free learners and organisations' staff and learners alike); the platform's own team and the test accounts of maintenance windows are left out and shown apart; recipients without a known country count as in the EU, so the number errs on the high side.

### Answer a request for the user numbers

1. Open the page and check that six months are counted.
2. Click **Download as CSV**.
3. Send the average and the CSV to the authority that asked, from the contact point's address ([Operator](/operator)).

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| **The portal doesn't count the DSA's user numbers yet: update it first (its migration 0379).** | The portal is too old | Update the portal |
| *Only … of the six months are counted* | Counting began recently, or the portal didn't run | Answer with the months there are, and say so |
