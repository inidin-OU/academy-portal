# The console's settings

Every setting the console's API reads from its environment (`apps/api/src/config.ts`), with its default.
On a server they are in the console's own environment file; `deploy/db/setup.sh` writes the database
connections, `sudo ./install.sh --portal-settings` copies the values listed under *From the portal* from the portal's
settings, and the shared keys are files of their own (*The shared keys*, below). `apps/api/test/config-doc.test.ts` fails when a setting is missing here.

Runtime settings that the team changes in the console's pages (prices, AI set-up, mail, maintenance
and the like) are not here: they are kept in the database and read live; the ones that were the portal's
environment are listed below.

`COMPANY_TIME_ZONE` controls the operator's accounting dates and defaults to `UTC`. It is read by `apps/api/src/time/zones.ts`, separately from the settings schema. The installer asks for `PLATFORM_TIME_ZONE`, which controls operational schedules; it does not ask for the accounting zone. Set the same IANA `COMPANY_TIME_ZONE` explicitly in both API environments before issuing documents. For native services edit `/etc/Academy-api.env` and `/etc/academy/admin/admin.env`, then restart both APIs. For Docker edit the portal's `deploy/docker/api.env` and the console's `docker/admin.env`, then recreate both API containers.

## Settings that were the portal's environment

The operator's settings below were variables of the portal's settings file. Now
they are kept in the database, changed in the console's pages, and the portal no longer
reads the variables: it lays the console's values over built-in defaults (the console's defaults), read
every minute. `sudo ./install.sh --portal-settings` (`deploy/update.sh portal-settings`) runs
`settings-import-cli`, which takes the portal's former values over once: each with `on conflict do
nothing`, so a value saved in the console is never overwritten, and the operator's columns only where
empty. It prints what it took, what the console had already and what it couldn't take. Lines left in the
portal's file are named by the portal's update, to be removed after a check here.

| The console's page | Kept in | The portal's former variables |
|---|---|---|
| Settings → Course factory → Source agent | `platform_settings` `sourceAgent` | `KIT_VERIFY_MONTHLY_EUR`, `KIT_SCOUT_MONTHLY_EUR` |
| Settings → Defaults → Organisations' default limits | `organisationDefaults` | `AI_DAILY_TOKEN_BUDGET`, `AI_USER_RPM`, `KNOWLEDGE_DEFAULT_MAX_*` |
| Settings → Defaults → Lab policy | `labPolicy` | `LAB_EXTERNAL_LEARNERS`, `LAB_DAILY_RUNS_PER_USER`, `LAB_MAX_ACTIVE_PER_USER` |
| Settings → Defaults → Public catalogue | `publicCatalogOrg` | `PUBLIC_CATALOG_ORG` |
| Operator → Company | `platform_operator` `contact_email`, `security_contact`, `source_code_url` | `CONTACT_EMAIL`, `SECURITY_CONTACT`, `SOURCE_CODE_URL` |
| Settings → Sign-up and sign-in → Sign-in apps | `platform_oauth_apps` (secret sealed) | `OAUTH_GOOGLE_*`, `OAUTH_MICROSOFT_*`, `OAUTH_GITHUB_*` |
| AI → providers (a model for speech recognition) | `platform.ai_connections`, `ai_models`, `ai_task_routes` | `ASR_PROVIDER`, `ASR_URL`, `ASR_API_KEY`, `ASR_MODEL` |
| Live → RTC targets | `rtc_targets` (the portal still reads its variables until the first target is saved, ADR 0010) | `LIVEKIT_*`, `TURN_*`, `ICE_SERVERS` |
| Mail | `mail_settings` | `SMTP_URL`, `M365_*`, `MAIL_*` (ADR 0002) |

The portal keeps in its environment what belongs to one server or a deployment: addresses, ports, keys,
worker counts, the lab's runtime, the abuse limits (`INVITE_QUOTA_*`, `SIGNUP_ORGS_PER_*`), and
`OAUTH_ENDPOINTS` (endpoint overrides for sovereign clouds and test doubles).

## The server and the database

| Setting | Default | What it does |
|---|---|---|
| `NODE_ENV` | `development` | `production` on a server: the known development key is refused, secure cookies, the price sync runs by itself. Without it the console starts only on one machine, by the rule the portal has too ([development keys](development-keys.md)). |
| `HOST` | `127.0.0.1` | The address the API listens on. |
| `PORT` | `4100` | The API's port. |
| `LOG_LEVEL` | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace` or `silent`. |
| `DATABASE_URL` | `postgres://academy:academy@localhost:5432/academy` | The console's own role (`academy_admin`): its schema `admin` only. |
| `DATABASE_SSL_CA_FILE` | – | The CA of a database server of its own (the portal's `install.sh --roles db`: `/etc/academy/db-ca.crt`). Both connections check PostgreSQL's certificate against it, whatever `sslmode` the URLs say. Only the database client trusts it, never other connections. |
| `PLATFORM_TIME_ZONE` | `Europe/Paris` | The platform's time zone, an IANA name, the same as the portal's (the portal's ADR 0535 and its `docs/time-zones.md`). The console sets it itself for Node and both database connections, whatever the server says, and refuses to start when one of them counts in another zone; the server status shows all of them. `install.sh` asks for it (by default the portal's on the same machine). Abbreviations such as `CET` and offsets are refused. |
| `HOST_PROBES` | – | The servers whose host probe the console reads every five minutes (ADR 0001): `roles@address` separated by spaces, roles separated by commas, e.g. `portal,admin@192.0.2.10 db@192.0.2.20`. `deploy/update.sh` writes it from `/etc/academy/roles.env`. Lab nodes with an address in `lab_nodes` are read as well. |
| `HOST_PROBE_CERT_FILE` | – | The console's probe client certificate (`deploy/update.sh`: `/etc/academy/admin/host-probe/client.crt`). Without it and its key, no probe is read. |
| `HOST_PROBE_KEY_FILE` | – | Its key, readable by the console's user only. |
| `HOST_PROBE_PORT` | `9100` | The probes' port. |
| `HOST_UPDATE_LISTEN` | – | Where the console takes the servers' update helpers (ADR 0029): `address:port` on the private network, e.g. `10.0.0.2:9101`. `deploy/update.sh` writes `THIS_ADDR:9101` (`HOST_UPDATE_PORT` in roles.env). TLS with the probe client certificate and key above; only a server whose probe certificate is pinned gets in. Without it, or without the certificate, no order reaches a server. |
| `REDIS_TLS_PORT` | `6380` | Redis's TLS port on the database server. The console only checks that it answers with a certificate of the database server's CA (`DATABASE_SSL_CA_FILE`); it holds no Redis password. |
| `FLEET_EXPORTER_LISTEN` | – | The fleet's export (`fleet-export.ts`): where `GET /metrics` answers, a loopback address only, e.g. `127.0.0.1:9464`. It holds the portal's `ops_*` views (read through the core role) and every server as the console read its probe, by role and number. Unset: no export. |
| `FLEET_EXPORTER_READY_URL` | – | The portal API's `/readyz` for the export (`academy_up{component="api_ready"}`), e.g. `https://api.academy.example.com/readyz`. |
| `FLEET_EXPORTER_TLS` | – | The certificates the export watches, as `role=host[:port]` pairs separated by spaces (roles: portal, api, admin, content, docs, git, preview, rtc, relay, site). |
| `CORE_DATABASE_URL` | – | The role for the portal's tables (`academy_admin_core`, rights in `deploy/database-role.sql`). Missing only before a deploy made the role: then `DATABASE_URL` serves both, with a warning. |
| `CORE_SCHEMA_MIN` | the newest portal migration the console needs | The console refuses to start on an older portal schema. |
| `TRUST_PROXY` | `127.0.0.1` | The proxies whose `X-Forwarded-For` counts: addresses, ranges, `loopback`, `linklocal`, `uniquelocal` or host names. |

## Signing in

| Setting | Default | What it does |
|---|---|---|
| `ADMIN_ORIGIN` | `http://localhost:3002` | The console's address: cookies, passkeys and the origin check. |
| `ADMIN_DATA_KEY` | – (a known key only on this machine in development) | Base64 of 32 random bytes: encrypts the team's authenticator secrets. Required in production; a console elsewhere without `NODE_ENV=production` doesn't start ([development keys](development-keys.md)). |
| `AUTH_PER_MINUTE` | `30` | Requests to the sign-in's steps per address and minute. |
| `SESSION_HOURS` | `12` | How long a session lasts (1–72). |
| `SESSION_IDLE_MINUTES` | `120` | How long a session may stay unused (5–1440). |

## The shared keys

Not in the console's environment file: each is one file under `/etc/academy/keys/` (root only, `deploy/keys.sh`),
which the unit `academy-admin-api` reads after `admin.env` (`EnvironmentFile=`) and the deploy passes to whatever it
starts with node. The console makes them (`install.sh`, `deploy/update.sh`); the portal and the website read the
same files and keep no copy (a lost copy of the mail key once stopped all mail). A copy an older
installation still has in `admin.env` is taken over into its file by the next update, then removed; a copy that
differs from the file stops the update. Keep a copy of the folder elsewhere: what the keys sealed can't be opened
without them. They are never in the database.

| Setting | Default | What it does |
|---|---|---|
| `CONSOLE_KMS_KEY` | – | The console's own key (the portal's ADR 0442), in `/etc/academy/keys/console-kms-key.env`: seals the platform's secrets the portal uses (Stripe and the other payment providers, DeepL, AI and search keys, knowledge providers, proxies, Slack, the C2PA key, platform messages) and opens the sellers' copy of their tax number and IBAN for the marketplace's documents. The console and the portal read it, the website never. Without it those pages say `no_console_key`. |
| `MAIL_SETTINGS_KEY` | – | The key of the platform's mail secrets alone (ADR 0003), in `/etc/academy/keys/mail-settings-key.env`: the SMTP password and the Microsoft 365 secret under **Mail**. The console, the portal and the website read it. Must differ from `CONSOLE_KMS_KEY`. Without it nothing can send and the Mail page says so. |

