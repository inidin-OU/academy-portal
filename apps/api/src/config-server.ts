/**
 * The server's own settings (address, database, Redis, sessions) and those of sign-in, mail and sign-up: the
 * first parts of `Config`, with the start checks of a server and of the mail key.
 */
import { z } from "zod";
import { defaultBotFramework, type BotFrameworkEndpoints } from "./msteams/bot-endpoints.js";
import { defaultSlackEndpoints, type SlackEndpoints } from "./slack/endpoints.js";
import {
  defaultGoogleEndpoints,
  defaultGraphEndpoints,
  type GoogleEndpoints,
  type GraphEndpoints,
} from "./auth/graph.js";
import { developmentKeysAllowed, notOneMachine } from "./dev-keys.js";
import { PurposeKeys, oldIdentityPepper } from "./crypto/purpose-keys.js";
import { checkConnectionTls } from "./db/tls-policy.js";
import { oidcIdTokenAlgorithms } from "./auth/jwt-algorithms.js";

/** JWT_SECRET's default for development; production refuses to start with it. */
export const DEV_JWT_SECRET = "dev-only-secret-do-not-use-in-production-0000";

/** The settings of the server and its sessions, as config.ts has parsed them. */
interface ServerEnv {
  NODE_ENV: "development" | "test" | "production";
  HOST: string;
  PORT: number;
  TRUST_PROXY: string;
  DATABASE_URL: string;
  DATABASE_SSL_CA_FILE?: string;
  CONTROL_DATABASE_URL?: string;
  REDIS_URL: string;
  REDIS_TLS_CA_FILE?: string;
  JWT_SECRET: string;
  IDENTITY_PEPPER?: string;
  JWT_TTL: string;
  AUTH_MODE: "dev" | "standard";
  COMMONS_FETCH_ALLOW_PRIVATE: boolean;
}

/** The settings of sign-in, mail and sign-up, as config.ts has parsed them. */
interface SignInEnv {
  JWT_SECRET: string;
  CONTENT_NOTICE_ORGANISATION_DAYS: number;
  MAIL_FROM: string;
  MAIL_SETTINGS_KEY?: string;
  IDENTITY_PEPPER?: string;
  OIDC_ID_TOKEN_ALGORITHMS?: string;
  OAUTH_ENDPOINTS: string;
  CORS_ORIGINS: string;
  ALLOW_SIGNUP: boolean;
  SIGNUP_ORGS_PER_IP_HOURLY: number;
  SIGNUP_ORGS_PER_EMAIL_DAILY: number;
  REGISTRATIONS_PER_EMAIL_HOURLY: number;
  INVITE_QUOTA_NEW_ORG_DAYS: number;
  INVITE_QUOTA_NEW_ORG_DAILY: number;
  INVITE_QUOTA_NEW_ORGS_HOURLY: number;
  SOURCE_COMMIT?: string;
}

/** One social sign-in provider's client registration. */
export interface OAuthClientConfig {
  clientId: string;
  clientSecret: string;
  tenant?: string;
  /** Endpoint overrides (tests, sovereign clouds). */
  endpoints?: Partial<{ authorize: string; token: string; userinfo: string; emails: string }>;
}
/** The social sign-in providers that are set up. */
export type OAuthConfig = Partial<Record<"google" | "microsoft" | "github", OAuthClientConfig>>;

/**
 * Whether the development settings (the known session key and key-encryption key, the developer
 * sign-in, private and plain-http addresses for outbound calls) may hold: the rule for development
 * keys the portal and the admin console share (dev-keys.ts, docs/development-keys.md). Here
 * the places are the database, Redis and the web app's and the API's addresses. A server must say
 * NODE_ENV=production (a missing NODE_ENV must not open the developer settings on a staging
 * server).
 */
export function localDevelopment(env: NodeJS.ProcessEnv): boolean {
  return developmentKeysAllowed({
    mode: env.NODE_ENV,
    databases: [env.DATABASE_URL || "postgres://localhost/academy"],
    redis: [env.REDIS_URL || "redis://localhost:6379"],
    origins: [env.PUBLIC_WEB_URL || "http://localhost:3000", env.PUBLIC_API_URL || "http://localhost:4000"],
  });
}

/** Refuses a server without NODE_ENV=production, and production with development secrets or switches. */
export function checkServer(parsed: ServerEnv, env: NodeJS.ProcessEnv) {
  if (parsed.NODE_ENV !== "production" && !localDevelopment(env)) {
    throw new Error(notOneMachine(env.NODE_ENV));
  }
  // The database and Redis past this machine only with a checked certificate (ADR 0615).
  checkConnectionTls(parsed);
  if (parsed.NODE_ENV === "production") {
    if (parsed.JWT_SECRET === DEV_JWT_SECRET) throw new Error("JWT_SECRET must be set in production");
    // The email directory's pepper is a key of its own (ADR 0619); deploy/app-update.sh writes an older server's once.
    if (!parsed.IDENTITY_PEPPER)
      throw new Error("IDENTITY_PEPPER must be set in production (the update writes it once: docs/configuration.md)");
    if (parsed.AUTH_MODE === "dev") throw new Error("AUTH_MODE=dev is not allowed in production");
    if (parsed.COMMONS_FETCH_ALLOW_PRIVATE)
      throw new Error("COMMONS_FETCH_ALLOW_PRIVATE is for tests only, not in production");
  }
}

