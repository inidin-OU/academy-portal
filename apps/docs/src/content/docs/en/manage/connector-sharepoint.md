---
title: "SharePoint and OneDrive"
sidebar:
  order: 27
---

**Where:** Menu → Manage → Knowledge sources → Connectors → Add connector → “SharePoint and OneDrive”

This connector reads document libraries of SharePoint sites, and OneDrive folders, through Microsoft Graph. It signs in as an **app registration of your own organisation** in Microsoft Entra: the Academy never gets a person's password, and it reads only what that app is allowed to read. After the first run it fetches only what changed.

What it brings along for each document: who may read it (Entra users and groups, links for the whole organisation, SharePoint site groups) and its sensitivity labels. People in the Academy then find only what they may read in SharePoint (see [Access areas](/en/manage/knowledge-access/)).

## Who does what

| Step | Where | Who |
|---|---|---|
| Register the app, create its secret | Microsoft Entra admin center | An Application Administrator, Cloud Application Administrator or Global Administrator |
| Grant the read permission (admin consent) | Microsoft Entra admin center | A Privileged Role Administrator or Global Administrator |
| With “Sites.Selected”: allow the app on each site | Graph Explorer or PnP PowerShell | A SharePoint Administrator or Global Administrator |
| Add the connector and its sources | The Academy, Manage → Knowledge sources | An administrator of your organisation |

Knowledge sources must be allowed for your organisation by the platform and switched on (see [Knowledge sources](/en/manage/knowledge-sources/)).

## 1. Register the app in Microsoft Entra

1. Open the Microsoft Entra admin center (entra.microsoft.com) and sign in as one of the roles above.
2. Go to **Identity → Applications → App registrations** and click **New registration**.
3. **Name:** for example `Academy knowledge sources`. **Supported account types:** “Accounts in this organizational directory only (single tenant)”. Leave **Redirect URI** empty. Click **Register**.
4. The app's **Overview** opens. Copy two values, you need them in the Academy:
   - **Directory (tenant) ID**
   - **Application (client) ID**

   Both look alike (eight, four, four, four and twelve characters). Note which is which: swapped, the sign-in fails with “AADSTS90002: Tenant … not found”.

## 2. Create the client secret

1. In the app, open **Certificates & secrets → Client secrets → New client secret**.
2. Give it a description (for example `Academy`) and choose how long it is valid (Microsoft allows up to 24 months).
3. Click **Add** and copy the **Value** right away. It is shown only now.

:::caution
Copy the column **Value**, not **Secret ID**. The Secret ID is also a long string, but signing in with it fails with “AADSTS7000215: Invalid client secret provided”.

