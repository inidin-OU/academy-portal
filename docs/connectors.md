# Connecting knowledge sources

Organisations bring their internal documents into Academy through **connectors**: small programs, each made for one kind of source, that read the source and send what the portal needs. The portal keeps only what it derives (passages, summary, categories, where the original is), never the originals (ADR 0016).

Platform administrators **allow** knowledge sources per organisation and set its **limits** (**Admin console → Organisations**, column *Knowledge sources*: documents, storage, files read per day; empty means the server's default). The organisation's administrators then **switch them on** themselves under **Manage → Knowledge sources**, where they also see what they hold against the limits, and work there. Documents beyond a limit wait, marked, and are taken on a later sync once there is room (ADR 0022).

## Where a connector runs

| | At your organisation | Run by the portal |
|---|---|---|
| For | Sources the portal can't reach: file servers, an internal Confluence | Cloud sources: SharePoint/OneDrive, Google Drive, Confluence Cloud, S3 |
| Credentials | Stay with the connector (environment or `connector.json`); the portal only learns whether they are set | Sealed with your organisation's key in the portal |
| Network | Only outbound to the portal (HTTPS and one WebSocket); no inbound ports | The portal's servers |
| Files | With a document reader (Docling) next to the connector, only text leaves your network | Read on the portal's server, then dropped |

## Adding a connector

1. **Manage → Knowledge sources → Connectors → Add connector**: pick the kind and where it runs.
2. **At your organisation:** the portal shows a token once. Start the connector with it (below). It connects, describes itself and shows as *online*.
   **Run by the portal:** fill in the form (the credentials too) and save; the portal tests them.
3. **Sources:** add one or more per connector: a folder, a document library, a bucket and prefix. Path fields can be picked live through the connector. Choose:
   - **Content policy:** *files allowed* (the portal reads PDFs and Office files itself) or *Markdown only* (files are read next to the connector; nothing but text leaves).
   - **Audience:** the whole organisation or chosen classes.
   - **Interval:** how often the source is synced (default every 6 hours); *Sync now* anytime.
4. Documents are read and analysed. Documents about people are left out, and the people the others name are removed from them: a name finder on the portal's own server reads every passage, the organisation's model short documents and special categories as well (ADR 0466, ADR 0470, ADR 0491); confidential documents, and those with permissions of their own that the connector can't report, wait under **Review**. Then confirm the proposed **topics**: they become the organisation's skills.

## Large files

- **Sizes:** up to 10 GB for text and CSV, 2 GB for Office files and PDFs (5,000 pages), as the platform sets them (**Admin console → Settings → Files of knowledge sources**); the organisation's storage limit applies to what is kept, and the document says when it was read in part.
- **Tables** (CSV, TSV, XLSX, ODS) are read by the portal's own reader, also without Docling, row by row, with a profile per sheet; above 20,000 rows a sheet is found by full text only (ADR 0473). PDFs are read 50 pages at a time (ADR 0474).
- **In parts:** a connector built with the SDK writes a file to its own disk as it reads it, with its SHA-256, and sends it in one request up to 32 MB, larger in parts of up to 64 MB: `POST …/documents/{externalId}/content/parts` with `{size, sha256}`, then `PUT …/content/parts?offset=n` for each part, again after a failure; `GET` says where the file stands. Its own token is all it needs; a half upload goes after 24 hours (ADR 0475). Give the connector's host disk space for the largest file it sends.

## Search, contradictions and courses

Released documents can be searched, and courses drafted from them (ADR 0017).

- **Search by meaning:** under **Manage → Integrations → Embeddings**, connect an OpenAI-compatible embeddings service: OpenAI with your key (`text-embedding-3-small` by default), Mistral (`https://api.mistral.ai`, model `mistral-embed`), or your own server, e.g. Ollama (`http://…:11434`, model `nomic-embed-text`). The portal checks it and shows the vectors' dimension. Passages are then embedded in the background; changing the model embeds them all again. Without embeddings, or where the server has no pgvector, search uses words only.
- **Search:** in **Knowledge sources → Documents**, and for trainers in the course wizard; hits show the passage, its document and whether words, meaning or both matched.
- **Near-duplicates and contradictions:** documents that are almost the same text are marked in their details. Similar documents on the same topic are compared for contradictions; they appear under **Review → Contradictions** and as a count on the knowledge map. Fix the documents at their source, then mark the contradiction as resolved.
- **Courses from knowledge:** trainers open **Courses → Course from company knowledge**, choose confirmed topics or search for documents, and set the audience, level, length, language and quizzes. The draft is written in the background (outline, then lesson by lesson); each lesson cites its sources and lists them at the end. Drafts are marked as made by AI; the editor shows every lesson's sources and whether they changed since. Review and correct the draft, then publish it. Drafting uses the organisation's AI budget.
- **Keeping courses current** (ADR 0019): when a source of a drafted course changes or disappears, its lessons are marked in the editor and the course list (*Sources changed*), and the course's author (and the teachers of classes it is assigned to) get an email, at most once a day. Per lesson: **Redraft** writes it again from the current sources as a draft to compare and **apply** or **dismiss**; or edit the lesson yourself and **confirm it as current**. Either closes the warning.

## Permissions and access areas

Who may read a document in its source decides who finds it in the portal (ADR 0020). Connectors that can tell report each document's readers (people, groups, everyone) and labels; a person sees a document when they are in the source's audience, among its readers and cleared for its restricting labels. Where a connector can't tell (S3, or permissions turned off), only the source's audience applies.

- **Who people are in the sources:** their address and domain, the groups behind their synced teams, and, through the company sign-in, their Microsoft Entra groups (with the Windows SIDs of groups synced from Active Directory) or Google groups. The sign-in's app registration needs `GroupMember.Read.All` and `User.Read.All` ([company sign-in](org-sign-in.md)); for Google, the scopes of the directory sync. Refreshed daily; **Access areas → Read everyone's groups again** does it now.
- **Access areas** (Knowledge sources → Access areas): the groups and labels your sources name, with how many documents each. Mark the labels that **restrict reading** (e.g. *Confidential – HR*); the others are only shown. Give groups the portal can't place itself (SharePoint site groups, Confluence groups, AD groups of a file server without Entra) and restricting labels to **teams**: their members count as in the group or cleared for the label. Check what any person sees, and why.
- **Trainers** see what they may read themselves. Give a trainer **all knowledge**, or chosen groups and labels (e.g. IT, HR, Marketing), under Access areas → Trainers. Administrators see everything.
- **Courses from knowledge** may be taken only by people who may read all of their sources. The wizard shows before drafting who that would be, the editor shows it for the course. Enrolling someone else, assigning a class or making the course required for a team with such people is **refused**, naming them; so is opening it to the whole organisation or the catalog unless everyone may read the sources. Whoever loses a permission later no longer sees the course.

## Asking the company's knowledge

With knowledge sources on, the AI companion has a second tab, **Company knowledge**: it answers from the documents the person may read, citing them with links to the originals. Trainers, mentors and administrators can always use it; students and mentees when *Let students and mentees ask about the company's knowledge* is on under **AI for learners** in the administration (off by default).

## Searching the sources live

**Knowledge sources → Documents → Search the sources live** searches what the sources hold right now, through their connectors, and shows for each hit whether the portal has it yet; **Sync now** fetches what is missing. As it runs with the connector's access, not the person's, only administrators can use it, and each search is recorded in the audit log. File servers search file names, the others the content.

## Running a connector at your organisation

Every connector reads:

| Variable | |
|---|---|
| `PORTAL_URL` | The portal's API address, e.g. `https://api.academy.example.com` |
| `CONNECTOR_TOKEN` | Shown when the connector was added (renew it in the portal if lost) |
| `CONNECTOR_<SETTING>` | Its local settings, e.g. `CONNECTOR_ROOT`, `CONNECTOR_CLIENT_SECRET` (or a `connector.json` with `{"settings": {…}}`, path in `CONNECTOR_CONFIG`) |
| `DOCLING_URL`, `DOCLING_API_KEY` | Optional: a [docling-serve](https://github.com/docling-project/docling-serve) next to it, to read files there |

**As a container** (build from the repository root):

```bash
docker build -f connectors/fileshare/Dockerfile -t academy-connector-fileshare .
docker run -d --restart unless-stopped -e PORTAL_URL=https://api.academy.example.com -e CONNECTOR_TOKEN=ck_… -v /mnt/docs:/data:ro academy-connector-fileshare
```

`connectors/fileshare/docker-compose.example.yml` mounts a Windows/SMB share (or NFS) read-only and can add Docling.

**With Node.js 26 or later** (Windows or Linux): `corepack pnpm --filter @academy/connector-fileshare build` makes one file, `connectors/fileshare/dist/main.js`; copy it and run `node main.js` with the variables above. On Windows, run it as a scheduled task "at startup" or as a service with a service wrapper, under an account that may read the share.

## File servers (`academy.fileshare`)

- `CONNECTOR_ROOT`: the shared folder the connector may read, e.g. `\\fileserver\docs` (Windows) or `/data` (a mount). Nothing outside it is read, links out of it aren't followed, and lock, thumbnail and hidden files are skipped.
- **Path for people** (in the portal): how people reach the share, e.g. `\\fileserver\docs`, when the connector sees it under another path. Links to originals start with it.
- Per source: a folder inside the share, include/exclude patterns (`**/*.pdf`, `**/Personnel/**`).
- Run it under an account with **read-only** access to the share.
- **Read permissions** (on by default): reports who may read each file from its NTFS permissions, with `Get-Acl` on Windows or `getcifsacl` (package `cifs-utils`) on a Linux CIFS mount; without either, permissions are unknown. *Everyone*, *Authenticated Users* and *Domain Users* count as everyone. People are matched by their Windows SIDs where Active Directory is synced to Microsoft Entra; otherwise give the groups to teams under Access areas.

## SharePoint and OneDrive (`academy.sharepoint`)

Uses Microsoft Graph with your organisation's own app registration; after the first run only changes are fetched (delta query).

1. **Microsoft Entra → App registrations → New registration** (single tenant). Note the **Directory (tenant) ID** and **Application (client) ID**; under **Certificates & secrets** create a client secret.
2. **API permissions → Microsoft Graph → Application permissions:** `Sites.Selected` (recommended: only sites you grant) and **Grant admin consent**. Grant read access per site, e.g. with PnP PowerShell:
   ```powershell
   Grant-PnPAzureADAppSitePermission -AppId <client id> -DisplayName "Academy" -Site https://contoso.sharepoint.com/sites/Handbook -Permissions Read
   ```
   or with Graph: `POST /sites/{site-id}/permissions` with `{"roles":["read"],"grantedToIdentities":[{"application":{"id":"<client id>","displayName":"Academy"}}]}`.
   If changes aren't listed with `Sites.Selected` in your tenant, use `Files.Read.All` instead (reads all sites and OneDrives).
3. **Optional:** `InformationProtectionPolicy.Read.All` (application) to show the names of sensitivity labels.
   **Optional, change notifications:** with the portal reachable from the internet (`PUBLIC_API_URL`), the connector subscribes to changes of each library, and they are synced within a minute instead of at the next interval. Nothing to set up in Entra.
4. Add the connector: directory ID, client ID and secret (run by the portal: in the form; at your organisation: `CONNECTOR_CLIENT_SECRET`).
5. Per source: the site address (e.g. `https://contoso.sharepoint.com/sites/Handbook`) or, for a OneDrive, the person's sign-in address; then pick the library and folder.

Every document's permissions (Entra users and groups, organisation-wide links, site groups) and sensitivity labels are reported. Site groups (*Owners*, *Members*, *Visitors* …) can't be expanded app-only: give them to teams under Access areas. Documents with permissions that name no one the portal can match are held for review.

## S3 (`academy.s3`)

Amazon S3 or a compatible store (MinIO, Hetzner, IONOS, Wasabi …).

- **Endpoint** (empty for Amazon S3), **region**, **bucket in the path** (on for MinIO and many others).
- A key that may only list and read, e.g. this policy for Amazon S3:
  ```json
  { "Version": "2012-10-17", "Statement": [
    { "Effect": "Allow", "Action": "s3:ListBucket", "Resource": "arn:aws:s3:::docs-bucket" },
    { "Effect": "Allow", "Action": "s3:GetObject", "Resource": "arn:aws:s3:::docs-bucket/*" } ] }
  ```
- Per source: the bucket and a prefix (folder), include/exclude patterns.
- Run by the portal, the endpoint must be a public https address.

## Confluence (`academy.confluence`)

Reads the pages of a space, or of a page and everything below it, from **Confluence Cloud** or **Confluence Data Center/Server** (REST API v1). Pages arrive as Markdown with their headings, lists, tables and code blocks; info and note panels become quotes. Every sync lists the pages with their version numbers, and only changed pages are read again; deleted pages leave the knowledge.

- **Cloud:** the address `https://<site>.atlassian.net/wiki`, the email of an Atlassian account that can read the spaces, and an **API token** of that account (id.atlassian.com → Security → API tokens). The portal can run it.
- **Data Center/Server:** the address people open Confluence at and a **personal access token** of a read-only account. Usually run at your organisation (`CONNECTOR_API_TOKEN`), as Confluence is inside your network.
- Per source: pick a space, or a page in it; include/exclude patterns apply to the page path (`HR Home/Travel/**`).

Read restrictions of a page and the pages above it are reported (people by address, as far as Confluence shows it, and groups by name), and page labels as labels; pages without restrictions are open to the source's audience. Give Confluence groups to teams under Access areas.

## Google Drive (`academy.gdrive`)

Reads folders in My Drive and in shared drives through the Drive API; after the first run only changes are fetched (Changes API). Google Docs arrive as Markdown, Slides as text and Sheets as a table; PDFs, Office files and the like are read by the portal (or next to the connector, with *Markdown only*).

1. **Google Cloud console:** in a project, enable the **Google Drive API**, create a **service account** and a **JSON key** for it.
2. **Google Admin console → Security → Access and data control → API controls → Domain-wide delegation:** add the service account's client ID with the scope `https://www.googleapis.com/auth/drive.readonly`.
3. Choose the account the connector reads as, e.g. a service mailbox `knowledge@…` that is a member (reader is enough) of the shared drives to connect. It sees what that account sees.
4. Add the connector: the account and the JSON key (run by the portal: in the form; at your organisation: `CONNECTOR_SERVICE_ACCOUNT_KEY` with the key's JSON).
5. Per source: pick My Drive or a shared drive and, if you like, a folder; include/exclude patterns apply to the path below it.

Every file's sharing (people and groups by address, the domain, anyone with the link) and its Drive labels are reported; Google groups are matched through the company sign-in with Google.

## Local HR connectors (ADR 0063)

The HR connection (Admin → Integrations → HR system) can read its people from a connector inside your network, for HR sources the internet can't reach: a local DATEV, Active Directory or LDAP, an HR database. Choose *Local connector*, create it there (its token is shown once), start it where the source is, then *Save and check*. Such a connector signs in even while knowledge sources are off, and only for people; it syncs no documents and does not appear among the knowledge connectors.

The portal asks over the channel (`people`); the connector reads its source with its own credentials, which never leave it, and uploads the list (`PUT /v1/connector/people/:requestId`, see [the protocol](connector-api.md)).

**Active Directory / LDAP (`academy.people-ldap`).** Set where it runs: `CONNECTOR_URL` (`ldaps://dc01.example.local:636`), `CONNECTOR_BIND_DN`, `CONNECTOR_BIND_PASSWORD` (a read-only account), `CONNECTOR_BASE_DN`, optionally `CONNECTOR_FILTER` (default: users), `CONNECTOR_ID_ATTRIBUTE` (default `objectGUID`; `entryUUID` for OpenLDAP) and `CONNECTOR_CA_FILE` for an internal certificate authority. It reads mail (or the user principal name), names, title, department, office or locality, employeeID and the manager; a switched-off AD account counts as gone, an account expiry date is the last day. Directories hold no entry date.

```sh
docker build -f connectors/people-ldap/Dockerfile -t academy-connector-people-ldap .
docker run -d --restart unless-stopped -e PORTAL_URL=https://api.academy.example.com -e CONNECTOR_TOKEN=ck_…   -e CONNECTOR_URL=ldaps://dc01.example.local:636 -e CONNECTOR_BIND_DN=svc-academy@example.local -e CONNECTOR_BIND_PASSWORD=…   -e CONNECTOR_BASE_DN="OU=Staff,DC=example,DC=local" academy-connector-people-ldap
```

**A local CSV file (`academy.people-csv`).** `CONNECTOR_FILE` (the export, e.g. a DATEV export on a file server mounted into the container), `CONNECTOR_ID_COLUMN` (`email` or `employeeNumber`) and `CONNECTOR_ENCODING` (`utf-8` or `windows-1252`) and `CONNECTOR_LAYOUT` (`standard` or `datev`). The columns are those of the HR file import: `email`, `firstName`, `lastName`, `name`, `jobTitle`, `department`, `location`, `employeeNumber`, `entryDate`, `endDate`, `status`, `managerEmail`, `managerId`. With `datev`, the German names of a DATEV Lohn und Gehalt or LODAS master-data export count as well (`Personalnummer`, `Vorname`, `Familienname` or `Name` for the surname, `E-Mail`, `Tätigkeit`, `Abteilung`, `Betriebsstätte`, `Eintrittsdatum`, `Austrittsdatum`, …; ADR 0068).

**Your own HR connector:** a manifest with `"capabilities": { "sync": true, "people": true }` and no content types, and a `people(settings, log)` function returning the people (`ConnectorPerson` in the protocol); spread `noDocuments` from the SDK for the rest.

## Your own connectors

Any program that speaks the [connector protocol](connector-api.md) can be connected; with the [SDK](connector-sdk.md) a connector is a manifest and four functions.
