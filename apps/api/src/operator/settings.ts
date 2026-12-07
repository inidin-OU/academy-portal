import type { Config, OAuthConfig } from "../config.js";
import type { Sql } from "../db/client.js";

/**
 * The operator's settings the admin console keeps in `platform_settings` and its own tables, laid over
 * the defaults in `config` (the console's defaults; no longer read from this server's environment). The call sites keep reading `config`: {@link refreshOperatorSettings}
 * writes the console's value into it at start and every minute (services.ts), and puts the default back
 * when the console's row is missing or unsound. The portal writes none of these rows: the console
 * took the environment's former values over once (its `settings-import-cli`) and edits them.
 */
interface OperatorSetting<T> {
  /** The row's key in `platform_settings`. */
  key: string;
  /** The value as `config` holds it now (the default, before the first refresh). */
  read(config: Config): T;
  /** The stored value made sound against the start value; null when it can't be used. */
  parse(value: unknown, start: T): T | null;
  write(config: Config, value: T): void;
}

const euros = (n: unknown, fallback: number) => (typeof n === "number" && n >= 0 && n <= 1000 ? n : fallback);

/**
 * The source agent of the topic kits (ADR 0228, 0231; console: Settings → Course factory): what its
 * verify and scout jobs may spend a month. Switched off, both budgets count as zero, so it starts no
 * new job (KitSourceChecker reads `config.commons` on each round).
 */
const sourceAgent: OperatorSetting<{ verifyMonthlyEur: number; scoutMonthlyEur: number }> = {
  key: "sourceAgent",
  read: (c) => ({ verifyMonthlyEur: c.commons.verifyMonthlyEur, scoutMonthlyEur: c.commons.scoutMonthlyEur }),
  parse(value, start) {
    if (!value || typeof value !== "object") return null;
    const v = value as Record<string, unknown>;
    if (v.enabled === false) return { verifyMonthlyEur: 0, scoutMonthlyEur: 0 };
    return {
      verifyMonthlyEur: euros(v.verifyMonthlyEur, start.verifyMonthlyEur),
      scoutMonthlyEur: euros(v.scoutMonthlyEur, start.scoutMonthlyEur),
    };
  },
  write(c, v) {
    c.commons.verifyMonthlyEur = v.verifyMonthlyEur;
    c.commons.scoutMonthlyEur = v.scoutMonthlyEur;
  },
};

/** A whole number from `min` to `max`. */
const whole = (min: number, max: number) => (n: unknown) =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max;

/** One field of a setting: its name in the row, where it is in `config`, and what a sound value is. */
type Field = [
  stored: string,
  get: (c: Config) => unknown,
  set: (c: Config, v: never) => void,
  sound: (v: unknown) => boolean,
];

/** A setting whose fields each lay over one value of `config`; an unsound field keeps the start value. */
function byFields(key: string, fields: readonly Field[]): OperatorSetting<Record<string, unknown>> {
  return {
    key,
    read: (c) => Object.fromEntries(fields.map(([k, get]) => [k, get(c)])),
    parse(value, start) {
      if (!value || typeof value !== "object") return null;
      const v = value as Record<string, unknown>;
      return Object.fromEntries(fields.map(([k, , , sound]) => [k, sound(v[k]) ? v[k] : start[k]]));
    },
    write: (c, v) => {
      for (const [k, , set] of fields) set(c, v[k] as never);
    },
  };
}

/**
 * What an organisation gets unless the console sets it its own (ADR 0022; console: Settings → Defaults):
 * AI tokens a day and requests per person and minute, knowledge documents held, MB of their passages and
 * files read a day. The objects stay the same (the AI gateway and the knowledge routes hold them).
 */
const organisationDefaults = byFields("organisationDefaults", [
  ["aiDailyTokens", (c) => c.ai.dailyTokenBudget, (c, v) => (c.ai.dailyTokenBudget = v), whole(1, 1e9)],
  [
    "aiUserRequestsPerMinute",
    (c) => c.ai.userRequestsPerMinute,
    (c, v) => (c.ai.userRequestsPerMinute = v),
    whole(1, 10_000),
  ],
  [
    "knowledgeDocuments",
    (c) => c.knowledge.limits.documents,
    (c, v) => (c.knowledge.limits.documents = v),
    whole(1, 1e7),
  ],
  [
    "knowledgeStorageMb",
    (c) => c.knowledge.limits.storageMb,
    (c, v) => (c.knowledge.limits.storageMb = v),
    whole(1, 1e7),
  ],
  [
    "knowledgeFileReadsPerDay",
    (c) => c.knowledge.limits.fileReadsPerDay,
    (c, v) => (c.knowledge.limits.fileReadsPerDay = v),
    whole(1, 1e7),
  ],
]);

/**
 * Who may run code and how much (ADR 0215; console: Settings → Defaults): free learners always, never
 * or once a remote node of the shared pool is up (auto), runs a person may start a day and have at once.
 */
const EXTERNAL = ["true", "false", "auto"];
const labPolicy = byFields("labPolicy", [
  [
    "externalLearners",
    (c) => c.labs.externalLearners,
    (c, v) => (c.labs.externalLearners = v),
    (v) => EXTERNAL.includes(v as string),
  ],
  ["dailyRunsPerUser", (c) => c.labs.dailyRunsPerUser, (c, v) => (c.labs.dailyRunsPerUser = v), whole(1, 100_000)],
  ["maxActivePerUser", (c) => c.labs.maxActivePerUser, (c, v) => (c.labs.maxActivePerUser = v), whole(1, 10_000)],
]);

/**
 * Whose public courses the start page and the catalogue show (console: Settings → Defaults): one
 * organisation's address name, or null for every organisation's, which wins over the default too.
 */
