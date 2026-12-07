# Company sign-in: setup for organisation administrators

Your staff sign in to the Academy with their company account and land in your organisation, where they find your internal courses and mentoring. You set this up under **Admin → Sign-in**. You need:

- an administrator of your Microsoft Entra tenant, Google Workspace, OpenID Connect provider or SAML 2.0 identity provider, to register the app (SAML: ADR 0058; the step-by-step setup for every provider is in the [Manage handbook](/en/manage/company-sign-in/));
- someone who can add DNS records for your email domains.

Copy the **Redirect URI** shown on that page first. You need it for the app registration.

## Microsoft Entra ID

1. Open the [Microsoft Entra admin center](https://entra.microsoft.com) and go to **Applications → App registrations → New registration**.
2. Name the app, for example *Academy*. Under **Supported account types**, choose **Accounts in this organizational directory only (single tenant)**.
3. Under **Redirect URI**, choose **Web** and paste the Redirect URI from the Academy. Then press **Register**.
4. On the app's **Overview** page, copy the **Application (client) ID** and the **Directory (tenant) ID**.
5. Create a secret under **Certificates & secrets → Client secrets → New client secret**. Copy its **Value** right away (it is shown only once) and note when it expires.
6. Optional: if people's sign-in name differs from their email address, add the optional claim `email` to the ID token under **Token configuration**. Without it, the Academy uses the sign-in name (UPN).
7. In the Academy, under **Admin → Sign-in → Connect a sign-in**:
   - choose *Microsoft Entra ID*;
   - enter the Directory ID, the client ID and the secret value;
   - enter the expiry date.

## Google Workspace

1. In the [Google Cloud console](https://console.cloud.google.com), choose or create a project of your organisation.
2. Under **APIs & Services → OAuth consent screen**, set the user type to **Internal**. Only accounts of your Workspace can sign in then.
3. Under **Credentials → Create credentials → OAuth client ID**, choose **Web application** and add the Redirect URI from the Academy under **Authorized redirect URIs**.
4. Copy the client ID and the client secret.
5. In the Academy, choose *Google Workspace* and enter both.

## Other providers (Okta, Keycloak, Auth0 and others)

1. Register a web application with the authorization-code flow and add the Redirect URI.
2. Allow the scopes `openid email profile`.
3. In the Academy, choose *OpenID Connect* and enter:
   - the **issuer URL**, the address under which the provider publishes `/.well-known/openid-configuration`;
   - the client ID;
   - the client secret.

## Prove your email domains

Add every domain your staff's addresses use, for example `example.com`. For each one, the Academy shows a TXT record:

| Name | Value |
|---|---|
| `_academy.example.com` | `academy-verify=…` |

Add it at your DNS provider and press **Check**. DNS changes can take a while to arrive. Only addresses in proven domains can sign in. A domain can be proven by one organisation only.

## Test and switch on

1. Press **Test** and sign in with a company account. The Academy shows what your provider sent back. The test creates nothing.
2. Then press **Switch on**.

Staff can now sign in from the sign-in page with **Sign in with your company account**, or through your organisation's link `https://<academy>/login?org=<your-slug>`.

## Settings

- **Staff join on their first sign-in** (on by default): people with an address in a proven domain become members with the roles you choose (default: student). When this is off, only people you invited get in.
- **Company sign-in only** (on by default): people with an address in a proven domain enter your organisation only through the company sign-in, not with a password or an email link. This binds administrators of those domains too (ADR 0432), so it applies only once an administrator can sign in through the connection: sign in once with your own company account, or test the connection with it (otherwise `409 no_administrator_left`). Switching it on signs those people out once, except you.
- **Client secret:** you get an email 30 days before it expires. Replace it under **Replace client ID or secret**. After that, test the connection again and switch it on.

## Teams from Microsoft Entra groups

A team under **Admin → Teams** can follow a group of your Entra directory. Its members then get the team's required trainings and reminders, even before their first sign-in. For that, the same app registration needs to read your directory:

1. In the app registration, open **API permissions → Add a permission → Microsoft Graph → Application permissions**.
2. Add `GroupMember.Read.All` and `User.Read.All`.
3. Press **Grant admin consent**.
4. Optional, so changes apply at the next sign-in rather than the next daily sync: under **Token configuration → Add groups claim**, choose **Security groups** for the ID token.

Then, under **Admin → Teams → Team from a Microsoft Entra group**, search for the group and create the team. The Academy syncs it once a day; **Sync now** does it right away. If the sync fails, for example because a permission is missing, the reason shows on the team.

## Teams from Google Workspace groups

A Google company sign-in can read your Workspace directory, so that teams can follow its groups:

1. In your Google Cloud project, create a **service account** under **IAM & Admin → Service accounts**, and create a **JSON key** for it.
2. In the Google Admin console, open **Security → Access and data control → API controls → Domain-wide delegation** and add the service account's client ID. Use these scopes:
   - `https://www.googleapis.com/auth/admin.directory.group.readonly`
   - `https://www.googleapis.com/auth/admin.directory.group.member.readonly`
3. In the Academy, on the Google sign-in under **Admin → Sign-in → Read the directory**, upload the JSON key. Then enter the email of a Workspace administrator; the directory is read on their behalf.

Then create the team under **Admin → Teams → Team from a directory group**. Google sends no groups at sign-in, so these teams follow the daily sync and **Sync now**.

## Automatic provisioning (SCIM)

Your directory can create, update and suspend people and groups in the Academy:

1. Under **Admin → Sign-in → Automatic provisioning (SCIM)**, copy the tenant URL and create a token. The token is shown only once.
2. In Microsoft Entra, open **Enterprise applications → your app → Provisioning**. Set the mode to **Automatic**, then enter the tenant URL and the token as the secret token. Test the connection, choose the users and groups, and start provisioning.

Only addresses in your proven domains are accepted. Deactivating a person in the directory suspends them in the Academy: they can't sign in to your organisation, and their open required trainings drop. Activating them again brings everything back. Groups become teams. Accounts the directory provides count as company accounts: only your administrators delete them.

### Employment data and managers

SCIM also accepts `title` and the enterprise User extension (`urn:ietf:params:scim:schemas:extension:enterprise:2.0:User`) fields `department`, `employeeNumber` and `manager.value`. Provision the manager first; `manager.value` is the manager's Academy SCIM user ID, not an email or Entra object ID. PATCH removes a field with `op: remove`; PUT clears omitted supported SCIM employment fields.

Entra group sync imports job title, department, office location and employee ID. It resolves managers through identities from the same company sign-in after creating the group's people. If a manager is unknown, sync that manager's group, then retry the employee's team. The team shows unresolved references as a sync warning. Missing properties leave existing values intact; explicitly empty properties clear them. Entry date can be maintained manually or by CSV. Google group sync does not import employment data.

Under **Admin → People**, administrators can edit these fields or preview a CSV update. Import matches existing people by email; `managerEmail` identifies an active internal person. Omitted columns preserve values, empty cells clear them. Invalid rows prevent the entire import. The displayed source is the last employment update source, not ownership of individual fields; a later directory update can replace manually edited values it supplies.

Under **Admin → Teams**, assign leaders and deputies. They receive **My team** navigation and can inspect required trainings, view completed certificates and send reminders. A line manager also sees reporting descendants and members of teams those descendants lead. Access follows current assignments immediately. It does not grant administrator or trainer rights. Overdue mandatory rounds escalate after seven days to team leaders/deputies (or the direct manager if no lead is assigned), and after 21 days to the line above those leaders. A weekly Monday digest counts overdue mandatory rounds in the recipient's area.