Put the expiry date in your calendar. When the secret runs out, every sync fails until you create a new one and enter it in the Academy (see “When something doesn't work” below).
:::

## 3. Grant the read permission

1. In the app, open **API permissions → Add a permission → Microsoft Graph → Application permissions**. (Not “Delegated permissions”: the connector reads without a signed-in person.)
2. Choose **one** of these two:

| Permission | What the app may read | When to choose it |
|---|---|---|
| **Sites.Selected** | Only the sites you allow one by one (step 4) | Recommended: the Academy sees only the sites meant for training |
| **Files.Read.All** | Every SharePoint site and every OneDrive in your organisation | When you want many sites or OneDrives, or when changes aren't picked up with Sites.Selected in your tenant |

3. Optional: also add **InformationProtectionPolicy.Read.All**. The Academy then shows the names of your sensitivity labels (“Confidential – HR”) instead of their ids.
4. Click **Grant admin consent for *your organisation*** and confirm. The status column must show a green tick “Granted”. Without the consent nothing works, even though the permission is listed.

:::caution
Check the column **Type**: it must say **Application** (German: “Anwendung”). A permission of type **Delegated** (“Delegiert”) is for apps a person signs in to; the connector signs in without a person, so it doesn't count, even with a green tick. Entra adds `User.Read` (Delegated) to every new app; it does no harm, but it isn't the read permission. If yours shows Files.Read.All as Delegated, remove it (**…** → **Remove permission**) and add it again under **Application permissions**, then grant the consent.
:::

## 4. With Sites.Selected: allow the app on each site

With **Files.Read.All**, skip this step.

With **Sites.Selected**, the app may read no site until it is allowed on it. Do this for every site you want to connect. Two ways:

### In Graph Explorer (nothing to install)

1. Open Graph Explorer (developer.microsoft.com/graph/graph-explorer) and sign in as a SharePoint Administrator or Global Administrator. Graph Explorer asks to consent to **Sites.FullControl.All** for itself; you can give it under “Modify permissions”.
2. Find the site's id: choose **GET** and enter
   `https://graph.microsoft.com/v1.0/sites/contoso.sharepoint.com:/sites/Handbook`
   (your host name and the site's path). Click **Run query** and copy the `id` from the answer.
3. Allow the app: choose **POST**, enter
   `https://graph.microsoft.com/v1.0/sites/<site id>/permissions`
   and as **Request body**:

   ```json
   {
     "roles": ["read"],
     "grantedToIdentities": [
       { "application": { "id": "<Application (client) ID>", "displayName": "Academy knowledge sources" } }
     ]
   }
   ```

   Click **Run query**. The answer “201 Created” means the app may now read that site.

### With PnP PowerShell

If you already use PnP PowerShell, signed in with `Connect-PnPOnline` to your SharePoint admin site:

```powershell
Grant-PnPAzureADAppSitePermission -AppId <Application (client) ID> -DisplayName "Academy knowledge sources" -Site https://contoso.sharepoint.com/sites/Handbook -Permissions Read
```

Newer PnP PowerShell versions call the command `Grant-PnPEntraIDAppSitePermission`, with the same parameters.

:::note
These steps follow Microsoft's documentation. We have not yet tried them in a real customer tenant. If Microsoft has changed a menu name, the path in the Entra admin center may differ slightly.
:::

## 5. Add the connector in the Academy

1. Open **Manage → Knowledge sources**, tab **Connectors**, and click **Add connector**.
2. **Kind:** “SharePoint and OneDrive”.
3. **Where it runs:**
   - **Run by the portal** (recommended): nothing to install. The secret is stored encrypted with your organisation's key. If this choice is greyed out with “Not available for this connector or on this portal”, the platform hasn't switched on running connectors; ask the platform's administrators, or run it at your organisation.
   - **At your organisation:** the connector runs in your own network and the secret never leaves it (see [Connectors](/en/manage/knowledge-connectors/#run-a-connector-at-your-organisation)). Microsoft 365 is in the cloud, so this is only needed if your rules say secrets must stay in-house.
4. **Name:** for example `SharePoint HR`. Empty, the kind's name is used.
5. Fill in:
   - **Directory (tenant) ID** and **Application (client) ID** from step 1;
   - **Client secret** from step 2. At your organisation, this field says “Set where the connector runs (CONNECTOR_CLIENT_SECRET)”: you give the secret to the connector there, not in the browser.
6. Click **Add**. Run by the portal, the portal's connector host starts it within a minute: reload the page, and the connector shows **Online** (until then it shows **Offline**, and **Test** answers “The connector isn't connected right now.”). At your organisation, the token window opens; start the connector with it.
7. Click **Test** on the connector. “Works: *tenant id* · Sites.Selected” (or “Files.Read.All”) means the sign-in works and the permission is there. The test does not yet try a site: that happens when you browse in the next step.

## 6. Add a source per site or OneDrive

A connector is the sign-in; a **source** is one library (or a folder in it) that is read. Add as many sources as you like to one connector.

1. Tab **Sources** → **Add source**.
2. **Connector:** the one you just added. **Name:** for example `HR handbook`.
3. Either **SharePoint site**: the site's address as you open it in the browser, e.g. `https://contoso.sharepoint.com/sites/Handbook` (just the site, without `/Shared Documents/…` or `/SitePages/…`).
   Or **OneDrive of**: the sign-in address of the person whose OneDrive is read, e.g. `anna.berg@contoso.com`. Leave **SharePoint site** empty then. OneDrive needs **Files.Read.All**.
4. **Library and folder:** click **Browse…**. The first level lists the site's document libraries (“Documents”, “Policies” …); click **Open** to go into one and its folders, then **Choose this folder** (or **Choose** on a library to read all of it).
5. **Include** and **Leave out** (one pattern per line): by default PDF, Word, PowerPoint, Excel, Markdown, text and HTML files are read, and Office's lock files (`~$…`) are left out. `**` means any folders, `*` any name, `{a,b}` either. Example: `**/Archive/**` under Leave out skips every “Archive” folder.
6. Choose **What leaves the source**, **For whom**, the **Topics of the course factory** and the **Sync** interval, then **Save** (see [Sources](/en/manage/knowledge-add-source/)).
7. Click **Sync now** on the source, or wait for the first sync. The tab **Documents** fills as files are read.

## What happens then

- **Changes:** after the first sync only changes are fetched (Microsoft Graph's delta query), at the interval you chose. Where the platform's portal is reachable from the internet, the connector also subscribes to changes of each library and syncs them within a minute; nothing to set up for that.
- **Deleted in SharePoint:** a deleted file leaves the Academy's knowledge at the next sync.
- **Another folder or other patterns:** the next sync reads the whole library again, so files the new patterns take in arrive even if they didn't change.
- **Searching live** (Documents → Search the sources live): Microsoft Graph's search is not open to an app with only **Sites.Selected**. The connector then finds files by their names in the source's folder and its subfolders instead (within 10 seconds); with **Files.Read.All** or **Sites.Read.All** Graph's search finds words inside the files too.
- **Permissions:** who may read a file comes from SharePoint. Entra users and groups are matched with your people automatically (through the company sign-in with Microsoft). **SharePoint site groups** (“Owners”, “Members”, “Visitors” of a site) can't be looked into by an app: give them to teams under [Access areas](/en/manage/knowledge-access/). A file with permissions that name no one the Academy can match waits under [Review](/en/manage/knowledge-review/).
- **Sensitivity labels** (Microsoft Purview) arrive as labels. Under Access areas you decide which of them restrict reading.
- **Originals stay in SharePoint.** The Academy keeps only what it derives: passages, summary, categories and the link back. In a document's window, the link under **Original** opens the file in SharePoint, where SharePoint checks the person's own permissions; **View original** fetches it live through the connector to show it once, without keeping it.

## When something doesn't work

The connector's **Test**, **Browse…**, the source's last sync and the live search (Documents → **Search the sources live**) show the connector's own message. In the Academy it reads, for example, “The source refused the connector's access. Check its credentials and permissions. Details: Microsoft sign-in failed: AADSTS7000215: …”. Look up the part after **Details:**: it is the start of Microsoft's answer (at most 200 characters), without tokens, the query part of links or e-mail addresses. The most common ones:

| Message | Cause | What to do |
|---|---|---|
| Microsoft sign-in failed: AADSTS7000215 | The secret is wrong, often the Secret ID instead of the Value | Create a new secret (step 2), copy the **Value**, enter it under **Settings** |
| Microsoft sign-in failed: AADSTS7000222 | The secret has expired | Create a new secret and enter it under **Settings** |
| Microsoft sign-in failed: AADSTS700016 | The Application (client) ID isn't found in this directory | Check the client ID and the directory ID (both from the app's Overview); often the two are swapped |
| Microsoft sign-in failed: AADSTS90002 | The directory (tenant) ID doesn't exist: most often the two IDs are swapped, the Application (client) ID sits in the directory field | Copy the Directory (tenant) ID again; it is the second value in the Overview, under the Application (client) ID |
| the app has no Microsoft Graph permission to read files | Admin consent missing, or a delegated instead of an application permission | Step 3: application permission, then **Grant admin consent**; Microsoft can take a few minutes to apply it, then click **Test** again |
| Microsoft Graph refused access: grant the app read access to this site | Sites.Selected without step 4 for this site | Allow the app on the site (step 4) |
| not found in Microsoft 365 (site, library, folder or person) | The site address, folder or OneDrive address is wrong, or the folder was moved | Open the address in the browser; pick the folder again with **Browse…** |
| give a SharePoint site or the person whose OneDrive is read | Both fields of the source are empty | Fill in **SharePoint site** or **OneDrive of** |
| pick a document library | **Library and folder** wasn't chosen | Click **Browse…** and choose a library |
| Microsoft Graph refused the change subscription | Change notifications can't be set up; syncing still works at the interval | Nothing; changes arrive at the next sync |

Microsoft limits how fast an app may read (throttling). The connector waits as long as Microsoft asks and goes on by itself; a very large library just takes longer the first time.

## Renew the secret

1. In Entra, create a new client secret (step 2) before the old one expires.
2. In the Academy, click **Settings** on the connector, paste the new value under **Client secret** and click **Save** (at your organisation: set the new `CONNECTOR_CLIENT_SECRET` and restart the connector).
3. Click **Test**. Then delete the old secret in Entra.

## Disconnect

- To stop one library: **Pause** the source, or **Delete** it (everything derived from it is deleted; nothing in SharePoint is touched).
- To stop everything: **Delete** the connector (its sources and what was derived go too), then delete the app registration in Entra.
