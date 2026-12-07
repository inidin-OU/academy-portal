import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig, type Config } from "../src/config.js";
import { OPERATOR_SETTING_KEYS, refreshOperatorSettings } from "../src/operator/settings.js";
import { createTestApp, type TestContext } from "./helpers.js";

/**
 * The operator's settings the admin console keeps in platform_settings: laid over the
 * defaults in the configuration (the console's defaults), which come back when the console's row goes or
 * is unsound. The environment's variables of these settings are not read.
 */
let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestApp();
});

afterAll(async () => {
  await ctx.services.sql`delete from platform_settings where key = any(${OPERATOR_SETTING_KEYS})`;
  await ctx.close();
});

const set = async (key: string, value: unknown) => {
  await ctx.services.sql`
    insert into platform_settings (key, value) values (${key}, ${ctx.services.sql.json(value as never)})
    on conflict (key) do update set value = excluded.value
  `;
  await refreshOperatorSettings(ctx.services.sql, ctx.config);
};
const drop = async (key: string) => {
  await ctx.services.sql`delete from platform_settings where key = ${key}`;
  await refreshOperatorSettings(ctx.services.sql, ctx.config);
};

describe("the operator's settings", () => {
  it("source agent: the console's budgets, zero while it is off, the default without a row", async () => {
    await drop("sourceAgent");
    const env = { ...ctx.config.commons };
    await set("sourceAgent", { enabled: true, verifyMonthlyEur: 12.5, scoutMonthlyEur: 0 });
    expect(ctx.config.commons).toMatchObject({ verifyMonthlyEur: 12.5, scoutMonthlyEur: 0 });
    await set("sourceAgent", { enabled: false, verifyMonthlyEur: 12.5, scoutMonthlyEur: 3 });
    expect(ctx.config.commons).toMatchObject({ verifyMonthlyEur: 0, scoutMonthlyEur: 0 });
    // An unsound budget keeps the default; a row that isn't an object, both.
    await set("sourceAgent", { enabled: true, verifyMonthlyEur: -1, scoutMonthlyEur: 4 });
    expect(ctx.config.commons).toMatchObject({ verifyMonthlyEur: env.verifyMonthlyEur, scoutMonthlyEur: 4 });
    await set("sourceAgent", "yes");
    expect(ctx.config.commons).toMatchObject({
      verifyMonthlyEur: env.verifyMonthlyEur,
      scoutMonthlyEur: env.scoutMonthlyEur,
    });
    await drop("sourceAgent");
    expect(ctx.config.commons).toMatchObject({
      verifyMonthlyEur: env.verifyMonthlyEur,
      scoutMonthlyEur: env.scoutMonthlyEur,
    });
  });

  it("organisations' defaults: field by field over the defaults, in the objects the services hold", async () => {
    await drop("organisationDefaults");
    const ai = ctx.config.ai;
    const limits = ctx.config.knowledge.limits;
    const env = { tokens: ai.dailyTokenBudget, rpm: ai.userRequestsPerMinute, ...limits };
    await set("organisationDefaults", {
      aiDailyTokens: 750_000,
      aiUserRequestsPerMinute: 7,
      knowledgeDocuments: 40,
      knowledgeStorageMb: 0,
      knowledgeFileReadsPerDay: 12.5,
    });
    // The same objects (the AI gateway and the knowledge routes keep them), the sound fields changed.
    expect(ctx.config.ai).toBe(ai);
    expect(ctx.config.knowledge.limits).toBe(limits);
    expect(ai).toMatchObject({ dailyTokenBudget: 750_000, userRequestsPerMinute: 7 });
    expect(limits).toEqual({ documents: 40, storageMb: env.storageMb, fileReadsPerDay: env.fileReadsPerDay });
    await drop("organisationDefaults");
    expect(ai).toMatchObject({ dailyTokenBudget: env.tokens, userRequestsPerMinute: env.rpm });
    expect(limits).toEqual({
      documents: env.documents,
      storageMb: env.storageMb,
      fileReadsPerDay: env.fileReadsPerDay,
    });
  });

  it("lab policy: who runs code and how much, the default without a row", async () => {
    await drop("labPolicy");
    const env = { ...ctx.config.labs };
    await set("labPolicy", { externalLearners: "false", dailyRunsPerUser: 40, maxActivePerUser: 0 });
    expect(ctx.config.labs).toMatchObject({
      externalLearners: "false",
      dailyRunsPerUser: 40,
      maxActivePerUser: env.maxActivePerUser,
    });
    await set("labPolicy", { externalLearners: "sometimes", dailyRunsPerUser: 40, maxActivePerUser: 2 });
    expect(ctx.config.labs).toMatchObject({ externalLearners: env.externalLearners, maxActivePerUser: 2 });
    await drop("labPolicy");
    expect(ctx.config.labs).toMatchObject({
      externalLearners: env.externalLearners,
      dailyRunsPerUser: env.dailyRunsPerUser,
      maxActivePerUser: env.maxActivePerUser,
    });
  });
});

