---
title: "The platform team"
area: team
order: 9
---

Everyone who works in this console, with their roles. These accounts are apart from the portal's
accounts: a portal account never signs in here, and a console account never signs in to the portal.
Only global administrators change the team; auditors read it. Everyone else sees neither the team nor
this page.

## How the team works

A team member's account goes through these states, which the list shows beside each name:

| State | Means | How it comes |
| --- | --- | --- |
| **Not signed in yet** | Still has the start password, or hasn't set up the authenticator | A global administrator added them, or gave them **New start password** or **New authenticator** |
| **Ready** | Has chosen their own password and set up a second step | Their first sign-in |
| **Locked (wrong passwords or codes)** | Ten failed sign-ins in a row; ends by itself after fifteen minutes | Wrong passwords, codes or passkeys |
| **Disabled** | Can't sign in at all | **Disable** on their page |

The chain from joining to leaving:

1. A global administrator adds the person with their roles and passes on the start password.
2. At the first sign-in they choose their own password and set up an authenticator app; they may add
   passkeys under [Account](/account) and MCP tokens under [MCP access](/mcp).
3. Their roles can change at any time; each change ends their open sessions.
4. When they lose a device, a global administrator gives them **New authenticator** or **New start
   password**.
5. When they leave, a global administrator disables them. Nobody is deleted: what they did stays in
   the log with their name.

| Role | Reads | Changes |
| --- | --- | --- |
| Global administrator | The team, each member's page and activity | Adds members, changes roles, helps with signing in, disables and enables |
| Auditor | The team, each member's page and activity | Nothing |

:::note
None of this works through MCP, not even with a global administrator's token: managing the team is
only done on these pages, after confirming it's you.
:::

## Team

**Where:** Team → Team



The page has two tabs: **Members** (with the count of members) and **Roles & rights**.

### Members

Everyone in the team, one row each: the name (yours is marked "you"), the email below it, the state,
the roles, the **Last sign-in** (or **Never signed in**) and how many passkeys the person has (**1
passkey** or the count). Disabled members are listed last. **Find a member** above the list searches
names and emails and says how many are shown. Click a row to open the person's own page.

### Roles & rights



