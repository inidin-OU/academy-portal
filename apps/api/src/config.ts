/**
 * The API's settings: the schema of every environment variable it reads (docs/configuration.md is generated from
 * it) and the loader that checks them and assembles `Config` from its parts (config-*.ts).
 */
import { z } from "zod";
import { knowledgeSettings } from "./knowledge/settings.js";
import { DEV_JWT_SECRET, checkMailKey, checkServer, serverSettings, signInSettings } from "./config-server.js";
import { checkFiles, fileSettings } from "./config-files.js";
import { addressSettings, checkKeys } from "./config-addresses.js";
import { accountSettings, providerSettings } from "./config-providers.js";
import { labSettings } from "./config-labs.js";
import { checkLive, liveSettings } from "./config-live.js";
import { aiSettings, checkAi } from "./config-ai.js";
import { checkContentCredentials, contentCredentialSettings } from "./config-c2pa.js";

export { localDevelopment } from "./config-server.js";
export type { OAuthClientConfig, OAuthConfig } from "./config-server.js";
export { adminConsoleOf } from "./config-addresses.js";
export type { ModelPrice } from "./config-ai.js";

/** A setting of "true" or "false", as a boolean. */
const flag = (byDefault: "true" | "false") =>
  z
    .enum(["true", "false"])
    .default(byDefault)
    .transform((v) => v === "true");

/** A host name as a passkey's relying party is written (PASSKEY_RP_ID, PASSKEY_LEGACY_RP_ID). */
const HOST_NAME = /^[a-z0-9.-]+$/;

