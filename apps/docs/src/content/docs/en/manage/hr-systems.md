---
title: "HR system"
sidebar:
  order: 8
---

**Where:** Menu → Manage → Integrations → HR systems → Connection



Your people can come from your HR system:

- new employees are added as learners (only with addresses of your proven domains);
- job title, department, location, entry date and line manager follow the HR system, and so can the employee number, first name, last name and email;
- people who left are suspended on their last day and signed out, never deleted; people the sync suspended are reactivated when they come back;
- optionally, one team per department or location, with members kept in step;
- every run is listed with what it changed, person by person.

The first run is a **preview** that changes nothing. After you confirm it, the system is read every day at the hour you choose, and with Personio, Frappe HRMS, Factorial and HiBob also straight after a change, through their webhooks.

Supported: Personio, Factorial, HiBob, Workday, SAP SuccessFactors, Odoo 18 and 19, Frappe HRMS, OrangeHRM 5, Horilla, a CSV file (also a DATEV export), any HR API that lists people as JSON, and a local connector for sources behind your firewall.

## Who does what

The steps in the academy need an **Administrator of your organisation**. The credentials, and the webhook where there is one, are created in the HR system by someone with the right there:

| System | What the academy needs | Where it is created | Role needed there |
|---|---|---|---|
| Personio | Client ID and client secret; for the webhook the company ID and signing secret | Settings → Integrations → API credentials; the webhook through Personio's API | A Personio user with API access rights; for the webhook, credentials with the webhook scope |
| Factorial | API key; for the webhook a challenge you choose | Settings → API Keys; the webhook through Factorial's API | Admin access in Factorial |
| HiBob | Service user ID and token; for the webhook its secret | Service users and permission groups; the Webhooks page | A Bob admin |
| Workday | Report address, Integration System User and its password | Tasks Create Integration System User, Create Security Group, Create Custom Report | A Workday security administrator; a report writer for the report |
| SAP SuccessFactors | API server, company ID, technical user, API key, private key | Admin Center → Manage OAuth2 Client Applications; permission roles | An admin with Manage Integration Tools → Manage OAuth2 Client Applications, and one who may change permission roles |
| Odoo | Instance address, database, login, API key | The user's access rights; the key in the user's own preferences | A settings administrator for the rights; the key is made by the user it belongs to |
| Frappe HRMS | Site address, API key and secret; for the webhook its secret | The user's Settings → API Access; the Webhook list | A System Manager |
| OrangeHRM 5 | Instance address, client ID and secret; one approval | Admin → Configuration → Register OAuth Client | An OrangeHRM Admin |
| Horilla | Instance address, user name and password | The account and its permissions | A Horilla administrator |
| CSV file, DATEV | File address (HTTPS) or SFTP server and path, and the sign-in | Your export and the server it lands on | Whoever makes the export (for DATEV often the payroll office or tax adviser) |
| Other HR API | List address, sign-in, pages, paths | That system | Whoever issues its API credentials |
| Local connector | The connector's token, made in the academy | Your network | Whoever may run a container or program next to the source |

## Step by step

### 1. In the academy

