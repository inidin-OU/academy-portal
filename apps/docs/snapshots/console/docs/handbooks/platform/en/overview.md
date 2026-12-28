---
title: "Getting started in the console"
area: overview
order: 1
---

The admin console is where the platform team runs the Academy for all organisations at once. This
page is for everyone in the team, whatever their roles: how the platform is built and where the
console fits, how to sign in, how to find your way, the start page, the handbook itself, your own
account and MCP access for AI assistants. Every other page of this handbook explains one area of the
console; you get the pages of the areas your roles open.

## How the platform is built

The Academy is several applications on several servers. They meet in one place, the database: none of
them calls another one's programming interface.

### The parts

| Part | What it is | Who uses it |
| --- | --- | --- |
| The console | This application, on an address of its own. It has its own accounts, apart from the portal's. | The platform team only |
| The portal | The learning platform: organisations, their people, courses, live sessions, the lab, the community. | Organisations' administrators, trainers, learners, and learners with a platform account of their own |
| The website | The public site that presents the Academy, with its beta form and the website assistant. | Anyone on the internet |
| The database server | PostgreSQL with the portal's tables, the console's own schemas (`admin` and `platform`) and Redis. | All three applications |
| Lab nodes | Servers that run the learners' code labs in sandboxes: the platform's own nodes and, where an organisation runs one, its own. | Learners in the portal; the platform team pairs and watches them |
| Relay and media servers | The live relay's nodes, which hold a live conversation or transcription with an AI provider so the browser never talks to the provider, and the media server (LiveKit) with its TURN server for live sessions. | Live sessions in the portal; the platform team sets them up and watches them |

On every server runs a small host probe. Every five minutes the console reads each probe: that is what
[Server](/server) shows.

### How the console and the portal work together

- **The console reads the portal's data** in the database: organisations, people, orders, videos, lab
  runs and so on. The figures on [Overview](/) and the lines on [Attention](/attention) come from
  there.
- **The console keeps the operator's own data** in its schemas: the team, its log, the settings, mail,
  legal texts, prices, providers, the lab's nodes, maintenance windows and the platform jobs. The
  portal reads these settings and follows them.
- **What needs the portal's own mail, files or sessions**, the console asks the portal to do as a
  *platform job* (signing someone out, sending an access link, putting a video back in the queue). The
  portal's worker does it and writes the outcome back; [Platform jobs](/logs/jobs) lists them.

### Who does what

| Who | Works in | Does |
| --- | --- | --- |
| The platform team | The console | Runs the installation: organisations and their contracts, settings, mail, legal texts, the servers and the lab, support for the platform's own queue, moderation of the platform's areas, the course factory and the standard content, the AI providers, the money and the team itself |
| An organisation's administrators | The portal | Run their own organisation: its people and roles, its courses and trainers, its sign-in, its own settings. Their people's tickets go to them first, and to the platform only when the platform has to act |
| Trainers and learners | The portal | Teach and learn. They never see the console |

:::note
What organisations, trainers and learners see is described in the portal's own documentation, not
here. This handbook says where a console page meets the portal, for example what changes for an
organisation after a click.
:::

### Where each area of the console fits