## From the portal

Copied from the portal's settings by `sudo ./install.sh --portal-settings` (`deploy/update.sh portal-settings`).

| Setting | Default | What it does |
|---|---|---|
| `KMS_MASTER_KEY` | – | Never the console's: the portal's master key opens every organisation's data key. With it set, a production console refuses to start; the update removes an older copy. |
| `MAIL_FROM` | `Academy <no-reply@academy.local>` | The platform's name in the console's texts (the name part of the portal's sender). The platform's mail itself is set under **Mail** and kept in the database (ADR 0002); `MAIL_RELAY_AVAILABLE` and `MAIL_REPLY_DOMAIN` are gone, an older copy of them goes with the next copy. |
| `PORTAL_API_URL` | – | The portal API's public address (its `PUBLIC_API_URL`). |
| `PORTAL_LAB_TUNNEL` | `false` | Whether the lab's tunnel is set up (a self-hoster's lab nodes over the internet). |
| `PORTAL_LAB_DOOR_URL` | – | The portal's door for lab nodes in the private network (its `LAB_DOOR_URL`, e.g. `https://192.0.2.10:4443`). |
| `PORTAL_LAB_DOOR_CA_FILE` | – | The door's lab CA certificate (the portal's `LAB_DOOR_CA_FILE`, copied by the update like the door). A lab node pairing by its code gets it (portal ADR 0492). |
| `PORTAL_CELL_ID` | `local-1` | The portal's cell (its `CELL_ID`): which academy is the platform's own. |