const Env = z.object({
  /** production turns on the start checks below (secrets, email, no developer sign-in). */
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Address the API listens on; behind nginx on a server: 127.0.0.1. */
  HOST: z.string().default("0.0.0.0"),
  /** Port the API listens on. */
  PORT: z.coerce.number().int().default(4000),
  /**
   * Which proxies' X-Forwarded-For the API believes (proxy-addr list: addresses, ranges, or
   * loopback/linklocal/uniquelocal). nginx on the same host by default; "none" believes no one.
   */
  TRUST_PROXY: z.string().default("loopback"),
  /** PostgreSQL connection (with pgvector for semantic search over knowledge sources). */
  DATABASE_URL: z.string().default("postgres://academy:academy@localhost:5432/academy"),
  /**
   * The CA of a database server of its own (install.sh's db role, ADR 0428): PostgreSQL's certificate is
   * checked against it (and only this CA), whatever sslmode the URL says. Only the database client
   * trusts it, never other connections.
   */
  DATABASE_SSL_CA_FILE: z.string().optional(),
  /**
   * The platform's time zone, an IANA name (ADR 0535), for its own processes. The API sets it for Node and every
   * database session and refuses to start on another zone, or on one that is no IANA name (src/time/platform-zone.ts,
   * before this is read). Changing it: docs/time-zones.md.
   */
  PLATFORM_TIME_ZONE: z.string().default("Europe/Paris"),
  /** Redis for queues, rate limits and live events. */
  REDIS_URL: z.string().default("redis://localhost:6379"),
  /** The CA for Redis over TLS (rediss://) on a database server of its own (ADR 0428); only the Redis client trusts it. */
  REDIS_TLS_CA_FILE: z.string().optional(),
  /**
   * The root secret: at least 32 random characters, e.g. openssl rand -base64 48. Required in production. The
   * session tokens, signed links and cookies each use a key derived from it for their purpose (ADR 0619).
   */
  JWT_SECRET: z.string().min(32).default(DEV_JWT_SECRET),
  /** How long a session token lasts, e.g. 8h. */
  JWT_TTL: z.string().default("8h"),
  /** dev: also allows password-less dev sign-in (never in production); standard: real sign-in methods only. */
  AUTH_MODE: z.enum(["dev", "standard"]).default("dev"),
  /**
   * The platform's mail is set in the admin console (Mail, its ADR 0002 and 0003; here ADR 0452 and
   * 0455) and read live: one SMTP server or Microsoft 365, its secrets sealed with this key. The console
   * makes it in /etc/academy/keys/mail-settings-key.env, which the API's unit reads after its settings
   * (ADR 0481): no copy in the API's settings. SMTP_URL and M365_* are no longer read.
   */
  MAIL_SETTINGS_KEY: z.string().optional(),
  /** Names the platform in texts and calendar invitations; the sender of mails is the console's Mail. */
  MAIL_FROM: z.string().default("Academy <no-reply@academy.local>"),
  /**
   * Secret for hashing emails in the global sign-in directory, a key of its own (ADR 0619). Required in production: an
   * older server without one gets the value it used so far written into its settings once by the update.
   */
  IDENTITY_PEPPER: z.string().min(16).optional(),
  /** Endpoint overrides per provider (sovereign clouds, GitHub Enterprise, test doubles): {"github":{"authorize":"…","token":"…","userinfo":"…","emails":"…"}}. */
  OAUTH_ENDPOINTS: z.string().default("{}"),
  /** Web app addresses allowed to call the API, comma-separated. */
  CORS_ORIGINS: z.string().default("http://localhost:3000"),

  /** true: anyone may create an organisation at /signup; false once yours exists. */
  ALLOW_SIGNUP: flag("true"),
  /**
   * Invitations of new organisations: for this many days after signup,
   * until it proves a domain of its own, an organisation sends at most INVITE_QUOTA_NEW_ORG_DAILY
   * invitations a day, and all such organisations together at most INVITE_QUOTA_NEW_ORGS_HOURLY an
   * hour.
   */
  INVITE_QUOTA_NEW_ORG_DAYS: z.coerce.number().int().min(0).default(14),
  INVITE_QUOTA_NEW_ORG_DAILY: z.coerce.number().int().positive().default(50),
  INVITE_QUOTA_NEW_ORGS_HOURLY: z.coerce.number().int().positive().default(500),
  /** Fallback for the days an organisation has to decide a notice about its content before the platform's team takes it over (ADR 0332), while the platform's settings have none: the admin console seeds the setting (7) and changes it, the portal writes nothing. */
  CONTENT_NOTICE_ORGANISATION_DAYS: z.coerce.number().int().min(1).max(60).default(7),
  /**
   * Self-service signups: organisations per network and hour and
   * per owner email and day; public course and event registrations per email and hour (each sends
   * a confirmation to that address).
   */
  SIGNUP_ORGS_PER_IP_HOURLY: z.coerce.number().int().positive().default(5),
  SIGNUP_ORGS_PER_EMAIL_DAILY: z.coerce.number().int().positive().default(3),
  REGISTRATIONS_PER_EMAIL_HOURLY: z.coerce.number().int().positive().default(5),
  /**
   * Names the running commit when the server is no git checkout (AGPLv3 section 13, ADR 0178): the
   * source code's address is the operator's in the admin console (ADR 0269); "{commit}" there is replaced by it.
   */
  SOURCE_COMMIT: z
    .string()
    .regex(/^[0-9a-f]{7,40}$/i)
    .optional(),
  /** Folder for uploaded files, videos and generated media. */
  STORAGE_DIR: z.string().default(".data/storage"),
  /**
   * The erasure log's copy outside the database (ADR 0316): ids of erased memberships and accounts,
   * so the erasures a restored backup undoes run again. Keep it apart from the database and the
   * files, and copy it off the server with them. Default: erasure-log/erasures.jsonl beside
   * STORAGE_DIR (deploy/update.sh makes the folder for the API's user).
   */
  ERASURE_LOG_FILE: z.string().optional(),
  /**
   * Stored files encrypted at rest (ADR 0448): uploads, videos, recordings, generated media. On by
   * default in production, off elsewhere unless set. FILES_KEY_SOURCE names what wraps the file key:
   * `platform` (KMS_MASTER_KEY, until a key in the KMS exists) or `okms`, a symmetric service key in
   * OVHcloud's KMS: FILES_OKMS_ENDPOINT, FILES_OKMS_ID, FILES_OKMS_KEY_ID, and to sign in an access
   * certificate with its key (FILES_OKMS_CLIENT_CERT, FILES_OKMS_CLIENT_KEY, PEM files the API's user
   * reads) or FILES_OKMS_TOKEN_FILE. Switching to okms wraps the file key anew at the next start.
   */
  FILES_ENCRYPTION: z.enum(["on", "off"]).optional(),
  FILES_KEY_SOURCE: z.enum(["platform", "okms"]).default("platform"),
  FILES_OKMS_ENDPOINT: z.string().url().optional(),
  FILES_OKMS_ID: z.string().uuid().optional(),
  FILES_OKMS_KEY_ID: z.string().uuid().optional(),
  FILES_OKMS_CLIENT_CERT: z.string().optional(),
  FILES_OKMS_CLIENT_KEY: z.string().optional(),
  FILES_OKMS_TOKEN_FILE: z.string().optional(),
  /**
   * What wraps the organisations' data keys (ADR 0618): `platform` (KMS_MASTER_KEY, the default) or `okms`, a
   * service key in OVHcloud's KMS over the connection of FILES_OKMS_ENDPOINT, FILES_OKMS_ID and its sign-in
   * (FILES_OKMS_CLIENT_CERT with FILES_OKMS_CLIENT_KEY, or FILES_OKMS_TOKEN_FILE); the key is TENANT_OKMS_KEY_ID
   * (FILES_OKMS_KEY_ID when unset). The next update (or dist/crypto/tenant-keys-cli.js rewrap) wraps the
   * existing keys anew; setting `platform` again moves them back.
   */
  TENANT_KEY_SOURCE: z.enum(["platform", "okms"]).default("platform"),
  TENANT_OKMS_KEY_ID: z.string().uuid().optional(),
  // Training videos can be long: 10 GB by default (uploads stream to disk, never into memory).
  MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .positive()
    .default(10 * 1024 * 1024 * 1024),
  /** Target days after the retrieval period for the operator to execute erasure (7–30; contractual maximum 30). */
  ORG_DELETE_AFTER_EXPORT_DAYS: z.coerce.number().int().min(7).max(30).default(30),
  /** Video processing jobs at the same time on this node (0: none). */
  MEDIA_WORKERS: z.coerce.number().int().min(0).max(16).default(1),
  /**
   * Content Credentials (C2PA) on AI-made pictures and videos (ADR 0290): the signing certificate
   * chain (PEM, end entity first) and its private key (PKCS#8 PEM), as files. Without them, AI media
   * still carry the IPTC label in their XMP. C2PA_LIBRARY_PATH (read by the library itself) names
   * the checked native binary deploy/install-c2pa.sh fetched.
   */
  C2PA_SIGNING_CERT: z.string().optional(),
  C2PA_SIGNING_KEY: z.string().optional(),
  C2PA_SIGNING_ALG: z.enum(["es256", "es384", "es512", "ps256", "ps384", "ps512", "ed25519"]).default("es256"),
  /**
   * An RFC 3161 time-stamp authority for the signatures. Kept, and not used yet: the C2PA library
   * build the portal runs can not reach one, so signatures carry no time-stamp until the portal
   * fetches it itself (ADR 0299).
   */
  C2PA_TSA_URL: z.string().url().optional(),
  /** A header the time-stamp authority asks for, as "Name: value" (an API key), ADR 0362. */
  C2PA_TSA_HEADER: z
    .string()
    .regex(/^[A-Za-z0-9-]+:\s*\S.*$/)
    .optional(),
  /** Compressed manifests where the format allows them (ADR 0362). */
  C2PA_COMPRESS_MANIFESTS: z.enum(["on", "off"]).default("on"),
  /**
   * How Content Credentials run (ADR 0299). `test` (the default): signs with whatever certificate
   * is there, also the test certificate the deploy makes; verifiers show such a signer as
   * untrusted. `production`: the signer first proves itself, signing one pixel and reading it back
   * against the C2PA trust list, and signs nothing unless that reads as trusted; the deploy makes
   * no test certificate; C2PA_KEY_SOURCE must be said outright. `off`: nothing is signed (AI media
   * keep the IPTC label in their XMP).
   */
  C2PA_MODE: z.enum(["production", "test", "off"]).default("test"),
  /**
   * Content Credentials a file comes with (a provider's) count as trusted when their signer is
   * under one of these certification authorities: a PEM file. Unset: the C2PA trust list that
   * ships with the portal (ADR 0295). For an installation whose providers sign under another list.
   */
  C2PA_TRUST_ANCHORS: z.string().optional(),
  /**
   * Where the key for Content Credentials is (ADR 0298). `file`: the PEM file C2PA_SIGNING_KEY
   * names, or the certificate put in at the admin console. `transit`: a key that never leaves a
   * key management system speaking the transit API (OpenBao, HashiCorp Vault); the signer sends a
   * digest and gets the signature back. Unset means `file`, except with C2PA_MODE=production, where
   * it has to be said. With `transit`: C2PA_TRANSIT_ADDR (`http://127.0.0.1:8200`,
   * `https://…` or `unix:/run/openbao/bao.sock`), C2PA_TRANSIT_TOKEN_FILE (a file with a token that
   * may read that key and sign with it, nothing else), C2PA_TRANSIT_KEY and C2PA_TRANSIT_MOUNT.
   * The certificate chain is the one stored with the key there.
   */
  C2PA_KEY_SOURCE: z.enum(["file", "transit", "okms"]).optional(),
  /**
   * With C2PA_KEY_SOURCE=okms the key is in the Key Management Service of OVHcloud, in software or
   * on its HSM (ADR 0303): C2PA_OKMS_ENDPOINT (the regional address, `https://eu-west-rbx.okms.ovh.net`),
   * C2PA_OKMS_ID (the id of the KMS), C2PA_OKMS_KEY_ID (the id of the service key), and to sign in
   * either an access certificate with its key (C2PA_OKMS_CLIENT_CERT, C2PA_OKMS_CLIENT_KEY, PEM
   * files) or C2PA_OKMS_TOKEN_FILE. The certificate chain is the file C2PA_SIGNING_CERT names.
   */
  C2PA_OKMS_ENDPOINT: z.string().url().optional(),
  C2PA_OKMS_ID: z.string().uuid().optional(),
  C2PA_OKMS_KEY_ID: z.string().uuid().optional(),
  C2PA_OKMS_CLIENT_CERT: z.string().optional(),
  C2PA_OKMS_CLIENT_KEY: z.string().optional(),
  C2PA_OKMS_TOKEN_FILE: z.string().optional(),
  C2PA_TRANSIT_ADDR: z
    .string()
    .regex(/^(https?:\/\/|unix:\/)/)
    .optional(),
  C2PA_TRANSIT_TOKEN_FILE: z.string().optional(),
  C2PA_TRANSIT_KEY: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,100}$/)
    .default("c2pa-claim-signing"),
  C2PA_TRANSIT_MOUNT: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,100}$/)
    .default("transit"),
  /**
   * Where the native library doesn't run on the host (AlmaLinux 9: its C++ runtime is too old), the
   * signer runs in a container (academy-c2pa.service) and the API sends it the files over this
   * socket; the key then stays in the container (ADR 0290).
   */
  C2PA_SIGNER_SOCKET: z.string().optional(),
  /** How many people may be on stage in a live session at once. */
  LIVE_MAX_PUBLISHERS: z.coerce.number().int().min(1).max(16).default(6),
  /**
   * Live rooms without the media server (peer to peer): JSON array of RTCIceServer objects with fixed
   * credentials for our own TURN server. Only turn: and turns: addresses count: the browser takes
   * relayed connections only, so STUN entries are left out (ADR 0334). Prefer TURN_URLS.
   */
  ICE_SERVERS: z.string().default("[]"),
  /**
   * Our own TURN server (coturn) for live rooms without the media server, comma-separated, e.g.
   * turns:turn.academy.example.com:5349?transport=tcp,turn:turn.academy.example.com:3478?transport=udp.
   * The API hands each person short-lived credentials for it (TURN_SECRET). Without the media server
   * and without a TURN server, live rooms carry no audio or video (ADR 0334).
   */
  TURN_URLS: z.string().optional(),
  /** coturn's static-auth-secret (use-auth-secret), at least 32 characters: signs the short-lived TURN credentials. */
  TURN_SECRET: z.string().min(32).optional(),
  /**
   * Provider preview pictures and sounds (ADR 0334): further hosts the media proxy may fetch from,
   * comma-separated, beyond the providers' own (e.g. a CDN a provider moved to). `*.example.com` takes
   * the subdomains. https only; private addresses are never fetched.
   */
  MEDIA_PROXY_HOSTS: z.string().optional(),
  /** The separate host SCORM, H5P, cmi5 and xAPI packages are served from (ADR 0041), e.g. https://content.academy.example.com; without it SCORM is off. Its files need the media cookie it sets for itself at each launch (ADR 0337): keep it a subdomain of the portal's own domain, or browsers that block third-party cookies show nothing. */
  SCORM_CONTENT_URL: z.string().url().optional(),
  /** The docs site with every public handbook (ADR 0274), e.g. https://docs.academy.example.com; the help links it as "All handbooks". deploy/update.sh sets it once the site answers. */
  DOCS_SITE_URL: z.url().optional(),
  // Whether the API follows the maintenance windows the admin console plans (ADR 0284); on by default, off in tests (they share one database).
  MAINTENANCE_GUARD: z.enum(["on", "off"]).optional(),
  /**
   * Self-hosted LiveKit media server (SFU) for live sessions: the WebSocket URL browsers connect to,
   * e.g. wss://rtc.academy.example.com. Without it, sessions fall back to a small peer-to-peer mesh.
   * The fallback only (ADR 0477): once the admin console has the RTC targets (Operations → Live →
   * RTC targets), they are used instead of LIVEKIT_*, TURN_URLS, TURN_SECRET and ICE_SERVERS.
   */
  LIVEKIT_URL: z.string().optional(),
  /** HTTP base of LiveKit's server API, if not reachable at the host of LIVEKIT_URL (e.g. http://127.0.0.1:7880). */
  LIVEKIT_API_URL: z.string().optional(),
  LIVEKIT_API_KEY: z.string().optional(),
  LIVEKIT_API_SECRET: z.string().optional(),
  /**
   * Development and tests only: the language model for organisations that connected none, and for
   * the AI learning companion until platform administrators set the platform's model
   * (anthropic | openai | gemini | mistral | fake; defaults to the first provider with an API key,
   * in that order, else fake). Production ignores these (ADR 0018): the platform's model is in the database.
   */
  AI_PROVIDER: z.enum(["anthropic", "openai", "gemini", "mistral", "fake"]).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  /** Any OpenAI-compatible endpoint (Azure OpenAI, a gateway, a local server). */
  OPENAI_BASE_URL: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  MISTRAL_API_KEY: z.string().optional(),
  /** Model name at the chosen provider; each provider has a default (llmDefaultModels in the contracts). */
  AI_MODEL: z.string().optional(),
  /** Cost estimates for other models, EUR per million tokens: {"gpt-5":{"input":1.25,"output":10}}. */
  AI_PRICES: z.string().default("{}"),
  /** Default reasoning effort for models that support it. */
  AI_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("medium"),
  /** The learner policy (ADR 0216): the AI only for people with an age group and status that allow it. Off only in tests that don't test it. */
  AGE_POLICY: z.enum(["on", "off"]).default("on"),
  /** Concurrent lab runs per API process, each handed to a lab node (the API runs no code itself, ADR 0497). */
  LAB_WORKERS: z.coerce.number().int().min(0).max(64).default(4),
  /**
   * The preview of lab sessions (ADR 0186): the domain whose subdomains are sessions
   * (preview.academy.example.org; preview.localhost in development) and the port of the API's
   * preview server (the web server sends *.<domain> there). Unset: no preview.
   */
  PREVIEW_DOMAIN: z
    .string()
    .regex(/^[a-z0-9.-]+$/)
    .optional(),
  PREVIEW_PORT: z.coerce.number().int().min(1).max(65535).default(4010),
  /**
   * Where the preview's certificates come from (ADR 0186 addendum):
   * - wildcard-manual: one wildcard certificate, through deploy/update.sh preview-certificate on the server and a TXT record set by hand;
   * - wildcard-auto: one wildcard certificate, through a certbot DNS plugin (PREVIEW_DNS_AUTHENTICATOR), renewed by certbot's timer;
   * - single: a certificate for each project's host over HTTP-01, from the root service academy-preview-certs, renewed by certbot's timer.
   */
  PREVIEW_CERTIFICATES: z.enum(["wildcard-manual", "wildcard-auto", "single"]).default("wildcard-manual"),
  /** Mode single: the socket of the certificates' service (deploy/update.sh sets it up). */
  PREVIEW_CERT_SOCKET: z.string().default("/run/academy-preview/certs.sock"),
  /** Mode single: new certificates a week at most. Let's Encrypt's 50 a week are shared with every other host of the registered domain. Read by the certificates' service. */
  PREVIEW_CERT_WEEKLY: z.coerce.number().int().min(1).max(45).default(20),
  /** Mode wildcard-auto: the certbot DNS plugin, as certbot names it (dns-cloudflare, dns-ovh, dns-rfc2136, …). Read by deploy/update.sh. */
  PREVIEW_DNS_AUTHENTICATOR: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .optional(),
  /** Mode wildcard-auto: the plugin's credentials file, put on the server by the admin (0600 root). Read by deploy/update.sh, never by the API. */
  PREVIEW_DNS_CREDENTIALS: z.string().optional(),
  /** Mode wildcard-auto: seconds the plugin waits for DNS to show the record (its own default when unset). */
  PREVIEW_DNS_PROPAGATION_SECONDS: z.coerce.number().int().min(0).max(3600).optional(),
  /**
   * The tunnel to remote lab nodes (ADR 0213), written by deploy/update.sh once the hub is set up:
   * where nodes reach the hub (nodes.<domain>:51820), its WireGuard public key, the tunnel's
   * network (the hub has its first address), and the port nodes reach the API on at the hub's
   * address. Without endpoint and key no server can join.
   */
  LAB_TUNNEL_ENDPOINT: z
    .string()
    .regex(/^[a-z0-9.-]+:\d{1,5}$/)
    .optional(),
  LAB_TUNNEL_HUB_KEY: z
    .string()
    .regex(/^[A-Za-z0-9+/]{43}=$/)
    .optional(),
  LAB_TUNNEL_NETWORK: z
    .string()
    .regex(/^10\.\d{1,3}\.\d{1,3}\.0\/24$/)
    .default("10.77.0.0/24"),
  LAB_TUNNEL_API_PORT: z.coerce.number().int().min(1).max(65535).default(4080),
  /**
   * Lab nodes in the private network (ADR 0213, addendum: our nodes, TLS, no tunnel),
   * written by deploy/update.sh once the door is set up: the door's address for nodes
   * (https://<this server's private address>:4443) and the lab CA's
   * certificate, which nodes get when they join. Without both no server joins this way.
   */
  LAB_DOOR_URL: z.optional(z.string().regex(/^https:\/\/\d{1,3}(\.\d{1,3}){3}:\d{1,5}$/)),
  LAB_DOOR_CA_FILE: z.string().optional(),
  /**
   * The Git area (ADR 0188). off: no Git; local: the API runs git http-backend itself (development
   * and tests); container: in the gVisor container GIT_CONTAINER (no network, only the repositories),
   * set up by deploy/update.sh. GIT_ROOT holds the bare repositories; GIT_PUBLIC_URL is where clients
   * clone (https://git.<web app's host>; the API's /git when unset).
   */
  GIT_SERVER: z.enum(["off", "local", "container"]).default("off"),
  GIT_ROOT: z.string().default("./data/git"),
  GIT_CONTAINER: z
    .string()
    .regex(/^[\w.-]+$/)
    .default("academy-git"),
  /**
   * In container mode: the Git gate's socket (ADR 0265), so the API calls git in the container without
   * docker rights. Unset, the API calls docker itself (development).
   */
  GIT_GATE: z.string().optional(),
  GIT_PUBLIC_URL: z.url().optional(),
  /** The docker command the Git area's container is called with (GIT_SERVER=container without the gate). */
  LAB_DOCKER: z.string().default("docker"),
  /** Base64 of 32 random bytes: the platform key-encryption key (production: a cloud KMS key instead). */
  KMS_MASTER_KEY: z.string().optional(),
  /**
   * Base64 of 32 random bytes: the admin console's own key (ADR 0442). It seals only the secrets the
   * console manages (the platform's provider keys, its AI, search and knowledge connections, mail
   * relay, Slack, proxies, platform messages, the sellers' copy for the DAC7 report and payouts); the
   * console holds it instead of KMS_MASTER_KEY. The console makes it in
   * /etc/academy/keys/console-kms-key.env, which the API's unit reads after its settings (ADR 0481): the
   * portal never makes it and keeps no copy.
   */
  CONSOLE_KMS_KEY: z.string().optional(),
  /** This cell's id and home region, and its public API URL (HLD §20 cells). */
  CELL_ID: z
    .string()
    .regex(/^[a-z0-9-]{1,40}$/)
    .default("local-1"),
  REGION: z
    .string()
    .regex(/^[a-z0-9-]{1,20}$/)
    .default("eu"),
  PUBLIC_API_URL: z.string().default("http://localhost:4000"),
  /** Public URL of the web app (LTI launches and deep linking land there). */
  PUBLIC_WEB_URL: z.string().default("http://localhost:3000"),
  /**
   * The admin console's address (ADR 0261), only for the platform team's emails: a ticket in the
   * platform's queue links there. install.sh sets it. Default: admin.<base> for a web app at portal.<base>, as the installers lay the hosts out, else admin.<PUBLIC_WEB_URL's host>.
   * The portal's pages never link to it.
   */
  ADMIN_CONSOLE_URL: z.string().url().optional(),
  /**
   * The passkeys' relying party: a host name, the web app's own or a parent domain of it (default:
   * PUBLIC_WEB_URL's host). Keep it when the web app moves to a subdomain (academy.example.com →
   * portal.academy.example.com), or every passkey made before stops working.
   */
  PASSKEY_RP_ID: z.string().regex(HOST_NAME).optional(),
  /** Comma-separated asymmetric JOSE algorithms company sign-in id_tokens may use (default RS*, PS*, ES*, EdDSA; ADR 0623). */
  OIDC_ID_TOKEN_ALGORITHMS: z.string().optional(),
  /** Comma-separated web addresses passkeys may be used from (default: PUBLIC_WEB_URL); each must be on PASSKEY_RP_ID. */
  PASSKEY_ORIGINS: z.string().optional(),
  /**
   * After a move to new host names (ADR 0501): the passkeys' relying party before the move (the old
   * PASSKEY_RP_ID, else the old web app's host). Passkeys made there keep working from PASSKEY_ORIGINS in
   * browsers that know WebAuthn related origins: the old host serves /.well-known/webauthn naming them
   * (deploy/update.sh, ACADEMY_LEGACY_HOSTS). New passkeys are made for PASSKEY_RP_ID.
   */
  PASSKEY_LEGACY_RP_ID: z.string().regex(HOST_NAME).optional(),
  /**
   * After a move to new host names (ADR 0501): the API's public address before the move, and the day of
   * the move. A company sign-in made before it keeps sending its old redirect URI (or SAML addresses) to
   * the identity provider until an administrator confirms the new one with a test sign-in, at most three
   * months; the learning app's proofs for the old address count, and so do Teams tokens for it. Both or
   * neither.
   */
  LEGACY_API_URL: z.url().optional(),
  HOSTS_MOVED_AT: z.iso.date().optional(),
  /**
   * The learning app's verified app links (ADR 0343), served by the web app under /.well-known so that
   * phones and tablets hand the sign-in's answer only to the real app. Android: the package name and the
   * comma-separated SHA-256 fingerprints of its signing certificates. iOS: comma-separated app ids
   * ("TEAMID.bundle.id"). Unset: no app links; notebooks sign in through the loopback address anyway.
   */
  LEARNING_APP_ANDROID_PACKAGE: z
    .string()
    .regex(/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/)
    .optional(),
  LEARNING_APP_ANDROID_CERT_SHA256: z.string().optional(),
  LEARNING_APP_IOS_APP_IDS: z.string().optional(),
  /** The port the web app listens on locally (127.0.0.1): organisations' own portal domains are passed there. */
  PORTAL_WEB_PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** JSON array of the other cells: [{"id","region","apiUrl"}]. */
  CELLS: z.string().default("[]"),
  /** Global control-plane database holding tenant -> cell routing (defaults to DATABASE_URL). */
  CONTROL_DATABASE_URL: z.string().optional(),
  /** Re-fit knowledge-tracing parameters this often (hours); 0 turns the background job off. */
  BKT_FIT_HOURS: z.coerce
    .number()
    .min(0)
    .max(24 * 30)
    .default(24),
  /** API base (test doubles only). */
  STRIPE_API_URL: z.string().default("https://api.stripe.com"),
  /** Mollie's API and OAuth hosts (ADR 0205; test doubles only). */
  MOLLIE_API_URL: z.string().default("https://api.mollie.com"),
  MOLLIE_OAUTH_URL: z.string().default("https://my.mollie.com"),
  /** Mangopay's API host (ADR 0205; test doubles only); left empty, the sandbox or production as the platform's account says. */
  MANGOPAY_API_URL: z.string().default(""),
  /** One host for all of Adyen's APIs (ADR 0205; test doubles only); left empty, Adyen's test or live hosts as the platform's account says. */
  ADYEN_API_URL: z.string().default(""),
  /** One host for all of Viva.com's APIs (ADR 0205; test doubles only); left empty, Viva's demo or live hosts as the platform's account says. */
  VIVA_API_URL: z.string().default(""),
  /** AI video providers (each organisation brings its own key; bases are for test doubles). */
  HEYGEN_API_URL: z.string().default("https://api.heygen.com"),
  SYNTHESIA_API_URL: z.string().default("https://api.synthesia.io"),
  SYNTHESIA_UPLOAD_URL: z.string().default("https://upload.api.synthesia.io"),
  SYNTHESIA_DEVELOPER_URL: z.string().default("https://developers.synthesia.io"),
  LIVEAVATAR_API_URL: z.string().default("https://api.liveavatar.com"),
  /** Picture sources for course covers (each organisation brings its own key; bases are for test doubles). */
  BFL_API_URL: z.string().default("https://api.eu.bfl.ai"),
  OPENAI_IMAGES_URL: z.string().default("https://api.openai.com"),
  PEXELS_API_URL: z.string().default("https://api.pexels.com"),
  PIXABAY_API_URL: z.string().default("https://pixabay.com"),
  /** Gemini's image models ("Nano Banana") and Adobe Firefly with its sign-in service (ADR 0661). */
  GEMINI_IMAGES_URL: z.string().default("https://generativelanguage.googleapis.com"),
  FIREFLY_API_URL: z.string().default("https://firefly-api.adobe.io"),
  ADOBE_IMS_URL: z.string().default("https://ims-na1.adobelogin.com"),
  /** Language model vendors' API bases, for listing the models a key may use (test doubles only). */
  ANTHROPIC_API_URL: z.string().default("https://api.anthropic.com"),
  OPENAI_API_URL: z.string().default("https://api.openai.com"),
  MISTRAL_API_URL: z.string().default("https://api.mistral.ai"),
  GEMINI_API_URL: z.string().default("https://generativelanguage.googleapis.com"),
  /** DeepL API base; by default chosen by the key (free keys end in ":fx"). Test doubles only. */
  DEEPL_API_URL: z.string().optional(),
  /** Web search for the knowledge base (ADR 0123): the providers' API addresses (tests point them elsewhere). */
  MOJEEK_API_URL: z.string().default("https://www.mojeek.com"),
  /** Wikimedia Commons, for free pictures on course slides (ADR 0164). */
  WIKIMEDIA_COMMONS_URL: z.string().default("https://commons.wikimedia.org"),
  BRAVE_SEARCH_API_URL: z.string().default("https://api.search.brave.com"),
  /** Whether the course factory and the source agent run on this node (0: not here), and the most factory jobs at once; how many run is the platform's setting (ADR 0397). */
  COMMONS_WORKERS: z.coerce.number().int().min(0).max(4).default(4),
  /** Tests only: the knowledge base may read pages on private addresses (local test servers). */
  COMMONS_FETCH_ALLOW_PRIVATE: flag("false"),
  /** Workers that hand AI video jobs to providers, wait for them and import the results. */
  AI_VIDEO_WORKERS: z.coerce.number().int().min(0).max(8).default(1),
  /** Docling (docling-serve) reads documents that connectors send as files, e.g. http://127.0.0.1:5001. Without it, only text sent as Markdown is taken. */
  DOCLING_URL: z.string().optional(),
  /** Docling's DOCLING_SERVE_API_KEY. */
  DOCLING_API_KEY: z.string().optional(),
  /** The document reader for large files (deploy/install-docling.sh on a server of 20 GB or more, ADR 0474), e.g. http://127.0.0.1:5003; same key as Docling's. Without it, large files go to DOCLING_URL with a longer deadline. */
  DOCLING_LARGE_URL: z.string().optional(),
  /** The local name finder (Presidio + spaCy, deploy/install-names.sh, ADR 0470), e.g. http://127.0.0.1:5002: finds the people a document's passages name before they are removed. Without it, the organisation's model alone searches. */
  NAMES_URL: z.string().optional(),
  /** The name finder's NAMES_API_KEY (/etc/academy-names.env). */
  NAMES_API_KEY: z.string().optional(),
  /** ClamAV's clamd for files of knowledge sources and every upload (ADR 0394, 0407): its socket (/run/clamd.scan/clamd.sock) or tcp://host:port. Set, no file is read or kept without its verdict; deploy/install-clamav.sh sets it once clamd passes its self-test. Missing in production, every upload is refused (503 scanner_missing), knowledge files wait, and the server status opens a ticket for the platform team. */
  CLAMD_SOCKET: z.string().min(1).optional(),
  /** Workers that read, cut and analyse documents from knowledge sources. */
  KNOWLEDGE_WORKERS: z.coerce.number().int().min(0).max(8).default(1),
  /** Largest file a connector may send for the portal to read: the ceiling; the platform's setting knowledgeFiles.maxFileMb may set less (ADR 0393). */
  KNOWLEDGE_MAX_FILE_MB: z.coerce.number().int().min(1).max(102_400).default(10_240),
  /** The portal's connector host signs in with this (at least 32 characters); without it, no connectors run on the portal. */
  CONNECTOR_HOST_SECRET: z.string().min(32).optional(),
  /** Semantic search over knowledge sources with pgvector (on when the extension is installed); "off" keeps it to full text. */
  KNOWLEDGE_VECTORS: z.enum(["on", "off"]).default("on"),
  /** How much the API logs. */
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
});

/** The API's configuration as `loadConfig` returns it. */
export type Config = ReturnType<typeof loadConfig>;

/**
 * Reads and checks the settings from the environment. The checks run first, in a fixed order, so the first
 * wrong setting is the one reported; then each part reads its settings, in the order of `Config`'s keys.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const parsed = Env.parse(env);
  checkContentCredentials(parsed);
  checkFiles(parsed);
  checkServer(parsed, env);
  checkAi(parsed);
  checkKeys(parsed);
  checkMailKey(parsed);
  checkLive(parsed);
  return {
    ...serverSettings(parsed),
    ...signInSettings(parsed),
    ...fileSettings(parsed),
    ...addressSettings(parsed),
    ...providerSettings(parsed),
    ...accountSettings(parsed),
    ...labSettings(parsed),
    ...liveSettings(parsed),
    ai: aiSettings(parsed),
    knowledge: knowledgeSettings(parsed),
    contentCredentials: contentCredentialSettings(parsed),
  };
}