The rail on the left shows the console's areas in this order. You see only the areas and pages your
roles open (see [Roles decide what you see](/help#roles-decide-what-you-see)).

| Area | What it is for | Its pages |
| --- | --- | --- |
| **Overview** | The platform at a glance | [Overview](/) |
| **Watch** | What needs someone, and the state of the servers | [Attention](/attention), [Server](/server) |
| **Operations** | Running the platform: organisations, settings and the operator's duties | [Age groups](/age-groups), [Authority orders (DSA)](/dsa/orders), [Content Credentials](/content-credentials), [Learning app models](/companion-models), [Legal texts](/legal), [Live](/live), [Mail](/mail), [Maintenance](/maintenance), [Mascot](/mascot), [Operator](/operator), [Organisations](/organisations) with [Accounts](/accounts) and [Erasures](/organisations/erasures), [Providers](/providers), [Proxies](/proxies), [Settings](/settings) with [Beta applications](/beta-applications), [Beta codes](/beta-codes) and [Protection mode](/knowledge-protection), [Slack](/slack), [User numbers (DSA)](/dsa/recipients) |
| **Lab** | The servers and environments of the code lab | [Nodes](/lab/nodes), [Images](/lab/images), [Old own projects](/lab/own-projects), [Environments](/lab/environments), [Catalogue](/lab/catalog), [Play-throughs](/lab/playthroughs), [Reference projects](/lab/references) |
| **Support** | Helping people and keeping the platform's areas in order | [People](/people), [Messages](/messages), [Tickets](/tickets), [Community](/community), [Content moderation](/moderation) with [Organisation mascots](/moderation/mascots), [Data protection](/privacy) with [Retention](/privacy/retention) and [Stuck deletions](/privacy/erasures) |
| **Courses** | The course factory and the content every organisation can use | [Topic kits](/kits) with [Factory jobs](/kits/jobs) and [Source register](/kits/sources), [Standard materials](/material), [Creative Space](/creative), [Knowledge sources](/knowledge) with [Knowledge providers](/knowledge/providers), [Trusted sites](/knowledge/trust) and [Glossary](/knowledge/terms), [Web search](/web-search) |
| **AI** | The AI the platform uses | [AI providers](/ai), [DeepL](/ai/deepl), [Live providers](/ai/live-providers), [Website assistant](/ai/website-assistant) |
| **Finance** | The money | [Finance overview](/finance), [Payments](/finance/payments), [Customers](/finance/customers), [Paying accounts](/learners), [Organisation plans](/finance/organisation-plans), [Add-on invoices](/finance/addon-invoices), [Pro](/finance/premium), [Accounting archive](/finance/archive), [Vouchers](/finance/vouchers), [Pricing](/finance/pricing), [Payment providers](/finance/providers), [Marketplace](/finance/marketplace) with [Balances and claims](/finance/marketplace/balances), [Payout runs](/finance/marketplace/runs), [Sellers' report](/finance/marketplace/seller-report) and [Tax rates](/finance/marketplace/tax-rates) |
| **Team** | Who works in the console, with which roles | [Team](/team) |
| **Logs** | What happened, one page per kind | [AI outages](/logs/ai-outages), [Errors and events](/logs/events), [Console activity](/logs/console), [Changes](/logs/changes), [Data access](/logs/access), [MCP calls](/logs/mcp), [Platform jobs](/logs/jobs), [Platform log](/logs/platform), [Sign-ins](/logs/sign-ins), [Team and rights](/logs/team) |

The **Website assistant** appears only where the installation has the website: without it, the page
leaves the menu and the search.

## Signing in

**Where:** the console's sign-in page, [Sign in](/login)

The page says **Sign in to the admin console**, under the operator's logo (or the text mark
**Academy**) and the badge **Platform administration**. The console has its own accounts: a portal
account never signs in here, and a passkey made for the portal doesn't work here either. A global
administrator adds you on the [Team](/team) page and gives you a start password.

:::note
The sign-in has no pictures here: its screens belong to an account's own sign-in (its password, its
authenticator) and can't be shown with made-up data. The first screen has two fields, **Email** and
**Password**, the button **Sign in** and, below, **Sign in with a passkey**.
:::

### Signing in the first time

1. Enter your **Email** and the start password under **Password**, then click **Sign in**.
2. The page **Choose your own password** says: "Your start password works once. Choose one of at least
   12 characters that you use nowhere else." Type it under **New password** and click **Save and
   continue**. It must not be your email (or the part before the @), and very common passwords are
   refused.
3. The page **Set up your second step** shows a code to scan with an authenticator app (any app for
   six-digit codes). If you can't scan, copy the **Key** with **Copy** (it then says **Copied**) and
   enter it in the app by hand.
4. Type the **Six-digit code** the app shows and click **Confirm**. You are signed in and land on the
   start page.

### Signing in every time after

1. Enter your **Email** and **Password** and click **Sign in**.
2. The page **Your code** asks for the six digits your authenticator app shows for the Academy admin
   console. Type them under **Six-digit code** and click **Sign in**.

Nobody skips the second step. If you have added a passkey under [Account](/account), the code page
also offers **Use a passkey instead**; and the first screen offers **Sign in with a passkey**: without
email and password, a passkey you added under Account counts as both steps. If the second step can
only be a passkey, the page says **Your passkey** and asks you to confirm with one of your passkeys.

**Start again** takes you back to the first screen from any later step. Each step must be done within
ten minutes, with at most five tries.

:::caution
Ten wrong passwords, codes or failed passkeys in a row, at any step, lock your account for fifteen
minutes. The page doesn't say whether an account is locked, disabled or unknown: it answers the same
for all three. A global administrator can lift the lock earlier with **Unlock** on your page under
[Team](/team).
:::

### Signing out, and how long a sign-in lasts

A sign-in lasts 12 hours, and ends sooner when the console has not been used for two hours (the
defaults; the installation can set other times). Then the next click takes you to the sign-in page.
To sign out yourself, open the menu behind your initials at the top right and click **Sign out**.

### When signing in doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| Wrong email or password. After ten wrong tries, sign-in waits a quarter of an hour. | The email or password is wrong, or the account is locked or disabled | Check both. If you are sure they are right, wait fifteen minutes or ask a global administrator to look at your state on the [Team](/team) page |
| Too many wrong passwords or codes. Try again in a quarter of an hour. | Ten failures in a row locked the account | Wait fifteen minutes, or ask a global administrator for **Unlock** |
| The code doesn't match. Type the one your app shows now. | A wrong or old code, or the device's clock is off | Type the code that is shown now; check the phone's time is set automatically |
| The sign-in took too long. Start again. | More than ten minutes passed at one step | Start from the first screen |
| The password is too short. / The password must not be your email. / That password is too common. | The new password breaks a rule | Choose another one of at least 12 characters |
| This passkey isn't registered in the console. Sign in with your password, then add it under Account. | The passkey is the portal's, or was removed | Sign in with password and code, then add a passkey under [Account](/account) |
| The passkey prompt was closed. / The passkey prompt took too long. Try again. | The browser's prompt was cancelled or timed out | Try again, or use the code |
| This browser can't use a passkey for this address. | The browser or device has no passkeys for this site | Use the code |
| Too many requests. Try again in a minute. | Too many sign-in requests from your address in a minute | Wait a minute |
| Lost phone with the authenticator | — | Ask a global administrator for **New authenticator** on your page under [Team](/team) |

## Finding your way

**Where:** the header at the top, and the rail of areas on the left (on a phone: **Menu** at the top
left)

### The header

From left to right the header holds the button that unfolds the rail, the logo (a click goes to the
start page), the badge **Platform administration** (**Admin** on a phone), the page search, **Help**
and your own menu.



At the right end of the header stand your initials, your name and your roles. They open your own
menu: **Signed in as** your name, your email, **Roles:** with
your roles, and the links **Account**, **MCP access** and **Sign out**.

For keyboard users, the first Tab on any page shows **Skip to content**, which jumps past the header
and the rail.

### The rail

The rail shows the areas: **Overview**, **Watch**, **Operations**, **Lab**, **Support**, **Courses**,
**AI**, **Finance**, **Team** and **Logs**, each with its own colour. The areas you have no role for
don't appear at all.



- At first the rail is folded to its column of areas: point at an area, or click it, and its pages
  appear beside the rail. Esc or moving away closes them.
- On a wide screen the button left of the logo, **Show the pages beside the areas**, unfolds a second
  column with the pages of the open area; the same button, now **Show only the areas**, folds it again.
  The console remembers your choice in this browser.
- An area with a single page, such as **Overview** or **Team**, opens that page straight away.
- An entry with pages under it (for example **Topic kits**, **Settings** or **Marketplace**) unfolds
  them with a click; its own page is the first one under it.
- Within an area the pages are in alphabetical order, except an area's overview, which stays first
  (**Finance overview**, **Console activity**).
- On a phone, **Menu** opens all areas with their pages at once; **Close the menu** closes it.

### Searching for a page



The field in the middle of the header, **Search pages…** (on a tablet the magnifier **Search**, on a
phone the field at the top of **Menu**; a screen reader names it **Search the console's pages**),
finds a page:

- by its name;
- by words that go with it, for example "backup" finds **Server**, "VAT" finds **Tax rates**,
  "passkey" finds **Account**;
- by a word from the text under the page's title; that word is then shown highlighted.

Each result shows where the page is: its area and, for a page under another one or a tab, the page
above it. The tabs of some pages are found on their own and open directly, for example the tabs of
**Server**, **Organisations**, **Proxies**, **Live**, **Content moderation**, **Knowledge sources**,
**Web search** and **Marketplace**. The field shows **1 page found** or the count of pages found, or
says that no page matches what you typed. Before you type, it reminds you: "Type a page's name or a
word from what it is for, e.g. backup, VAT or passkey."

- **Ctrl K** (on a Mac **⌘ K**) or **/** goes to the search from anywhere outside a text field.
- **↑** and **↓** choose a result, **Enter** opens it, **Esc** empties the field and then leaves it.
- On a phone the search opens as a sheet; **Close the search** closes it.
- The search finds only the pages your roles open, the same as the rail, plus **Help**, **Account**
  and **MCP access**.

### Dialogs and unsaved changes

Most forms open in a dialog with **Cancel** and a button that saves. A dialog with changes you haven't
saved asks before it closes: **Close and lose your changes?** with **Keep editing** and **Lose
changes**. Long forms on a page have a bar at the bottom that says **Unsaved changes** with **Save**
and **Discard**, or **All saved** once nothing is left to save. Where a step can't be undone, the
dialog may ask you to type a word first ("Type … to confirm").

When something goes wrong, a red line at the top of the page says what; where the server gave a
reason, it adds "The server said: …". "Your roles don't include this." means your roles don't allow
that step; "The console can't be reached. Try again." means the console's API didn't answer.

### Roles decide what you see

Each team member has one or more roles, and roles add up: someone with two roles may do what either
allows. Everyone sees the Overview. In each other area a role either **acts** (changes things) or
only **reads**:

| Role | Acts in | Reads only | Watches the platform |
| --- | --- | --- | --- |
| **Global administrator** | Operations, Support, Courses, AI, Finance, Team | — | Yes |
| **Operations** | Operations (with the lab's Nodes, Images and Old own projects) | Support, AI | Yes |
| **AI** | AI | — | No |
| **Support** | Support | — | Yes |
| **Courses** | Courses (with the lab's Environments, Catalogue, Play-throughs and Reference projects) | — | No |
| **Finance** | Finance | — | No |
| **Auditor** | — | Operations, Support, Courses, AI, Finance, Team | Yes |
| **Course reviewer** | Topic kits (approve or block) | — | No |

- **Watches the platform** opens the **Watch** area ([Attention](/attention), [Server](/server)) and,
  under **Logs**, the [Platform log](/logs/platform) and [Platform jobs](/logs/jobs).
- The console's own logs ([Console activity](/logs/console) and the pages after it) are for those who
  read the Team: global administrators and auditors. They hold every team member's sign-ins with the
  addresses they came from.
- The course factory's pages ([Topic kits](/kits), [Factory jobs](/kits/jobs), [Source
  register](/kits/sources)) are open to global administrators, Courses, auditors and course reviewers.
- Two pages stay with one role even for auditors: the [Accounting archive](/finance/archive) (Finance
  alone) and the [Authority orders (DSA)](/dsa/orders) (global administrators alone).
- Only global administrators change the team and its roles. What each role is for is explained on the
  [Team](/team) page, tab **Roles & rights**.

## Overview

**Where:** Overview → Overview (the console's start page; the logo also leads here)



The platform across all organisations: the numbers that matter and the last twelve weeks. The page
only reads; there is nothing to change. The figures come straight from the portal's data each time
you open the page.

The tiles:

| Tile | What it counts |
| --- | --- |
| **Organisations** | Every organisation on the platform |
| **People** | Every person's membership that isn't erased (someone in two organisations counts twice) |
| **Active in 30 days** | Of those, the ones who signed in during the last 30 × 24 hours up to now |
| **Learners** | People who neither teach nor manage an organisation |
| **Teaching and admin staff** | People who teach or manage an organisation |
| **Published courses** | Courses with the state published, in all organisations |
| **Active enrolments** | Enrolments in courses that are running |
| **Lessons completed** | Lessons completed, all time |
| **Live sessions held** | Live sessions that started |
| **Orders waiting** | Orders still pending payment |

Below them, **The last twelve weeks** lists one row per week: **Week from** (the week's first day),
the **New people** who joined that week, the **Active learners** and the **Lessons completed**.

If the figures can't be read, the page says "Something went wrong. Try again." Reload the page; if it
stays, the portal's database may be unreachable: look at [Server](/server).

## Help

**Where:** **Help** at the top right



The platform handbook: how each page of the console works, for the areas your roles open. On a console
page, **Help** opens the section about that page. On the left, **Contents** lists the handbook's pages
and, under the open one, its sections. **Search the handbook** finds sections by words in their text
and shows **Sections found:** with the count; a click on a result opens the section. A link to a
section can be passed on: its address ends in `#` and the section's name.

A page starts with what it is about and where it is in the console. Its sections follow, each in a
box of its own, folded to its title and its first sentence (or the parts it holds). A click on a
section opens or folds it; **Open all** above them opens every section, **Close all** folds them
again. A section that Help or a link points to opens by itself. In a section, a list of fields shows
each name on the left and what it does on the right, steps are numbered, and a tip or caution is set
apart with its own title. A click on a picture shows it at full size.

## Account

**Where:** your initials at the top right → **Account**



Your passkeys for the console: with one, you sign in without the authenticator's code, or without
email and password at all. They are the console's own, for this address only: a passkey of the portal
doesn't work here. Every passkey added, renamed or removed is in the console's log, which the admins
see. Below them, the time zone the console shows you dates and times in.

**Your passkeys** lists each one with its name, when it was **Added** and when it was **Last used**
(**Never** if not yet). Without any, it says **No passkeys yet.**

- **Rename** opens a dialog: type a new name for this passkey and save.
- **Remove** asks: "Remove the passkey … ? It no longer signs in to the console." Confirm with
  **Remove**.

### Add a passkey



1. Click **Add passkey** at the top right. The dialog **Add a passkey** opens.
2. If the dialog shows **Confirm it's you**, confirm first (see [Confirming it's
   you](/help#confirming-it-s-you)): adding a passkey needs a second step in the last ten minutes. Right
   after signing in you have one.
3. Check the **Name** (the console suggests one for this device) and click **Add passkey**. The dialog
   says until when you can add one.
4. Follow your browser: this device (Windows Hello, Touch ID, the phone's screen lock), a phone nearby
   or a security key.

The button is greyed when the browser can't use passkeys (the page says "This browser can't use
passkeys.") or when you have ten, the most there can be ("Remove one to add another.").

### Your time zone

The console shows every date and time in one zone: yours. **Time zone** offers **Automatic (this device: …)**,
the zone of the device you are using, and every zone by its name (Europe/Paris, America/New York …). A zone you
choose holds on every device you sign in from; **Automatic** follows the device, also when you travel.

1. Pick the zone under **Time zone**.
2. Click **Save**. The page loads again, and every date and time follows.

Every field for a date and a time (a maintenance window, an authority's order, a moderation decision) reads
and fills its times in your zone and says so under it ("Times in your time zone, …").

What stays in another zone, and says so: the platform's own days (the AI usage of the last days, the working
days of a knowledge protection request, the platform's month) count in the platform's zone, Europe/Paris
unless set otherwise. Calendar days (a plan's last day, a review day) are the same day in every zone. The
change is in the console's log as `time_zone_set`.

:::note
The Account page holds passkeys and your time zone. To get a new start password or a new authenticator (a lost
phone, for example), ask a global administrator: they do it on your page under [Team](/team).
:::

| What you see | Why | What to do |
| --- | --- | --- |
| This passkey is added already. | The device's passkey is in the list | Nothing to do |
| You have the most passkeys there can be. Remove one first. | Ten passkeys | Remove one you no longer use |
| Confirm it's you first: your password and code, or a passkey. | The last second step is more than ten minutes ago | Confirm in the dialog, then add |
| The passkey couldn't be checked. Try again, or use another way. | The device's answer didn't check out | Try again, or another device |

## MCP access

**Where:** your initials at the top right → **MCP access**



Tokens that let an AI agent (an MCP client such as Claude) use the console in your name. A token acts
with your roles as they are at each call, never beyond its scope, and only here: portal tokens don't
work in the console, and these don't work in the portal. Every call is in the console's log, under
[MCP calls](/logs/mcp).

**Your tokens** lists your own tokens (global administrators see **All tokens of the team**, with a
column **Team member** that says **You** for their own). Each row shows the **Name** with the first
letters of the token, the **Scope** (**Read only** or **Read and change**), when it was **Last used**
(**Never** if not yet) and the **State**: **Valid until** a date while active, otherwise **Expired** or
**Revoked**. Without any, the list says **No tokens yet.**

**Revoke** asks: "Revoke the token … ? Clients using it lose access at once." Confirm with **Revoke**.
Global administrators can revoke anyone's token. This can't be undone: make a new token instead.

Below the list, **The console's MCP endpoint** shows the address to give your client, with **Copy**.
**more** explains it: MCP over Streamable HTTP; send the token as a Bearer token in the Authorization
header; the console asks for nothing else.

### Create a token



1. Click **+ New token** at the top right. The dialog **New token** opens.
2. Give it a **Name** (for example "Claude on my laptop").
3. Pick the **Scope**:
   - **Read only**: the agent reads what your roles may read, and changes nothing.
   - **Read and change**: the agent can do what your roles allow in the console, and asks before
     anything that can't be undone. Keys and secrets are never handled through MCP.
4. Set **Valid for days**: 30 at first, at most 90.
5. For **Read and change**, **Confirm it's you** appears at the top of the dialog: a token that may
   change things needs a second step in the last ten minutes. Read-only tokens don't.
6. Click **Create token**.
7. The dialog now shows the token, once only: "It is shown only now: copy it into your MCP client. If
   it is lost, revoke it and create another." Under **Add it to an MCP client** it shows, each with a
   copy button, the line to run **In Claude Code:** and the setting **In a client that reads an
   mcpServers setting:**. Click **Done** when you have it.

If your roles only read (an auditor, for example), the dialog says "Your roles only read, so your
tokens only read too." and offers only **Read only**.

### Approve an assistant action

When an assistant asks for approval to send a ticket message or make another sensitive change,
open **MCP access** in your own console session. Under **Approve an assistant action**, paste the
review request from the assistant. Check the token name, tool, destination and complete arguments.
For a ticket reply, check the ticket ID and read the message before confirming your identity.
Choose **Approve this action once** when the displayed action matches your intention. Ask the
assistant to retry that same call within five minutes. Changing the arguments requires a new approval.

:::caution
Managing the platform team (adding someone, roles, disabling, enabling, unlocking, a new
authenticator or start password) is never possible through MCP, not even with a global
administrator's token: an agent reads what people on the platform wrote and could be steered into it.
When someone is disabled or their sign-in is reset, their tokens are revoked.
:::

| What you see | Why | What to do |
| --- | --- | --- |
| You have ten active tokens. Revoke one first. | At most ten active tokens per person | Revoke one you no longer use |
| Your roles only read: create a read-only token. | A **Read and change** token for roles that only read | Pick **Read only** |
| Confirm it's you first: your password and code, or a passkey. | **Read and change** without a recent second step | Confirm at the top of the dialog |
| The agent says "This access token may only read; this tool changes data." | A read-only token tried a change; the call is logged as refused | Create a **Read and change** token if you want that |

### Skills for your assistant



Below the endpoint, **Skills for your assistant** offers skills that teach Claude or Codex how to work
in the console for your roles: which tools to use for a task, what to ask you before it acts, and what
never goes through an agent. **Your skills** names them, with their **version**, which changes when
your roles or the console's tools change.

| Skill | For |
| --- | --- |
| basics | everyone: start with **My platform roles**, ask before anything that can't be undone, no keys or team changes |
| admin | administrators: the marketplace's terms, tax rates, payouts and exceptions (administrators also get the operations, AI, support, content and accounting skills) |
| operations | servers, lab and relay nodes, organisations, settings, proxies, legal texts, data protection |
| ai | the platform's AI providers, routing, prices, the companion's AI, DeepL, AI budgets |
| support | tickets, conversations, free learners' sign-in, announcements, community moderation |
| content | topic kits and the course factory, labs, standard materials, knowledge and web search, Creative Space |
| accounting | payments, plans and prices, vouchers, Pro, add-ons, payment providers, the marketplace's money |
| auditor | reading the log, settings, organisations, AI and the course factory, changing nothing |
| reviewer | checking and approving the course factory's blocks and projects |

1. Create a token (above) and keep it in the environment variable `ACADEMY_CONSOLE_TOKEN` on your
   computer. The packages hold no token; they read it from there.
2. Click **Download for Claude** or **Download for Codex**.
3. Follow **Install the skills**:
   - **Claude Code:** unpack the Claude zip into `.claude/skills` in your home folder, so that
     `.claude/skills/academy-admin/.claude-plugin/plugin.json` exists, and start Claude Code.
   - **Claude in the browser or the desktop app:** Customize → Connectors → Add custom connector with
     the endpoint and the request header `Authorization: Bearer <token>`; then upload each skill folder
     (zipped on its own) under Customize → Skills.
   - **Codex:** copy the folders in `skills/` of the Codex zip into `.agents/skills` in your home
     folder, and add the lines shown under the step (`[mcp_servers.academy-admin]` with the endpoint and
     `bearer_token_env_var = "ACADEMY_CONSOLE_TOKEN"`) to `~/.codex/config.toml`.

The steps follow the providers' documentation as of November 2026.

| What you see | Why | What to do |
| --- | --- | --- |
| The agent can't reach the console | `ACADEMY_CONSOLE_TOKEN` is empty in the shell that started the agent | Set it, then start the agent again |
| The agent tries something your roles don't allow | Skills of earlier roles | Download the skills again; the console refuses the step anyway |

## Confirming it's you

Some steps need a second step in the last ten minutes, even though you are signed in: adding a
passkey, creating a token that may change things, and every change to the team. The console then
shows **Confirm it's you**, as a box in the dialog or as a button on the page that opens it:

1. Enter your **Password** and the **Six-digit code** from your authenticator app and click
   **Confirm**, or click **Confirm with a passkey**.
2. The box then says **Confirmed until** a time ten minutes ahead. Until then the steps go through
   without asking again.

Wrong passwords and codes here count towards the lockout like at sign-in.