const publicCatalog = byFields("publicCatalogOrg", [
  [
    "slug",
    (c) => c.publicCatalogOrg ?? null,
    (c, v) => (c.publicCatalogOrg = v ?? undefined),
    (v) => v === null || (typeof v === "string" && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(v)),
  ],
]);

/**
 * The operator's addresses in its row of platform_operator (console: Operator): the inbox for data
 * requests, the security contact (security.txt) and the source code's address. An empty column keeps
 * it unset; the call sites fall back to the operator's email.
 */
const text = (v: unknown) => typeof v === "string" && v !== "";
const OPERATOR_ROW = "platform_operator";
const operatorAddresses = byFields(OPERATOR_ROW, [
  ["contactEmail", (c) => c.contact.email, (c, v) => (c.contact.email = v), text],
  ["securityContact", (c) => c.securityContact, (c, v) => (c.securityContact = v), text],
  ["sourceCodeUrl", (c) => c.source.url, (c, v) => (c.source.url = v), text],
]);

/** The operator's row, or nothing before the console's migration 0025 made its columns (or without a row). */
async function operatorRow(sql: Sql): Promise<Record<string, unknown> | null> {
  try {
    const [row] = await sql<Record<string, unknown>[]>`
      select contact_email, security_contact, source_code_url from platform_operator where id`;
    return row ?? null;
  } catch {
    return null;
  }
}

/**
 * The platform's sign-in apps at Google, Microsoft and GitHub (console: Settings → Sign-up and
 * sign-in; platform.platform_oauth_apps, the secret sealed with the console's key). A provider the
 * console has no app for has none; the switches stay the setting `oauth`.
 * The same object is changed: the sign-in routes' OAuthClients hold it.
 */
const PROVIDERS = ["google", "microsoft", "github"] as const;
const OAUTH_ROWS = "platform_oauth_apps";
type StoredApp = { clientId: string; clientSecret: string; tenant: string | null };
const oauthApps: OperatorSetting<OAuthConfig> = {
  key: OAUTH_ROWS,
  read: (c) => ({ ...c.oauth }),
  parse(value, start) {
    const rows = value as Partial<Record<(typeof PROVIDERS)[number], StoredApp>>;
    const out: OAuthConfig = { ...start };
    for (const p of PROVIDERS) {
      const r = rows[p];
      if (!r) continue;
      out[p] = {
        clientId: r.clientId,
        clientSecret: r.clientSecret,
        ...(p === "microsoft" ? { tenant: r.tenant ?? "common" } : {}),
      };
    }
    return out;
  },
  write(c, v) {
    // The endpoint overrides (OAUTH_ENDPOINTS: sovereign clouds, test doubles) go with every app.
    for (const p of PROVIDERS) {
      const app = v[p];
      const endpoints = app?.endpoints ?? c.oauthEndpoints[p];
      c.oauth[p] = app && (endpoints ? { ...app, endpoints } : app);
    }
  },
};

/** The apps whose secret opens with this server's keys; nothing before the console's migration 0027 made the table. */
async function oauthRows(sql: Sql, open?: (sealed: Buffer) => string): Promise<Record<string, StoredApp> | null> {
  if (!open) return null;
  let rows: { provider: string; clientId: string; clientSecret: Buffer; tenant: string | null }[];
  try {
    rows = await sql`select provider, client_id, client_secret, tenant from platform_oauth_apps`;
  } catch {
    return null;
  }
  const out: Record<string, StoredApp> = {};
  for (const r of rows) {
    try {
      out[r.provider] = { clientId: r.clientId, clientSecret: open(r.clientSecret), tenant: r.tenant };
    } catch {
      // Sealed under a key this server doesn't have: no app for that provider.
    }
  }
  return out;
}

/** A setting in the list (each has its own value type). */
const listed = <T>(s: OperatorSetting<T>) => s as unknown as OperatorSetting<unknown>;
const SETTINGS: readonly OperatorSetting<unknown>[] = [
  listed(sourceAgent),
  listed(organisationDefaults),
  listed(labPolicy),
  listed(publicCatalog),
  listed(operatorAddresses),
  listed(oauthApps),
];
/** The keys of platform_settings read here (the operator's row and the sign-in apps are read apart). */
export const OPERATOR_SETTING_KEYS = SETTINGS.map((s) => s.key).filter((k) => k !== OPERATOR_ROW && k !== OAUTH_ROWS);

/** Each config's start values, taken at its first refresh. */
const starts = new WeakMap<Config, Map<string, unknown>>();

/**
 * Reads the console's rows and lays them over `config` (the start values where a row is missing).
 * `keys` opens a secret the console sealed (LocalKms); without it the sign-in apps stay.
 */
export async function refreshOperatorSettings(
  sql: Sql,
  config: Config,
  keys?: { openSecret(sealed: Buffer): string },
): Promise<void> {
  let start = starts.get(config);
  if (!start) {
    start = new Map(SETTINGS.map((s) => [s.key, s.read(config)]));
    starts.set(config, start);
  }
  const rows = await sql<{ key: string; value: unknown }[]>`
    select key, value from platform_settings where key = any(${OPERATOR_SETTING_KEYS})`;
  const stored = new Map<string, unknown>(rows.map((r) => [r.key, r.value]));
  const operator = await operatorRow(sql);
  if (operator) stored.set(OPERATOR_ROW, operator);
  const apps = await oauthRows(sql, keys && ((b) => keys.openSecret(b)));
  if (apps) stored.set(OAUTH_ROWS, apps);
  for (const s of SETTINGS) {
    const base = start.get(s.key);
    s.write(config, (stored.has(s.key) ? s.parse(stored.get(s.key), base) : null) ?? base);
  }
}