const mailKeyOf = (parsed: SignInEnv) =>
  parsed.MAIL_SETTINGS_KEY ? Buffer.from(parsed.MAIL_SETTINGS_KEY, "base64") : null;

/** A mail key, when set, is 32 bytes. */
export function checkMailKey(parsed: SignInEnv) {
  const mailKey = mailKeyOf(parsed);
  if (mailKey && mailKey.length !== 32)
    throw new Error("MAIL_SETTINGS_KEY must be base64 of 32 bytes (the admin console's ADR 0003)");
  // Production without the mail key starts (ADR 0455): the services log an error and every send says why.
}

/** `env` to `authMode`: where the API listens, its database and Redis, and its sessions. */
export function serverSettings(parsed: ServerEnv) {
  return {
    env: parsed.NODE_ENV,
    host: parsed.HOST,
    port: parsed.PORT,
    trustProxy: parsed.TRUST_PROXY.trim() === "none" ? false : parsed.TRUST_PROXY,
    databaseUrl: parsed.DATABASE_URL,
    databaseCaFile: parsed.DATABASE_SSL_CA_FILE,
    redisUrl: parsed.REDIS_URL,
    redisCaFile: parsed.REDIS_TLS_CA_FILE,
    /** One key per purpose, derived from JWT_SECRET (ADR 0619): the only way the code reaches that secret. */
    keys: new PurposeKeys(parsed.JWT_SECRET),
    jwtTtl: parsed.JWT_TTL,
    authMode: parsed.AUTH_MODE,
  };
}

/** `contact` to `googleApis`: contacts, mail, sign-in, sign-up limits and the identity providers' addresses. */
export function signInSettings(parsed: SignInEnv) {
  return {
    /** The inbox for data requests: the console's Operator page (operator/settings.ts); null: the operator's email. */
    contact: { email: null as string | null },
    /** Notices about content (ADR 0332): the organisation's days to decide before the platform's team takes over. */
    contentNotices: { organisationDays: parsed.CONTENT_NOTICE_ORGANISATION_DAYS },
    /** Where vulnerabilities are reported (ADR 0322); null: no security.txt. */
    securityContact: null as string | null,
    mail: {
      from: parsed.MAIL_FROM,
      /** MAIL_SETTINGS_KEY: opens the console's sealed SMTP password and Microsoft 365 secret. */
      key: mailKeyOf(parsed),
    },
    /** IDENTITY_PEPPER; in development without it the value servers had before ADR 0619. */
    identityPepper: parsed.IDENTITY_PEPPER ?? oldIdentityPepper(parsed.JWT_SECRET),
    /** The platform's sign-in apps: the console's (operator/settings.ts, platform_oauth_apps); none until it has them. */
    oauth: {} as OAuthConfig,
    /** Endpoint overrides per provider (OAUTH_ENDPOINTS), given to the console's apps. */
    oauthEndpoints: parseEndpoints(parsed.OAUTH_ENDPOINTS),
    corsOrigins: parsed.CORS_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),

    allowSignup: parsed.ALLOW_SIGNUP,
    signupLimits: {
      orgsPerIpHourly: parsed.SIGNUP_ORGS_PER_IP_HOURLY,
      orgsPerEmailDaily: parsed.SIGNUP_ORGS_PER_EMAIL_DAILY,
      registrationsPerEmailHourly: parsed.REGISTRATIONS_PER_EMAIL_HOURLY,
    },
    invites: {
      newOrgDays: parsed.INVITE_QUOTA_NEW_ORG_DAYS,
      newOrgDaily: parsed.INVITE_QUOTA_NEW_ORG_DAILY,
      newOrgsHourly: parsed.INVITE_QUOTA_NEW_ORGS_HOURLY,
    },
    source: { url: null as string | null, commit: parsed.SOURCE_COMMIT ?? null },
    /** Company sign-in issuers must use https; only tests run a local http issuer. */
    ssoAllowHttp: false as boolean,
    /** What sign-in providers' id_tokens may be signed with (OIDC_ID_TOKEN_ALGORITHMS; ADR 0623): asymmetric only. */
    oidcIdTokenAlgorithms: oidcIdTokenAlgorithms(parsed.OIDC_ID_TOKEN_ALGORITHMS),
    /** Microsoft sign-in and Graph, for syncing teams from Entra groups (tests run their own). */
    msGraph: defaultGraphEndpoints as GraphEndpoints,
    /** The Bot Framework, for the knowledge bot in Teams (tests run their own). */
    msBot: defaultBotFramework as BotFrameworkEndpoints,
    /** Slack's Web API and OAuth page, for the platform's Slack app (tests run their own). */
    slack: defaultSlackEndpoints as SlackEndpoints,
    /** Google's token endpoint and Directory API, for syncing teams from Workspace groups (tests run their own). */
    googleApis: defaultGoogleEndpoints as GoogleEndpoints,
  };
}

const Endpoint = z.object({ authorize: z.url(), token: z.url(), userinfo: z.url(), emails: z.url() }).partial();
const Endpoints = z.object({ google: Endpoint, microsoft: Endpoint, github: Endpoint }).partial();

function parseEndpoints(raw: string) {
  try {
    return Endpoints.parse(JSON.parse(raw));
  } catch {
    throw new Error('OAUTH_ENDPOINTS must be JSON like {"github":{"authorize":"https://…","token":"https://…"}}');
  }
}