## Services the console calls

Defaults are the services' public addresses; the tests point them at stand-ins.

| Setting | Default | What it does |
|---|---|---|
| `ANTHROPIC_API_URL` | `https://api.anthropic.com` | Anthropic's API. |
| `OPENAI_API_URL` | `https://api.openai.com` | OpenAI's API. |
| `MISTRAL_API_URL` | `https://api.mistral.ai` | Mistral's API. |
| `GEMINI_API_URL` | `https://generativelanguage.googleapis.com` | Google's Gemini API. |
| `DEEPL_API_URL` | – (chosen by the key: free or paid) | DeepL's API. |
| `MOJEEK_API_URL` | `https://www.mojeek.com` | Mojeek's search API. |
| `BRAVE_SEARCH_API_URL` | `https://api.search.brave.com` | Brave's search API. |
| `TERMLY_API_URL` | `https://app.termly.io/api` | Termly's public API, for the legal texts. |
| `OPENROUTER_MODELS_URL` | `https://openrouter.ai/api/v1/models` | One of the two price lists of the AI price sync. |
| `LITELLM_PRICES_URL` | LiteLLM's price file on GitHub | The other price list. |
| `ECB_RATES_URL` | the ECB's daily rates | The dollar's rate for the price sync. |
| `PRICE_SYNC_AUTO` | – (on only in production) | `true` lets the daily price sync run elsewhere too; "Sync now" works anyway. |
| `STRIPE_API_URL` | `https://api.stripe.com` | Stripe's API. |
| `MOLLIE_API_URL` | `https://api.mollie.com` | Mollie's API. |
| `MANGOPAY_API_URL` | – (sandbox or live by the account's mode) | Mangopay's API. |
| `ADYEN_API_URL` | – (test or live by the account's mode) | Adyen's API. |
| `VIVA_API_URL` | – (demo or live by the account's mode) | Viva's API. |