**What each role may do**: roles add up, so someone with two roles may do what either allows; everyone
sees the Overview. The console checks each function on its own: a role that needs one function of another
area (accounting the AI quotas, support an organisation's owner) opens that page and sees only that part. Each row has the role with what it is for, the areas it **Acts in**, the areas it
**Reads only**, and whether it **Watches the platform** (Attention, Server, the platform log and
jobs). The table comes from the same rules the console checks on every request, so it always says
what a role really may do.

| Role | What it is for |
| --- | --- |
| **Global administrator** | Manages the whole platform: every area, the team and its roles, and what only administrators do (authority orders, locking the platform, the mascot, the marketplace switch). |
| **Operations** | Runs the platform: organisations, settings, mail, legal texts, providers, maintenance and the lab's nodes. Reads AI and support, and watches the platform. |
| **AI** | Manages the AI: providers and models, DeepL, live providers, the website assistant and organisations' AI budgets and review models. |
| **Support** | Helps people: tickets, messages, people, moderation and data protection requests; changes an organisation's owner and finds free learners' accounts. Watches the platform. |
| **Courses** | Manages the courses: topic kits and the course factory, standard materials, knowledge sources, web search and the lab's environments. |
| **Finance** | Manages the money: payments, customers, plans, Pro, vouchers, prices, payment providers, the marketplace and the accounting archive; also organisations' AI quotas (AI → Organisation quotas), plans and add-ons, and the end of the beta plans. |
| **Auditor** | Reads every area, the team and all logs, and changes nothing. Not the accounting archive or authority orders. |
| **Course reviewer** | Reviews topic kits from the course factory: approves or blocks them, without changing them. Its row says **Topic kits (approve or block)** under Acts in. |

Which role to give:

- Give the fewest roles that let the person do their work; add one later if needed.
- **Auditor** for someone who checks the team's work (a data protection officer, an outside auditor):
  they see everything and change nothing.
- **Course reviewer** for someone who only decides on the course factory's output.
- **Global administrator** for at least two people, so one can unlock or reset the other.

### Add a team member



1. Click **Add a team member** at the top right. A dialog opens: "They get a start password, shown
   once here. At their first sign-in they choose their own password and set up an authenticator app."
2. If **Confirm it's you** shows at the top of the dialog, confirm with your **Password** and
   **Six-digit code** (**Confirm**), or **Confirm with a passkey**. Adding someone, changing roles,
   disabling, enabling, unlocking and resetting a sign-in need a second step in the last ten minutes.
3. Enter their **Name** and **Email**.
4. Under **Roles (at least one; they add up)**, tick their roles. Each says what it is for.
5. Click **Add with a start password** (or **Cancel**).
6. The dialog shows the start password for that email, once: pass it on safely (not in the same email
   as the address of the console), then click **Done**. **Copy** puts it on the clipboard.

The start password works once: at their first sign-in they choose their own and set up an
authenticator app. Until then their state is **Not signed in yet**.

## A team member's page

**Where:** Team → Team, then a person's name



**Back to the team** at the top leads back to the list. Under the name and email the page shows the
person's state and roles. For global administrators, **Confirm it's you** at the top right opens the
second step in a dialog; once confirmed it says **Confirmed until** a time. Below, the buttons of
**Help with signing in** (for global administrators only). Three tabs hold the rest: **Overview**,
**Roles** and **Activity**.

### Overview

Under **Sign-in**: **In the team since**, **Last sign-in**, how many **Open sessions** and how many
**MCP tokens** they have. Under **Passkeys**, each passkey with when it was last used (or added), and
**Remove** beside it for global administrators; without any, **No passkeys.** The note below says
that disabling someone or giving them a new authenticator or start password removes all their
passkeys.

### Roles



The person's roles, and **Change roles** for global administrators.

1. Click **Change roles**. The dialog says: "Their open sessions end when you save, so the new rights
   apply from their next sign-in."
2. Tick or untick roles; at least one stays.
3. Click **Save roles**. The page says **Roles saved.**

On your own page it says: "You can't change your own roles: ask another global administrator."

### Activity



What they did in the console, and what was done to their account, newest first: the same columns as
the [Console activity](/logs/console) log (**When** with the address it came from, **Who**, **What**
with the kind and the details), with lines done to them by someone else marked "to" them. Type
**Words in the action or its details** and click **Search**; **Older entries** loads the next page.

### Help with signing in

The buttons under the name, for global administrators:

- **Unlock** (only while locked): lets them try again at once, without waiting the fifteen minutes.
- **New authenticator**: asks "Give … a new authenticator? Their sessions end and their MCP tokens and
  passkeys are removed; at their next sign-in they set up an authenticator again." For a lost phone.
- **New start password**: asks "Give … a new start password? Their sessions end and their MCP tokens
  and passkeys are removed." Then shows the new start password once, as when adding someone. It also
  lifts a lock. At their next sign-in they choose their own password again.
- **Disable**: asks "Disable … ? They can't sign in any more; their sessions end and their MCP tokens
  and passkeys are removed." For someone who leaves.
- **Enable** (only while disabled, and then the only button): lets them sign in again and lifts a
  lock. They sign in with their password and authenticator, and add passkeys and tokens again if they
  want them.

What is removed (tokens, passkeys) doesn't come back with **Enable**. Every one of these steps is in
the log under [Team and rights](/logs/team).

On your own page the buttons are replaced by "Ask another global administrator to reset or disable
you."

### Tasks

**Help someone who lost their phone**

1. Open their page, confirm it's you.
2. Click **New authenticator** and confirm in the dialog.
3. Tell them: at the next sign-in they enter their password and set up the authenticator again.

**Help someone who forgot their password**

1. Open their page, confirm it's you.
2. Click **New start password**, confirm, copy the password shown and pass it on safely.

**Remove a lost device's passkey only**

1. Open their page, tab **Overview**.
2. Click **Remove** beside the passkey and confirm: "Remove the passkey … of … ? It no longer signs in
   to the console." Their open sessions end too.

**Someone leaves the team**

1. Open their page, confirm it's you.
2. Click **Disable** and confirm.
3. Check under [MCP access](/mcp) that none of their tokens is left active.

:::caution
You can't take away your own global administrator role, and nobody can disable or take the role from
the last global administrator who is ready (another administrator counts only once they have signed
in and set up their second step).
:::

### When something doesn't work

| What you see | Why | What to do |
| --- | --- | --- |
| Confirm it's you first: your password and code, or a passkey. | Your last second step is more than ten minutes ago | Confirm, then click again |
| Someone in the team already has this email. | The email is in the team, perhaps disabled | Find them in the list; **Enable** them instead |
| The console needs at least one admin. | The step would leave no ready global administrator | Make someone else a global administrator first, and let them sign in once |
| You can't take away your own admin role. / Ask another admin to do this for you. | A change to yourself | Ask another global administrator |
| Your roles don't include this. | You are not a global administrator | Ask one |
| Check the fields. | A name or email is missing, or no role is ticked | Fill them in |