/**
 * Every variable the console imports (its settings-import.ts) and where it lands: the console's
 * test/operator-settings.test.ts has the same table and checks the import writes these fields.
 * Here: a row with these fields gives the config the same value as the variable did.
 */
const LANDS: Record<string, [key: string, field: string, value: unknown, at: (c: Config) => unknown]> = {
  KIT_VERIFY_MONTHLY_EUR: ["sourceAgent", "verifyMonthlyEur", 7.5, (c) => c.commons.verifyMonthlyEur],
  KIT_SCOUT_MONTHLY_EUR: ["sourceAgent", "scoutMonthlyEur", 0, (c) => c.commons.scoutMonthlyEur],
  AI_DAILY_TOKEN_BUDGET: ["organisationDefaults", "aiDailyTokens", 3_000_000, (c) => c.ai.dailyTokenBudget],
  AI_USER_RPM: ["organisationDefaults", "aiUserRequestsPerMinute", 9, (c) => c.ai.userRequestsPerMinute],
  KNOWLEDGE_DEFAULT_MAX_DOCUMENTS: [
    "organisationDefaults",
    "knowledgeDocuments",
    100,
    (c) => c.knowledge.limits.documents,
  ],
  KNOWLEDGE_DEFAULT_MAX_STORAGE_MB: [
    "organisationDefaults",
    "knowledgeStorageMb",
    200,
    (c) => c.knowledge.limits.storageMb,
  ],
  KNOWLEDGE_DEFAULT_MAX_FILE_READS: [
    "organisationDefaults",
    "knowledgeFileReadsPerDay",
    300,
    (c) => c.knowledge.limits.fileReadsPerDay,
  ],
  LAB_EXTERNAL_LEARNERS: ["labPolicy", "externalLearners", "true", (c) => c.labs.externalLearners],
  LAB_DAILY_RUNS_PER_USER: ["labPolicy", "dailyRunsPerUser", 50, (c) => c.labs.dailyRunsPerUser],
  LAB_MAX_ACTIVE_PER_USER: ["labPolicy", "maxActivePerUser", 4, (c) => c.labs.maxActivePerUser],
  PUBLIC_CATALOG_ORG: ["publicCatalogOrg", "slug", "catalog-org", (c) => c.publicCatalogOrg],
  // The operator's row (platform_operator) rather than platform_settings.
  CONTACT_EMAIL: ["platform_operator", "contact_email", "requests@operator.test", (c) => c.contact.email],
  SECURITY_CONTACT: ["platform_operator", "security_contact", "https://operator.test/report", (c) => c.securityContact],
  SOURCE_CODE_URL: ["platform_operator", "source_code_url", "https://git.operator.test/academy", (c) => c.source.url],
};

/** The operator's addresses as the test operator has them, put back after each test. */
const OPERATOR_BEFORE = {
  contact_email: null,
  security_contact: null,
  source_code_url: "https://git.example.org/test/academy",
};
const operator = async (columns: Record<string, string | null>) => {
  await ctx.services.sql`update platform_operator set ${ctx.services.sql(columns)} where id`;
  await refreshOperatorSettings(ctx.services.sql, ctx.config);
};

describe("the console's import", () => {
  it("gives every imported variable's value back through its row, and the variable itself is read no more", async () => {
    const env = Object.fromEntries(Object.entries(LANDS).map(([variable, [, , value]]) => [variable, String(value)]));
    const fromEnv = loadConfig({ ...process.env, ...env });
    const defaults = loadConfig({ ...process.env });
    const rows: Record<string, Record<string, unknown>> = { sourceAgent: { enabled: true } };
    for (const [key, field, value] of Object.values(LANDS)) rows[key] = { ...rows[key], [field]: value };
    const { platform_operator: columns, ...settings } = rows;
    for (const [key, value] of Object.entries(settings)) await set(key, value);
    await operator(columns as Record<string, string>);
    for (const [variable, [, , value, at]] of Object.entries(LANDS)) {
      expect([variable, at(fromEnv)]).toEqual([variable, at(defaults)]);
      expect([variable, at(ctx.config)]).toEqual([variable, value]);
    }
    for (const key of Object.keys(settings)) await drop(key);
    await operator(OPERATOR_BEFORE);
  });
});