1. Click **Connect HR system** (later: **Settings**). A window opens with three numbered parts: **1 System and access**, **2 Fields and mapping**, **3 Matching people and schedule**. If you close it with unsaved input, it asks first.
2. Under **HR system**, choose the system. A line below it says what to create there; the sections below give the details per system.
3. Enter what the system needs: for self-hosted systems the **Address of your instance** (https and reachable from the internet), then the credentials. Their field names follow the system (for example **Client ID** and **Client secret**, **API key**, **Service user ID** and **Token**).
4. **Fields the HR system leads:** tick the fields that follow the HR system. By default these are job title, department, location, entry date and manager. Ticked fields can no longer be changed here by hand, by CSV, SCIM or Entra. First name, last name and email can be led too; an email change needs an address of a proven domain and signs the person out. Letting the HR system lead the email is for a global administrator: the sign-in address of everyone, administrators included, then follows the HR system. **Employee number** can be ticked only once a source is chosen for it under Source fields.
5. **Source fields** (optional): one row per field, including **Employment status** and **Last employment day**. Each comes from the system's standard place (**Standard field**; for the employee number **No source selected** until you choose one). To take one from elsewhere, choose in **Attribute reference** what you enter: **Field name** (Personio: **Attribute ID** or **Global ID**; CSV file: **Column**; Other HR API: **JSON path**), and enter it. After the first save, **Load source attributes** offers the system's fields to choose from; it reads names, never values. An empty value clears the field here; a field that doesn't exist stops the run. A custom status must contain ACTIVE or INACTIVE; a custom manager field must hold the manager's id in the HR system.
6. **Find people by:** **Email address**, or **Employee number** (only with a source for it).
7. **Teams from:** **No teams**, **Department** or **Location**.
8. **Daily run at** and **Organisation time zone** (for example `Europe/Berlin`; left empty, your organisation's time zone from its profile, kept with the connection): runs and last working days use this local time.
9. Leave **Add new employees (only addresses of your proven domains)**, **Suspend people who left, or who are missing from the HR system in two runs** and **Run daily** ticked, or untick what you don't want.
10. Click **Save and check**. The academy signs in to the HR system once with what you entered; the window closes and **Saved and checked.** means it worked. If it fails, the message shows in the window. Secrets are not shown again; leave the field empty to keep the saved one.
11. OrangeHRM only: click **Allow access in OrangeHRM** (see OrangeHRM below).
12. Webhooks (Personio, Frappe HRMS, Factorial, HiBob): click **Webhook address**; a window opens with the address. It has the form `https://api.academy.example.com/v1/hr/hooks/<id>`. Register it in the HR system as described below, enter the secret (for Personio also the **Personio company ID**) under **Signing secret**, and **Save**. The window then says **Signed delivery configured** (else **Signing not configured**); **Disable webhook** removes the secret and turns the webhook away. Webhooks start runs only once the connection is confirmed and runs daily.
13. Click **Preview**, check the list, then click **Confirm and run** within 30 minutes. The badge turns to **Runs daily**; from now on **Run now** runs at once.
14. The runs are listed below the buttons, newest first. Click a run to see what it changed. The list shows ten runs; **Show more** shows the next ones.

Every **Save and check** sets the connection back to **Not confirmed yet**: make a new preview and confirm it again.

### Personio

1. In Personio, open **Settings → Integrations → API credentials** (Personio's API reference also gives the page as `https://<your company>.personio.de/configuration/api/credentials/management`; older guides show Marketplace → Connected integrations → Create custom integration). You need Personio's API access rights.
2. Create credentials with read access to **persons, employments, org units and workplaces** (for persons, Personio names the scope `personio:persons:read`). For evidence back to Personio, add read and write access to documents (see "Evidence back to the HR system").
3. Enter the client ID and secret under **Client ID** and **Client secret**.
4. Custom attributes: after saving, **Load source attributes** lists them with their attribute ID and global ID.

**Webhook (optional).** Personio creates webhooks only through its API: `POST https://api.personio.de/v2/webhooks`, with credentials that have the scope `personio:webhooks:write` (see Personio's webhook reference):

- `url`: the address the academy shows;
- `enabled_events`: `person.created`, `person.updated`, `person.deleted`, `employment.created`, `employment.updated`, `employment.deleted`, `employment.started`, `employment.terminated` (the academy ignores other events);
- `status`: `ENABLED` (Personio's default is disabled);
- `auth_type`: `NONE` is enough; the academy checks Personio's signature, not a token.

Personio answers with the signing secret **once** (`signing.active_secret.value`, 32 to 64 characters). Enter it in the academy with your company ID, which Personio shows on the API credentials page. Personio must get an answer within 3 seconds; the academy answers at once and runs afterwards. When you rotate the secret in Personio, enter the new one here as well; the previous one is still accepted for seven days.

:::caution
The webhook call follows Personio's API reference but has not yet been tried against a real Personio account. The daily run keeps people up to date without it.
:::

### Factorial

1. In Factorial, open **Settings → API Keys** (the help centre shows **Settings → Advanced → API Keys**), click **New API Key**, give it a name and click **Get my API Key**. It needs admin access and gives access to all company data. Factorial's help centre says new keys expire after 24 hours unless you choose otherwise: choose a key that doesn't expire, or replace it in time.
2. Enter it under **API key**. Factorial shows it only once.

The academy reads employees (current and terminated), their teams as department (the most specific team when someone is in several), workplaces as location, and the contract in force today for job title and start.

**Webhook (optional).** Factorial has no screen for webhooks: subscribe through its API, `POST https://api.factorialhr.com/api/2026-10-01/resources/api_public/webhook_subscriptions` with your API key in the header `x-api-key`, once per event:

- `subscription_type`: `employees/employee/create_with_contract`, `employees/employee/update` and `employees/employee/terminate` (and `employees/employee/unterminate` if you take people back);
- `target_url`: the address the academy shows;
- `company_id`: your company's id in Factorial;
- `challenge`: a value of your choice, 16 to 64 characters (letters, digits and `+ / = _ . -`), the same for every subscription.

Enter the same challenge in the academy under **Signing secret**. Factorial sends it back with every call, and the academy accepts only calls that carry it.

### HiBob

1. In Bob, create a **service user** (Bob's API docs point to the Service Users section in Bob, for a Bob admin).
2. Create a **permission group** of its own and add the service user. Under **Edit permissions → People's data → People's fields**, give **View** on the categories with the fields the academy reads: Basic info (id, email, names), Work (title, department, site, reports to, employee id, start date) and the categories with `internal.status` and `internal.terminationDate` (the lifecycle fields; Bob's field list shows each field's category). Bob silently leaves out fields it may not show, so a missing permission shows only as empty fields.
3. Under **People's data → Access data for**, choose everyone and remove the condition "Lifecycle status equals Employed". Otherwise Bob doesn't deliver leavers, and they are only suspended after two runs without them.
4. Enter the service user's ID and token under **Service user ID** and **Token**.

**Webhook (optional).** On Bob's **Webhooks** page (under Settings → Integrations; Bob's API docs don't give the full path), add a v2 webhook with the address the academy shows, for the events `employee.created`, `employee.updated`, `employee.joined` and `employee.left`. Copy the secret Bob shows for it into **Signing secret**. Bob signs every call (header `Bob-Signature`), and the academy checks it.

### Workday

The academy reads one custom report as JSON (Report-as-a-Service) with an Integration System User.

1. **Create Integration System User**: tick **Do Not Allow UI Sessions**, leave **Require New Password at Next Sign In** unticked.
2. **Create Security Group** of the type **Integration System Security Group (Unconstrained)** and add the user.
3. On the group, **Maintain Domain Permissions for Security Group**: under **Domain Security Policies permitting Get access**, add the domains for worker data, organisations and locations, for example *Worker Data: Workers*, *Worker Data: Current Staffing Information*, *Worker Data: Business Title on Worker Profile*, and the one for work email (*Person Data: Work Email* in many tenants). Names vary between tenants; check yours.
4. **Activate Pending Security Policy Changes**.
5. **Create Custom Report** of the type **Advanced**, with a data source that includes terminated workers (for example *All Active and Terminated Workers*). Add the columns and give each its XML alias (the alias column appears once the report is a web service):

   `Employee_ID`, `Email`, `First_Name`, `Last_Name`, `Business_Title`, `Department`, `Location`, `Hire_Date`, `Termination_Date`, `Active`, `Manager_ID` (the manager's Employee_ID).

   Also accepted: `Worker_ID`, `Work_Email`, `Preferred_Name`, `Job_Title`, `Supervisory_Organization`, `Work_Location`, `Original_Hire_Date`, `End_Date` and a few more. Only the id column is required. Without an `Active` column, someone counts as employed until their termination date.
6. On the **Advanced** tab, tick **Enable As Web Service**, save, and share the report with the Integration System User.
7. Copy the report's JSON address (in Workday through the report's related actions, Web Service → View URLs; it contains `/ccx/service/customreport2/`). Enter it under **Address of the report (web service)**, with the user's name and password.

More columns can be mapped by their alias under Source fields.

### SAP SuccessFactors

The academy signs in with OAuth 2.0 and a SAML assertion it signs itself. It doesn't use Basic authentication, which SAP ends for its APIs on 20 November 2026.

1. Create a key pair: an **unencrypted** RSA private key and an X.509 certificate, for example
   ```sh
   openssl req -x509 -newkey rsa:2048 -nodes -keyout academy-sf.key -out academy-sf.crt -days 730 -subj "/CN=academy"
   ```
2. In the Admin Center, open **Manage OAuth2 Client Applications → Register Client Application**: an **Application Name**, an **Application URL** (for example your academy's address), and the certificate under **X.509 Certificate**. If you use **Bind to Users**, include the technical user. Save, open the client with **View** and copy its **API Key**. (SAP can also generate the certificate there; you then need its private key, which SAP doesn't show again.)
3. Give the technical user a permission role with **General User Permission → Company Info Access → User Search** and **Manage User → Employee Export** (or, instead of Employee Export, field permissions under Employee Data), for a target population that covers everyone.
4. In the academy: the **API server** of your data centre (from SAP's list of API servers, for example `https://api55.sapsf.eu`), the **Company ID**, the **Technical user (user ID)**, the **API key of the OAuth client**, and the private key under **Private key (PEM)**.

The academy reads the active and inactive users of the User entity, internal and external.

### Odoo 18 and 19

1. Create a user for the academy (Odoo recommends a dedicated one). Under **Settings → Manage users → the user → Access Rights**, give **Employees: Officer: Manage all employees**, and allow it all companies. In Odoo 19 the contract start, which is the entry date, can be read only with **Employees: Administrator**; with Officer, the entry date stays empty.
2. Signed in as that user, open the preferences: Odoo 18 **Account Security → New API Key**, Odoo 19 **Security → API Keys → Add API Key**. Odoo asks for the password, a name and a validity, then **Generate key**. The key is shown once. Only system administrators can choose a key that never expires; for other users the validity is limited, so create a new key in time and enter it here.
3. In the academy: **Address of your instance**, **Odoo database**, the user's **Login** and the **API key**.

Odoo 19 is read through its JSON-2 API, Odoo 18 through JSON-RPC (which Odoo 19 still serves until its removal in Odoo 22). Archived employees count as having left. Other fields can be taken by their technical name.

### Frappe HRMS

1. Use a user with the role **HR User** or **HR Manager** (read on Employee and Department). **Load source attributes** reads Frappe's field definitions, which Frappe shows only to a **System Manager**; without that role, enter field names by hand.
2. Open the user → **Settings** tab → **API Access** → **Generate Keys**. Copy the API secret from the popup at once.
3. In the academy: **Address of your instance**, **API key** and **API secret**.

Everyone in Employee is read, whatever their status; only the status **Active** counts as employed, and the relieving date is the last day.

**Webhook (optional).** In Frappe, open the **Webhook** list (Integrations → Webhook) and create two webhooks, one with **Doc Event** `after_insert` and one with `on_update`, each with:

- **DocType** Employee, **Request URL** the address the academy shows, **Request Method** POST, **Request Structure** JSON;
- **Enable Security** ticked, and the same **Webhook Secret** in both (16 to 64 characters: letters, digits and `+ / = _ . -`).

Enter that secret in the academy under **Signing secret**.

### OrangeHRM 5

OrangeHRM grants API access only after a person agrees once in OrangeHRM.

1. In OrangeHRM, open **Admin → Configuration → Register OAuth Client → Add**: a **Name**; under **Redirect URI** the address `https://<your academy's API address>/v1/hr/oauth/callback` (for example `https://api.academy.example.com/v1/hr/oauth/callback`; the academy shows the exact one after saving); **Enable Client** on; **Confidential Client** ticked (possible only now). Save, and copy the **Client ID** and the **Client Secret**, which OrangeHRM shows only once.
2. In the academy, enter the **Address of your instance**, the client ID and the secret, and **Save and check**. A box shows the redirect address: it must be exactly the one in OrangeHRM.
3. Click **Allow access in OrangeHRM**, sign in to OrangeHRM as an Admin who may see all employees, current and past, and agree. Back in the academy: **Access to OrangeHRM allowed. Now create a preview.**

The access works with the rights of the person who agreed. If OrangeHRM's own pages open under `…/web/index.php/…`, enter the address including `/web/index.php`. Entering a new client ID or secret later means allowing access again.

### Horilla

Use an account that may view all employees and their work information (the permissions *view employee* and *view employee work information*, or a superuser). Enter the **Address of your instance**, its **User name** and **Password**. Horilla lists active employees only: someone archived there is suspended after two runs without them.

### CSV file

Choose **CSV file (HTTPS or SFTP)**.

1. Export a file with a header row. The academy reads these column names (case doesn't matter; **Download sample file** gives them): `email`, `firstName`, `lastName`, `name`, `jobTitle`, `department`, `location`, `employeeNumber`, `entryDate`, `endDate`, `status`, `managerEmail`, `managerId`. Choose other columns per field under Source fields.
2. The id is the email or the employee number, as chosen under **Find people by**. Dates as `2025-03-31` or `31.03.2025`. Status values such as active / inactive, aktiv / inaktiv, 1 / 0, yes / no, left, terminated; without a status column, someone is employed until their end date. Up to 20 MB and 100,000 rows.
3. **Fetched over** HTTPS: the **Address of the file** and the **Sign-in** (none, user name and password, or a token). Or SFTP: **SFTP server**, **Port**, **Path of the file**, the user name, and a password or a **Private key (instead of a password)** (with a passphrase, enter it as the password).
4. **Encoding** UTF-8 or Windows-1252; **Separator** detected or chosen.
5. SFTP: at the first **Save and check**, the academy shows the server's host key. Compare it with the one your server's administrator gives you, then click **Trust this key and save**. If the key ever changes, runs stop until you trust the new one.

### DATEV Lohn und Gehalt / LODAS

Choose **DATEV Lohn und Gehalt / LODAS (export file)**: a CSV file as above, with Windows-1252 and the semicolon preset.

1. Have the personnel master data exported as a text/CSV file with a header row, for example from an evaluation in DATEV's Daten-Analyse-System, by whoever runs your payroll. DATEV's own help for this export isn't public, and what is available depends on your DATEV products.
2. These German column names are recognised (spaces, case and umlauts don't matter): Personalnummer, Vorname, Familienname or Name (the surname), E-Mail (also E-Mail Mitarbeiter), Tätigkeit, Abteilung, Betriebsstätte, Eintrittsdatum, Austrittsdatum, E-Mail Vorgesetzter or Personalnummer Vorgesetzter. **Download sample file** gives the main ones.
3. If the export lacks an email address for some people, find people by employee number (choose Personalnummer as its source).
4. If DATEV runs only inside your network or at your tax adviser, use the local connector `academy.people-csv` with the layout `datev`.

### Other HR API

Choose **Other HR API (REST, JSON)** and describe the API:

- **Address of the list of people** (https, with any fixed query parameters);
- **Sign-in**: none, **API key in a header** (with its **Header name**), **Bearer token**, **User name and password**, or **OAuth 2.0 client credentials** (with **Token address** and **Scope (optional)**);
- **Path of the list in the answer** (empty when the answer itself is the list) and **Path of the person's id**;
- **Pages**: all in one answer, page number, offset, cursor, or the address of the next page, with the page size and the **First page** (0 or 1, as the API counts). For a cursor, **Path of the next cursor** in the answer. Next pages must stay on the same server.

Then give each field's JSON path under Source fields (for example `work.email`); **Load source attributes** lists the paths of the first person. Status values such as active, onboarding or leave count as employed; inactive, left, terminated or former as gone.

### Local connector

For sources the internet can't reach: a local DATEV, Active Directory or LDAP, an HR database.

1. Choose **Local connector (behind your firewall)**. Under **Connector**, take `academy.people-ldap` (Active Directory or LDAP), `academy.people-csv` (an export file on a local server) or the id of your own connector, and click **Create connector**.
   For `academy.people-ldap` the directory's address starts with `ldaps://`: plain `ldap://` is refused. The connection uses TLS 1.3, so a domain controller must offer TLS 1.3 for LDAPS. Windows Server 2019 and older don't.
2. Copy the two values shown once, `PORTAL_URL` and `CONNECTOR_TOKEN`, to where the connector runs, and start it (the connector documentation, "Local HR connectors", gives the settings per connector). Its badge turns to **Connected**.
3. Click **Save and check**. The connector reads the source with its own credentials, which never leave it. Knowledge sources need not be switched on.

### Last step: preview and confirm

1. Click **Preview**. The run appears in the list; click it to see each person and what would happen.
2. Look especially at **Suspended**, **Error** and **Skipped**.
3. Click **Confirm and run** and confirm. People are added, changed and suspended as listed.

:::tip
- If your directory (Microsoft Entra ID or another SCIM source) is already fed from Workday or SuccessFactors, you can keep people coming through Entra or SCIM instead of connecting the HR system here.
- To try a system first, the platform's repository has setup notes under deploy/hr-sandboxes.
- **Disconnect** stops the sync. People and their data stay.
:::

## The run log

Each line is one run: **Preview** or **Run** (green when it succeeded, amber when it failed), when it started and how (**daily**, **by hand** or **webhook**), then the counts, for example *120 people · 2 new · 5 changed · 1 suspended · 0 errors*, or why it failed. Click a run to see the people it touched. People without changes aren't listed; **No changes.** means nobody.

| Entry | Meaning |
|---|---|
| **New** | The person was added (in a preview: would be). The fields after it are those the HR system delivered. |
| **Changed** | Fields the HR system leads were updated; the changed ones are listed. |
| **Suspended** | The person left (inactive, or their last day has passed), or was missing from two runs in a row. They are signed out. |
| **Reactivated** | Someone the sync had suspended is employed again. People suspended by hand are never reactivated. |
| **Skipped** | Nothing was done, for the reason in brackets. |
| **Error** | This person could not be taken over; the others were. |

The reasons:

| Reason | What it means and what to do |
|---|---|
| **(left)** | Someone who left and has no account here; nothing to do. |
| **(not here; adding is off)** | Not in the academy, and **Add new employees** is off. |
| **(no email address)** | The HR system has no valid email for them, so no account can be made; with email led by the HR system, the person shows as an error. Add the email in the HR system. |
| **(domain not proven)** | The address isn't on a proven domain of your company sign-in. Prove the domain under Manage → Sign-in, or invite the person. |
| **(employee number missing)** / **(employee number matches several people)** | You find people by employee number, and this person has none, or several people here have it. Correct the numbers. |
| **(manager not found)** | The manager isn't among the people of this run, or wasn't added. The other fields are still taken over. |
| **(manager not valid)** / **(reporting line would be circular)** | The manager isn't an active person here, or the line would loop. Correct it in the HR system. |
| **(missing from the HR system)** | A linked person wasn't delivered. The first time this is only counted; the second run in a row suspends them. |
| **The person needs an internal account in this organisation.** | Names or email can't be led for this account, for example an external person. |
| **This email is already used by another account in the organisation.** | The new email from the HR system belongs to someone else here. |

A run line saying **some people could not be taken over; see the list** succeeded, with errors for single people. **{n} erased source identities were excluded from this run.** counts people whose data was erased here; they are never brought back.

When a run fails, nothing of it is applied, and administrators get an email, "HR synchronisation needs attention", at most once a day until a run succeeds.

## When something goes wrong

**When saving**

- **"The provider didn't accept this API key. Copy it again from the provider's settings."** The HR system refused the credentials or their rights (an answer 401 or 403). Check the ID and secret, the key's validity, and the rights above. SAP SuccessFactors shows this also when the private key isn't an unencrypted RSA key in PEM form; OrangeHRM when access hasn't been allowed yet.
- **"The provider couldn't be reached or answered with an error. Please try again in a moment. Answer: …"** The answer names the system and what it said, for example *the HR system's address is not reachable from the internet*, or for the local connector *the connector is not connected; start it where your HR source is*.
- **"The HR system's address is not usable: …"** The address must start with `https://`, have no user name or `#`, resolve, and be reachable on the internet, not an internal address. Instances only on your internal network connect through the local connector.
- **"Choose a valid time zone, such as Europe/Berlin."**
- **"Some details are missing or not valid. Please check the form."** For example no credentials for a new system, no database or company ID, or (SuccessFactors) no private key.
- **"Confirm the SFTP server's host key."** / **"The SFTP server's host key changed. Check it before trusting the new one."** See CSV file, step 5. A changed key can mean the server was replaced, or that someone is in between: trust it only once its administrator confirms it.
- **"The HR connection or people changed. Create and confirm a new preview."** Someone else saved the connection meanwhile: reload the page.
- **"The HR connection's connector was removed. Create a new one."** / **"This connector delivers no people."** The connector was deleted, or its type delivers no people (a knowledge connector).
- **"OrangeHRM did not allow access. Check the client, the redirect address and try again."** The redirect URI in OrangeHRM must be exactly the one shown, the client enabled, and the approval not cancelled.

**When previewing or running**

- **"Confirm a preview with a run by hand first."** Make a preview and click **Confirm and run**.
- **"The HR connection or people changed. Create and confirm a new preview."** More than 30 minutes passed, or the settings, the people here or your proven domains changed since the preview.
- **"An HR run is going on right now. Try again in a moment."**
- **"This run expired. Start a new run."** A run took too long or was interrupted; nothing of it was applied.
- **"The HR system returned incomplete or ambiguous data. No changes were applied."** The same id, email or employee number came twice, or fewer than half of the people known from earlier runs were delivered. This protects against suspending everyone after a partial answer. Check the HR system and the rights of the API user, then run again.
- **"The provider couldn't be reached … Answer: … incomplete or inconsistent response; no people were changed"**: the HR system's answer didn't add up (a missing page, a department that doesn't exist, a person without a status). Try again later; if it stays, check the API user's rights.
- **"A configured HR attribute is missing, ambiguous or has an invalid value. Check the field mapping and preview again."** A source field you chose doesn't exist or isn't a single value, a value has an invalid date, address or a text that is too long, or a custom status isn't ACTIVE or INACTIVE.
- **"The file can't be read: …"** The file is empty, has two columns with the same name, ends inside quotes, lacks the id column (DATEV: E-Mail or Personalnummer), or a row has no id.
- **"The file is too large: …"** More than 20 MB or 100,000 rows.
- **"The API's answer doesn't fit the description: …"** Other HR API: no list at the path given, or a person without an id at the id path.

**Webhooks**

- **"This HR system sends no webhooks; the daily run keeps people up to date."** Only Personio, Frappe HRMS, Factorial and HiBob have webhooks here.
- **Set up signed Personio delivery to restore immediate updates. The daily synchronisation continues.** Enter the company ID and signing secret again.
- Calls that aren't signed with the secret entered here are refused. If **last received** doesn't change after an edit in the HR system, compare the address and the secret on both sides (for Frappe also the request structure JSON). **Changes waiting for synchronisation** means a run is queued; it starts within a minute once the connection is confirmed and runs daily.
