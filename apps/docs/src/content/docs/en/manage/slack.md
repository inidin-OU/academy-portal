---
title: "Slack"
sidebar:
  order: 11
---

**Where:** Menu → Manage → Integrations → Teams, Slack & calendar → Slack



The academy as an app in your Slack workspace:

- reminders, new required trainings and escalations as a direct message from the app, for everyone who chooses Slack (or when you make Slack the default);
- the app's **Home** tab shows each person their required trainings ("My trainings"), each with **Open course**;
- a knowledge bot: people write to the app in a direct message and get answers from your organisation's documents, from what they may read, with the sources: each named with the pages, slides or rows the answer used and, when a document couldn't be read completely, “read in part” (needs the knowledge sources and the AI companion).

The app reads no channels or conversations. It may only write direct messages, read the direct messages people send to it, and look people up by email address (Slack scopes `chat:write`, `im:write`, `im:history`, `users:read`, `users:read.email`).

It is the platform's Slack app: the platform's administrators register it at Slack once, and each organisation installs it into its own workspace. Nothing has to be registered at Slack on your side. Until the platform has set the app up, the **Slack** section says that Slack isn't available yet because the platform hasn't set it up, with **Ask for it in a ticket**: it opens a support ticket to the platform with the subject and text filled in.

## Who does what

| Step | Where | Role needed |
|---|---|---|
| 1 Start the installation | the academy | Administrator of your organisation |
| 2 Allow the app for the workspace | Slack's installation page | A member of the workspace who may install apps. By default every member may; when the workspace requires approved apps, the app must be approved first (step 3) |
| 3 Approve the app (only when app approval is on) | Slack: app management, or the request from Slackbot | **Workspace Owner**, or a member the owners made an **app manager**. In an Enterprise organisation, an **Org Owner** may have set an app policy that applies |
| 4 Test and choose the default channel | the academy | Administrator of your organisation |
| Removing the app in Slack (instead of in the academy) | Slack: Installed apps | By default any member except guests; with app approval on, Workspace Owners and app managers |

Steps 1 and 2 happen in one go: the person who clicks **Install in Slack** in the academy is sent to Slack and allows the app there. So that person needs to be an administrator here **and** allowed to install apps in the workspace.

## Step by step

### 1. In the academy

1. Open the sub-tab **Slack** and click **Install in Slack**. The academy sends you to Slack's installation page. Finish there within 10 minutes; after that the academy no longer accepts the answer and you start again.

### 2. At Slack: allow the app

1. Sign in to Slack if asked. If you belong to several workspaces, check at the top right of the page that the right workspace is chosen.
2. Slack lists what the app may do (the scopes above). Allow it.
3. Slack sends you back to the academy. It shows **Slack is installed.**, and the sub-tab **Slack** shows **Installed** with the workspace name and the date.

If you cancel at Slack, the academy shows **The installation was cancelled in Slack.**

### 3. At Slack: approve the app (only when app approval is on)

If your workspace allows only approved apps, a member can't install the app until it is approved. A Workspace Owner or app manager does one of these:

- **Approve a request:** Slackbot sends the request as a direct message to the owners (or to the channel where requests go). Open it, click **Review and Approve for Workspace**, then **Approve**. Requests are also listed in the Slack Marketplace's Apps page (app.slack.com/apps-manage) under **Requests to install**.
- **Install it yourself:** a Workspace Owner who is also an administrator in the academy does steps 1 and 2.

Then do steps 1 and 2 again if the installation didn't finish.

Where the setting lives, if you want to check it: **Admin → Apps and workflows → App Management Settings → Require approved apps**. In some Slack versions the way there is the workspace name → **Tools & settings → Manage apps → App Management Settings**.

### 4. In the academy again

1. Click **Send me a test message**. The app writes to you in Slack. You get it only if your Slack account's email address is the same as your address in the academy; the academy then shows **Sent. Look in Slack.**
2. On the sub-tab **Where messages go**, choose in **How people hear about trainings** whether people hear about trainings by email or in Slack. Each person can choose otherwise under My account → Notifications.

:::tip
- People are matched by email address: the address of their Slack account must be the one they have here. Anyone without a match gets email, and so does everyone while Slack can't be reached.
- People open the app in Slack (under Apps) to see the Home tab and to write to the knowledge bot. Someone whose Slack address belongs to no account of your organisation sees "Your Slack address isn't an account of this organisation in the academy." in the Home tab.
- A workspace can be connected to only one organisation in the academy, and an organisation to one workspace. To switch workspaces, click **Remove from Slack**, then install again.
- **Remove from Slack** disconnects the workspace and withdraws the app's access at Slack at once; reminders go by email again. If someone removes the app in Slack instead, the academy notices and disconnects by itself.
:::

## When something goes wrong

**"Slack could not be installed. Try again, or check that this workspace isn't used by another organisation."** The academy shows this when it came back from Slack without an installation. The causes:

1. The workspace is already connected to another organisation in the academy. Remove it there first, or use another workspace.
2. More than 10 minutes passed between **Install in Slack** and allowing the app at Slack. Start again.
3. You stopped being an administrator in the academy during the installation, or Slack refused the installation for another reason. Start again; if it keeps failing, open a support ticket.

**"The installation was cancelled in Slack."** The app wasn't allowed on Slack's page (Cancel). Start again with **Install in Slack**.

**"The platform has no Slack app yet."** The platform's administrators haven't set up the app (or removed it). There is nothing to set up on your side; ask for it with **Ask for it in a ticket** in the Slack section.

**Slack doesn't let you install the app:**

- The workspace requires approved apps and the app isn't approved yet: see step 3.
- Slack shows `invalid_team_for_non_distributed_app`: the platform's app isn't released for other workspaces at Slack. Only the platform's administrators can change that; open a support ticket.

**"No member of your Slack workspace has your email address, or Slack isn't installed."** (after **Send me a test message**) Your Slack account uses another email address than your account here, or the app was removed in Slack meanwhile. Check your address in your Slack profile. The same applies to everyone else: people without a matching address get email instead.

**"The provider didn't accept this API key. Copy it again from the provider's settings."** (after **Send me a test message**) Slack no longer accepts the app's access for your workspace, for example because it was removed or its access revoked in Slack. Click **Remove from Slack** and install again.

**"The provider couldn't be reached or answered with an error. Please try again in a moment. Answer: Slack: …"** Slack answered with an error, or couldn't be reached. The text after "Answer:" is what Slack said. Try again later; if it stays, open a support ticket with that text.

**"This channel is not set up."** (on the sub-tab **Where messages go**) Slack was removed meanwhile, so it can't be the default. Reload the page.

**The knowledge bot answers "I don't know you yet: your account here isn't a member of this organisation in the academy."** The person's Slack address belongs to no account of your organisation here. Invite them with that address, or have them change the address in Slack.

**The knowledge bot answers "Your organisation doesn't offer questions about its knowledge, or the AI companion isn't switched on for you."** Set up the knowledge sources and allow the AI companion for this person (see "Knowledge sources" and "Integrations" → AI for learners).