describe("the operator's addresses and the public catalogue", () => {
  it("are the console's where it set them, the defaults where it left them empty", async () => {
    await operator({ contact_email: null, security_contact: null, source_code_url: null });
    const env = {
      contact: ctx.config.contact.email,
      security: ctx.config.securityContact,
      source: ctx.config.source.url,
    };
    await operator({ contact_email: "inbox@operator.test", security_contact: null, source_code_url: null });
    expect(ctx.config.contact.email).toBe("inbox@operator.test");
    expect(ctx.config.securityContact).toBe(env.security);
    expect(ctx.config.source.url).toBe(env.source);
    // security.txt reads it live: the console's contact, then the operator's email.
    await operator({ contact_email: null, security_contact: "security@operator.test", source_code_url: null });
    const txt = await ctx.app.inject({ method: "GET", url: "/v1/security.txt" });
    expect(txt.body).toContain("Contact: mailto:security@operator.test");
    await operator(OPERATOR_BEFORE);
    expect(ctx.config.contact.email).toBe(env.contact);
    expect(ctx.config.securityContact).toBe(env.security);
  });

  it("public catalogue: an organisation, or every organisation's (null) over the default", async () => {
    await drop("publicCatalogOrg");
    const env = ctx.config.publicCatalogOrg;
    await set("publicCatalogOrg", { slug: "catalog-org" });
    expect(ctx.config.publicCatalogOrg).toBe("catalog-org");
    await set("publicCatalogOrg", { slug: null });
    expect(ctx.config.publicCatalogOrg).toBeUndefined();
    await set("publicCatalogOrg", { slug: "Not A Slug" });
    expect(ctx.config.publicCatalogOrg).toBe(env);
    await drop("publicCatalogOrg");
    expect(ctx.config.publicCatalogOrg).toBe(env);
  });
});

describe("the platform's sign-in apps", () => {
  const refresh = () => refreshOperatorSettings(ctx.services.sql, ctx.config, ctx.services.kms);
  const app = async (provider: string, clientId: string, secret: string, tenant: string | null = null) => {
    await ctx.services.sql`
      insert into platform_oauth_apps (provider, client_id, client_secret, tenant)
      values (${provider}, ${clientId}, ${ctx.services.kms.sealConsoleSecret(secret)}, ${tenant})
      on conflict (provider) do update set client_id = excluded.client_id, client_secret = excluded.client_secret, tenant = excluded.tenant`;
  };

  it("are the console's apps where it has one, none elsewhere, in the object the sign-in holds", async () => {
    await ctx.services.sql`delete from platform_oauth_apps`;
    await refresh();
    const oauth = ctx.config.oauth;
    const env = { ...oauth };
    await app("google", "g-id", "g-secret");
    await app("microsoft", "m-id", "m-secret");
    await refresh();
    expect(ctx.config.oauth).toBe(oauth);
    expect(oauth.google).toMatchObject({ clientId: "g-id", clientSecret: "g-secret" });
    expect(oauth.microsoft).toMatchObject({ clientId: "m-id", clientSecret: "m-secret", tenant: "common" });
    expect(oauth.github).toEqual(env.github);
    // A secret this server can't open: no app for it.
    await ctx.services
      .sql`update platform_oauth_apps set client_secret = ${Buffer.from("CK1\0")} where provider = 'google'`;
    await refresh();
    expect(oauth.google).toEqual(env.google);
    // Without a way to open secrets the console's apps aren't read: the start values hold.
    await refreshOperatorSettings(ctx.services.sql, ctx.config);
    expect(oauth).toEqual(env);
    await ctx.services.sql`delete from platform_oauth_apps`;
    await refresh();
    expect(oauth).toEqual(env);
  });

  it("give what the portal's OAUTH_* gave, which is read no more", async () => {
    const env = {
      OAUTH_GOOGLE_CLIENT_ID: "google-id",
      OAUTH_GOOGLE_CLIENT_SECRET: "google-secret",
      OAUTH_MICROSOFT_CLIENT_ID: "microsoft-id",
      OAUTH_MICROSOFT_CLIENT_SECRET: "microsoft-secret",
      OAUTH_MICROSOFT_TENANT: "organizations",
      OAUTH_GITHUB_CLIENT_ID: "github-id",
      OAUTH_GITHUB_CLIENT_SECRET: "github-secret",
    };
    expect(loadConfig({ ...process.env, ...env }).oauth).toEqual({});
    // As the console's import writes them (its test/operator-settings.test.ts).
    await app("google", "google-id", "google-secret");
    await app("microsoft", "microsoft-id", "microsoft-secret", "organizations");
    await app("github", "github-id", "github-secret");
    await refresh();
    expect(ctx.config.oauth).toEqual({
      google: { clientId: "google-id", clientSecret: "google-secret" },
      microsoft: { clientId: "microsoft-id", clientSecret: "microsoft-secret", tenant: "organizations" },
      github: { clientId: "github-id", clientSecret: "github-secret" },
    });
    await ctx.services.sql`delete from platform_oauth_apps`;
    await refresh();
  });
});
