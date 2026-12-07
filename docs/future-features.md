# Future features

Academy goes public as a **beta**. This page lists what is not part of it: features decided for later, functions that work but are not yet proven against real third-party accounts, known limits of what is built, and what was decided against. It is the starting point for the timeline after the beta; feedback from the beta decides the order.

Each item names where it was decided or noted. Something built later moves out of this page and into its ADR (index).

- [1. Not yet proven against real systems](#1-not-yet-proven-against-real-systems)
- [2. Planned features by area](#2-planned-features-by-area)
- [3. Known limits of what is built](#3-known-limits-of-what-is-built)
- [4. Decided against](#4-decided-against)

## 1. Not yet proven against real systems

These functions are built and tested in CI against stand-ins that follow the vendors' documentation. They still need a run against a real account, tenant or instance; the role test scenarios of the beta cover them.

| Function | Needs | Source |
|---|---|---|
| Personio as the source of people, signed webhooks | A Personio account | ADR 0039, ADR 0044, ADR 0047 |
| OrangeHRM, Odoo, Horilla, Frappe HRMS | One instance of each | ADR 0060 |
| Factorial and HiBob | Accounts at both | ADR 0064 |
| DATEV master-data export | An export from DATEV Lohn und Gehalt or LODAS | ADR 0068 |
| Workday and SAP SuccessFactors | Tenants of both | ADR 0070 |
| Training evidence written back to HR systems | The accounts above | ADR 0074 |
| Microsoft Teams app, calendar entries, knowledge bot in Teams | A Microsoft 365 test tenant with an Azure bot | ADR 0072, ADR 0091, ADR 0090 |
| Slack app and knowledge bot in Slack | A registered Slack app in a workspace | ADR 0065, ADR 0090 |
| Company sign-in with SAML 2.0 and Entra ID end to end | A real identity provider | ADR 0058, ADR 0014 |
| n8n node, including the onboarding example | A self-hosted n8n; the package on npm | ADR 0067, [automation](integrations/automation.md) |
| SCORM 1.2 in production | The DNS entry of the content host | ADR 0041 |
| LiveAvatar presenter, `repeat` in full mode | A LiveAvatar account | ADR 0170 |
| Presentation as an avatar video: Synthesia against HeyGen | Comparison runs with both | ADR 0171 |
| Lab languages under gVisor in CI | A CI runner with gVisor (they run on the server only) | ADR 0102 |

## 2. Planned features by area

### Learning

- **Exams:** question pools by skill or difficulty, partial credit; deadlines per submission, anonymous grading, peer review. ADR 0050, ADR 0051
- **Course versions:** compare two versions side by side; restore an old version as a draft. ADR 0040
- **Programmes:** programmes inside programmes; due dates per programme block. ADR 0042
- **Certificates:** scripts beyond Latin, Greek and Cyrillic (Arabic, CJK); logos, background pictures, several pages, signatures. ADR 0055
- **Policies:** signatures, confirmation without an account, a policy library apart from courses. ADR 0054
- **Course evaluations:** paging for very large courses, scheduled reminder emails. ADR 0056
- **Training results:** weighting single items differently. ADR 0078
- **Learning standards:** LTI Names and Roles (roster sync), deep linking and free grade columns for incoming tools, H5P editor and Content Hub, xAPI profiles and attachments, importing historical xAPI. ADR 0071, [learning standards](learning-standards.md)
- **SCORM:** a host per package for full isolation. ADR 0041
- **Adaptivity:** placement by item response theory (CAT/IRT) instead of pruned probing; a deep knowledge-tracing model next to the fitted BKT. ADR 0005, ADR 0007
- **Analytics:** k-anonymity thresholds on aggregate charts. ADR 0005
- **Video:** search in transcripts by meaning (today full text); DRM. ADR 0002
- **Pro for learners:** search in one's own documents by meaning; further Pro functions (portfolio, learning groups, exam trainer), order after the beta. ADR 0100

### Live sessions

- **Large audiences:** low-latency HLS fan-out for 10,000+ viewers next to the media server. ADR 0003
- **Recording on the server** (LiveKit egress); today the host's browser records. ADR 0011
- **Calendars:** Google Calendar entries through its API; Teams meeting links for sessions. ADR 0091
- **Presentations in live sessions:** click steps of slides reach the participants. ADR 0108

### AI, course factory and companion

- **Course factory at scale:** one run over many topics at once (the top 50/100), with imports and costs optimised across the run. The checks of each block became cheaper (ADR 0414); checking claims in batches across blocks is open. The old factory's runs are gone (ADR 0253). ADR 0242
- **Regulated fields:** a translation check, and official versions of national law. ADR 0163
- **AI mentor 1:1 (K4):** tool calling and hand-over to a person; step K4 of the Pro course studio. Role play exists in language courses only, through the conversation partner (ADR 0204). ADR 0147
- **Media for Pro (K5):** platform accounts at HeyGen, Synthesia and LiveAvatar, voice for the mentor; add-ons (speaker, videos, live avatar) for companion courses. ADR 0148
- **Avatars:** green screen with WebGL keying (A3); the course factory making clips per slide (A5). ADR 0170, ADR 0171
- **Canvas assistant, stage 2:** an agent with tools that reads pictures and PDFs and searches the web; web search for the slide assistant. ADR 0119, ADR 0120
- **Voice moods per task**, set by administrators. ADR 0118
- **More knowledge APIs:** 19 further sources are listed as planned (among them Wikidata, Crossref, Riigi Teataja, NVD, arXiv, Légifrance; `status: "planned"` in `apps/api/src/commons/apis.ts`). ADR 0168
- **Mentor quality:** an offline evaluation set (golden questions, citation rate ≥ 95 %). ADR 0004
- **Companion:** memory at account level across organisations; pseudonyms and no storage at the organisation's AI provider; course search and radar by meaning in an organisation's own embeddings; the radar re-comparing changed course summaries; editing the topic map on platform pages. ADR 0138, ADR 0139, ADR 0142, ADR 0144, ADR 0145
- **Managed AI mode for organisations:** the platform operates the AI on an organisation's behalf (nine product requirements, not started; today every organisation brings its own key, ADR 0109).

### Creative Space and community

- **Office files** edited in the browser (Collabora or OnlyOffice). ADR 0099
- **Diagrams:** PNG and PDF export of Mermaid diagrams on the server. ADR 0079
- **Material kits:** a fulfilment provider (stage 2). ADR 0086
- **Board:** posts pushed through the realtime hub once polling is outgrown; a shared area between an organisation's people and platform learners (needs a decision). ADR 0082, ADR 0105
- **Image and design tools:** Filerobot and Penpot as integrations. [Creative integrations](creative-integrations-evaluation.md)

### Code lab

- **A sandbox server of its own**, so that free learners can run code there. The software is built: free learners' runs go only to remote lab nodes of the shared pool, never to the platform's own server (ADR 0213, ADR 0215). Open: such a node has to run. ADR 0102
- **More languages** beyond the base images of today (PHP, Python, Node, Go, Java, PowerShell, GnuCOBOL). ADR 0183

### Slides and presentations

- **Tables:** rich text inside cells, inserting rows and columns in the middle. ADR 0121

### Organisation knowledge

- **Processors** for code; a Windows installer for connectors; a public catalogue of third-party connectors. ADR 0016, [connector protocol](connector-api.md)
- **Change notifications** from Google Drive and Confluence. ADR 0019
- **Permissions:** SharePoint site groups expanded into members, permissions per passage, live search with each person's own permissions. ADR 0020
- **Scale:** an approximate-nearest-neighbour index for organisation vectors; limits on vectors per model and on connectors per organisation; metering of delivery traffic and processed pages. ADR 0017, ADR 0022, ADR 0098

### HR systems and integrations

- **HR sources:** webhooks for OrangeHRM, Odoo and Horilla, writing back to them; XLSX, fixed-width, pushed and encrypted files; XML/SOAP, signed requests and several requests per person for REST sources; DATEV's own interfaces (Lohnaustauschdatenservice, I7b) and SQL database connectors; marketplace OAuth apps for Factorial and HiBob, HiBob custom tables; SuccessFactors' exact last day. ADR 0060, ADR 0061, ADR 0062, ADR 0063, ADR 0064, ADR 0068, ADR 0070
- **Evidence back:** SuccessFactors Learning and Workday Learning. ADR 0074
- **Slack:** slash commands and interactive replies; an organisation's own Slack app. ADR 0065
- **Teams:** the whole academy inside a Teams tab. ADR 0072
- **Knowledge bot:** answers in channels, attachments and adaptive cards, tools for MCP and Copilot. ADR 0090
- **Marketplaces:** Teams Store, Slack directory, Personio marketplace, Microsoft Viva Learning.
- **Automation:** own apps for Zapier, Make and Power Automate (Zapier first has to review the API); withdrawing enrolments and changing identity fields through the API; a required training for one person without a team. [Automation](integrations/automation.md), ADR 0067
- **Reports and rules:** configurable digest schedules and notification preferences (today there is one switch, for the email about graded work, ADR 0425); historical as-of views, charts, custom fields and reports across organisations; rule conditions on teams or roles, removing actions. ADR 0029, ADR 0030, ADR 0052, ADR 0053
- **Course offers:** trials, seats, upgrades and downgrades, invoices for bundles, sequencing in programmes. Vouchers on offers are built (ADR 0223). ADR 0065

### Sign-in and security

- **Company sign-in:** certificates instead of client secrets for OIDC and Entra; re-checking domain proofs over time; Google teams synced at each sign-in; SCIM bulk, sorting and more filters; SAML IdP-initiated sign-in, POST requests, artifact binding and single logout. ADR 0014, ADR 0021, ADR 0058
- **Two-step sign-in required for a whole organisation**, not only for administrators. ADR 0012, ADR 0021
- **Audit chain heads** in write-once storage (S3 Object Lock). ADR 0007
- **Proctoring for exams.** [HLD](HLD.md)
- **Cross-region "My learning"** for people in several cells. ADR 0013

### Platform

- **Metrics:** the fleet agent's exporter gives the numbers of the API, the database, the queues, the lab nodes and the AI connections in the Prometheus format, and it checks that the web app answers (ADR 0396). Open: a health endpoint of the connector host, history and charts next to the server status, and the object store's numbers (there is no object store yet). ADR 0024
- **Group conversations** from the platform team. ADR 0027
- **Own mail server:** DKIM signing, SMTP AUTH for other programs, answering messages by email; a durable outbox for webhook alerts. ADR 0030, ADR 0038
- **Payments:** past payments without reading the history from Stripe first; refunds of companion courses that Stripe refused, without manual work. ADR 0148, ADR 0152
- **Storage:** an S3 object store and a CDN for media (today the server's disk). ADR 0002
- **EU obligations still to build:** incident detection, accessibility tests in CI and an accessibility statement.

## 3. Known limits of what is built

- Files over about 4 MB, live recordings and joining audio or video are not available through MCP; the portal does them. ADR 0175
- Two people saving the same diagram at once: the last save wins. Sticky notes on canvases are last-writer-wins as well. ADR 0106, ADR 0006
- Timed quiz attempts cannot be answered offline. ADR 0050
- Line-by-line reveal does not work for old Markdown texts on slides. ADR 0113
- People that the HR sync did not link are not reported back to the HR system. ADR 0074
- Retention holds do not stop the erasure of a person, the deletion of an organisation or the destruction of its keys. ADR 0057
- Class tasks in the code lab do not count toward course completion (by design). ADR 0104
- Reports and digests go out on fixed days (Monday, the first of the month): reports at 08:00 for each recipient in their zone, digests on the organisation's Monday from 08:00 in its zone (ADR 0535). ADR 0030
- The PostgreSQL driver carries a patch until the fix is released upstream. ADR 0007

## 4. Decided against

- **SCORM 2004** sequencing and offline SCORM. ADR 0041, ADR 0071
- **Blocking people across organisations.** ADR 0028
- **Approving a course run's budget from automation tools:** a person approves it in the portal. [Automation](integrations/automation.md)
- **The target architecture of the first design** (Kafka, Temporal, Kubernetes, ClickHouse, OpenSearch, a GraphQL layer, microservices): the platform runs on PostgreSQL, Redis streams and one server with systemd and nginx, as the ADRs decided step by step. ADR 0001, [HLD](HLD.md)
