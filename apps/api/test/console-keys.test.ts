import { createCipheriv, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CONSOLE_COLUMNS, describeRekey, rekeyConsoleSecrets } from "../src/crypto/console-keys.js";
import { LocalKms, isConsoleSealed, open, openConsole, seal, sealConsole } from "../src/crypto/kms.js";
import { withTenant } from "../src/db/client.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** The admin console's own key (ADR 0442): sealing, opening by prefix, rekeying there and back. */
let ctx: TestContext;
let keys: { masterKey: Buffer; consoleKey: Buffer };
beforeAll(async () => {
  ctx = await createTestApp();
  keys = { masterKey: ctx.config.kmsMasterKey, consoleKey: ctx.config.consoleKmsKey };
});
afterAll(async () => {
  await ctx?.close();
});

const masterSealed = (v: string) => seal(keys.masterKey, Buffer.from(v, "utf8"), "secret");

describe("the two keys", () => {
  it("seals the console's secrets with its key and opens both forms", () => {
    const kms = new LocalKms(keys.masterKey, keys.consoleKey);
    const mine = kms.sealConsoleSecret("whsec_console");
    expect(isConsoleSealed(mine)).toBe(true);
    expect(kms.openSecret(mine)).toBe("whsec_console");
    expect(openConsole(keys.consoleKey, mine)).toBe("whsec_console");
    // The master key alone opens none of the console's values …
    expect(() => new LocalKms(keys.masterKey).openSecret(mine)).toThrow();
    // … and the console's key none of the portal's own secrets.
    const own = kms.sealSecret("totp-secret");
    expect(isConsoleSealed(own)).toBe(false);
    expect(kms.openSecret(own)).toBe("totp-secret");
    expect(() => openConsole(keys.consoleKey, Buffer.concat([Buffer.from("CK1"), own]))).toThrow();
  });

  it("refuses the same key twice and keys of the wrong length", () => {
    expect(() => new LocalKms(keys.masterKey, keys.masterKey)).toThrow(/differ/);
    expect(() => new LocalKms(keys.masterKey, randomBytes(16))).toThrow(/32 bytes/);
  });

  it("opens a master-sealed value whose iv happens to start with CK1", () => {
    // Made by hand: the iv the random one would be once in 2^24 values.
    const iv = Buffer.concat([Buffer.from("CK1"), randomBytes(9)]);
    const cipher = createCipheriv("aes-256-gcm", keys.masterKey, iv);
    cipher.setAAD(Buffer.from("secret"));
    const body = Buffer.concat([cipher.update("lucky", "utf8"), cipher.final()]);
    const v = Buffer.concat([iv, cipher.getAuthTag(), body]);
    expect(isConsoleSealed(v)).toBe(true);
    expect(new LocalKms(keys.masterKey, keys.consoleKey).openSecret(v)).toBe("lucky");
  });

  it("without the console's key seals as before", () => {
    const old = new LocalKms(keys.masterKey);
    expect(isConsoleSealed(old.sealConsoleSecret("x"))).toBe(false);
    expect(old.hasConsoleKey).toBe(false);
  });
});

describe("the portal and the console seal alike (ADR 0464)", () => {
  // A message body as the console's code seals it (CK1 | iv | tag | ciphertext, AAD "console-secret"), made once with
  // a fixed iv and key; the console's own test opens the same bytes with its code (test/console-keys.test.ts there).
  const vector =
    "434b31010101010101010101010101a54080782707aa02fe012885eae707abfd15e01733a6a61e70627fb48afaf233d3b7a0af97e014b3ccc16cf548b876f2d1f8957652b088a0125d3089";
  it("opens what the console sealed (platform_messages.body), with the console's key", () => {
    const bytes = Buffer.from(vector, "hex");
    expect(isConsoleSealed(bytes)).toBe(true);
    expect(openConsole(Buffer.alloc(32, 9), bytes)).toBe("Dear Anna, your order is ready. – the team");
    // And the portal's own seal has the layout the console opens.
    const mine = sealConsole(Buffer.alloc(32, 9), "x");
    expect(mine.subarray(0, 3).toString()).toBe("CK1");
    expect(mine.length).toBe(3 + 12 + 16 + 1);
  });
});

describe("console-keys rekey and back", () => {
  it("names every console column that exists in the schema", async () => {
    for (const c of CONSOLE_COLUMNS) {
      const [r] = await ctx.services.sql<{ ok: boolean }[]>`
        select exists (select from information_schema.columns where table_name = ${c.table} and column_name = ${c.column}) as ok`;
      expect(r!.ok, `${c.table}.${c.column}`).toBe(true);
    }
  });

  it("names every sealed column of the operator's tables, in either schema (wave 2a, ADR 0459)", async () => {
    const sql = ctx.services.sql;
    // Wave 2a's tables, which the console owns in `platform` once moved and which hold bytea or sealed text.
    const tables = [
      "platform_stripe",
      "platform_stripe_state",
      "platform_mollie",
      "platform_mangopay",
      "platform_adyen",
      "platform_viva",
      "platform_marketplace",
      "marketplace_tax_rates",
      "platform_deepl",
      "platform_slack",
      "platform_mascot",
      "platform_mascot_files",
      "platform_proxies",
      "platform_proxy_settings",
      "platform_proxy_uses",
      "platform_retention_plan",
      "platform_retention_runs",
      "platform_content_credentials_samples",
      "companion_models",
      "companion_catalog_keys",
      "companion_catalog_state",
      "companion_policy_profiles",
      "companion_model_cleanup",
      "commons_trust_list",
      "commons_api_sources",
      "search_connections",
      "course_features",
      "search_usage",
    ];
    // The columns of bytea (or, for search_connections.api_key, sealed text) that are NOT the console's secrets:
    const notSecrets: Record<string, string> = {
      "companion_catalog_keys.private_key":
        "the learning app's catalogue signing key: sealed with the master key by the portal, which alone opens it",
      "platform_content_credentials_samples.data": "a signed sample file, public",
      "platform_mascot_files.bytes": "a picture of the mascot, public",
    };
    const columns = await sql<{ table: string; column: string }[]>`
      select table_name as table, column_name as column from information_schema.columns
      where table_schema = any (current_schemas(false)) and table_name = any (${tables}) and (data_type = 'bytea' or column_name = 'api_key')`;
    expect(columns.length).toBeGreaterThan(20);
    const listed = new Set(CONSOLE_COLUMNS.map((c) => `${c.table}.${c.column}`));
    for (const c of columns) {
      const id = `${c.table}.${c.column}`;
      expect(
        listed.has(id) || id in notSecrets,
        `${id} holds sealed values the console writes: name it in CONSOLE_COLUMNS, or say why not`,
      ).toBe(true);
    }
    // And the other way: nothing in the list that wave 2a's tables no longer have.
    const there = new Set(columns.map((c) => `${c.table}.${c.column}`));
    for (const c of CONSOLE_COLUMNS.filter((x) => tables.includes(x.table)))
      expect(there.has(`${c.table}.${c.column}`), `${c.table}.${c.column}`).toBe(true);
  });

  it("finds a table in a later schema of the search path, and only counts what its role may not write", async () => {
    const probe = `ck_probe_${randomBytes(4).toString("hex")}`;
    const role = `${probe}_reader`;
    const sql = ctx.services.sql;
    await sql.unsafe(`
      create schema ${probe};
      create table ${probe}.ck_secret (id int primary key, secret bytea);
      create role ${role} nologin;
      grant usage on schema ${probe}, public to ${role};
      grant select on ${probe}.ck_secret to ${role}`);
    try {
      await sql`insert into ${sql(`${probe}.ck_secret`)} (id, secret) values (1, ${masterSealed("one")}), (2, ${masterSealed("two")})`;
      const columns = [{ table: "ck_secret", column: "secret", encoding: "bytea" as const }];
      // A connection whose path has the table after `public` (the portal's: public, platform).
      const reserved = await sql.reserve();
      try {
        await reserved.unsafe(`set search_path = public, ${probe}`);
        // Without the right to update (the console's table, which the portal's role reads only): counted, left as it is.
        await reserved.unsafe(`set role ${role}`);
        const closed = await rekeyConsoleSecrets(reserved as unknown as typeof sql, keys, "rekey", columns);
        expect(closed.unwritable).toEqual({ "ck_secret.secret": 2 });
        expect(closed.moved).toEqual({});
        expect(describeRekey("rekey", closed)).toMatch(/may not write \(left to the console\): ck_secret\.secret 2/);
        await reserved.unsafe(`reset role`);
        const untouched = await sql<{ secret: Buffer }[]>`select secret from ${sql(`${probe}.ck_secret`)}`;
        expect(untouched.some((r) => isConsoleSealed(r.secret))).toBe(false);
        // As its owner: moved, in the schema where the path finds it.
        const open = await rekeyConsoleSecrets(reserved as unknown as typeof sql, keys, "rekey", columns);
        expect(open.moved).toEqual({ "ck_secret.secret": 2 });
        expect(open.unwritable).toEqual({});
        const rows = await sql<
          { id: number; secret: Buffer }[]
        >`select id, secret from ${sql(`${probe}.ck_secret`)} order by id`;
        expect(rows.map((r) => isConsoleSealed(r.secret))).toEqual([true, true]);
        expect(openConsole(keys.consoleKey, rows[0]!.secret)).toBe("one");
        // And back, in the same schema.
        const back = await rekeyConsoleSecrets(reserved as unknown as typeof sql, keys, "back", columns);
        expect(back.moved).toEqual({ "ck_secret.secret": 2 });
      } finally {
        await reserved.unsafe(`reset role`).catch(() => undefined);
        reserved.release();
      }
    } finally {
      await sql.unsafe(`drop schema ${probe} cascade; drop owned by ${role}; drop role ${role}`);
    }
  });

  it("moves the platform's values to the console's key and back, and leaves organisations' rows alone", async () => {
    const sql = ctx.services.sql;
    const name = `proxy-${randomBytes(4).toString("hex")}`;
    await sql`insert into platform_proxies (name, enabled, proxy_url, proxy_host, monthly_requests, position)
      values (${name}, false, ${masterSealed("http://user:pw@proxy.test:3128")}, 'proxy.test', 100, 999)`;
    const owner = await signup(ctx.app);
    const search = `search-${randomBytes(4).toString("hex")}`;
    await sql`insert into search_connections (tenant_id, vendor, name, api_key, key_hint, position)
      values (null, 'brave', ${search}, ${masterSealed("platform-search-key").toString("base64")}, '…key', 999),
             (${owner.user.tenantId}, 'brave', ${search}, 'enc:v1:not-a-console-value', '…org', 999)`;
    // A value nobody here can open: left as it is.
    const stranger = seal(randomBytes(32), Buffer.from("x"), "secret");
    const strangerName = `${name}-x`;
    await sql`insert into platform_proxies (name, enabled, proxy_url, proxy_host, monthly_requests, position)
      values (${strangerName}, false, ${stranger}, 'proxy.test', 1, 999)`;

    const first = await rekeyConsoleSecrets(sql, keys, "rekey");
    expect(first.moved["platform_proxies.proxy_url"]).toBeGreaterThanOrEqual(1);
    expect(first.unreadable["platform_proxies.proxy_url"]).toBeGreaterThanOrEqual(1);
    const [proxy] = await sql<{ proxyUrl: Buffer }[]>`select proxy_url from platform_proxies where name = ${name}`;
    expect(isConsoleSealed(proxy!.proxyUrl)).toBe(true);
    expect(openConsole(keys.consoleKey, proxy!.proxyUrl)).toBe("http://user:pw@proxy.test:3128");
    expect(ctx.services.kms.openSecret(proxy!.proxyUrl)).toBe("http://user:pw@proxy.test:3128");
    const rows = await sql<
      { tenantId: string | null; apiKey: string }[]
    >`select tenant_id, api_key from search_connections where name = ${search}`;
    const platform = rows.find((r) => r.tenantId === null)!;
    expect(openConsole(keys.consoleKey, Buffer.from(platform.apiKey, "base64"))).toBe("platform-search-key");
    expect(rows.find((r) => r.tenantId !== null)!.apiKey).toBe("enc:v1:not-a-console-value");
    const [left] = await sql<
      { proxyUrl: Buffer }[]
    >`select proxy_url from platform_proxies where name = ${strangerName}`;
    expect(left!.proxyUrl.equals(stranger)).toBe(true);

    // Idempotent: nothing of these is moved a second time.
    await rekeyConsoleSecrets(sql, keys, "rekey");
    const [again] = await sql<{ proxyUrl: Buffer }[]>`select proxy_url from platform_proxies where name = ${name}`;
    expect(again!.proxyUrl.equals(proxy!.proxyUrl)).toBe(true);

    await rekeyConsoleSecrets(sql, keys, "back");
    const [back] = await sql<{ proxyUrl: Buffer }[]>`select proxy_url from platform_proxies where name = ${name}`;
    expect(isConsoleSealed(back!.proxyUrl)).toBe(false);
    expect(open(keys.masterKey, back!.proxyUrl, "secret").toString("utf8")).toBe("http://user:pw@proxy.test:3128");
    // The rest of the suite runs on the console's key again.
    await rekeyConsoleSecrets(sql, keys, "rekey");
    await sql`delete from platform_proxies where name in (${name}, ${strangerName})`;
    await sql`delete from search_connections where name = ${search}`;
  });

  it("fills the sellers' copy under the platform's data key, and back removes it", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await withTenant(sql, { tenantId }, async (tx) => {
      const iban = await ctx.services.keyring.encrypt(tx, tenantId, "marketplace_sellers.iban", "EE382200221020145685");
      const tax = await ctx.services.keyring.encrypt(tx, tenantId, "marketplace_sellers.tax_number", "12345678");
      await tx`insert into marketplace_sellers (tenant_id, iban, iban_hint, tax_number, tax_number_hint) values (${tenantId}, ${iban}, '…5685', ${tax}, '…5678')`;
    });
    const r = await rekeyConsoleSecrets(sql, keys, "rekey");
    expect(r.sellers).toBeGreaterThanOrEqual(1);
    const [s] = await sql<
      { ibanPlatform: Buffer; taxNumberPlatform: Buffer }[]
    >`select iban_platform, tax_number_platform from marketplace_sellers where tenant_id = ${tenantId}`;
    expect(openConsole(keys.consoleKey, s!.ibanPlatform)).toBe("EE382200221020145685");
    expect(openConsole(keys.consoleKey, s!.taxNumberPlatform)).toBe("12345678");

    // Crypto-shredding takes the console's copy with it.
    await withTenant(sql, { tenantId }, (tx) => ctx.services.keyring.destroyAll(tx, tenantId));
    const [gone] = await sql<
      { ibanPlatform: Buffer | null }[]
    >`select iban_platform from marketplace_sellers where tenant_id = ${tenantId}`;
    expect(gone!.ibanPlatform).toBeNull();
    await rekeyConsoleSecrets(sql, keys, "rekey");
    const [still] = await sql<
      { ibanPlatform: Buffer | null }[]
    >`select iban_platform from marketplace_sellers where tenant_id = ${tenantId}`;
    expect(still!.ibanPlatform).toBeNull();
  });

  it("back removes the sellers' copies", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await withTenant(sql, { tenantId }, async (tx) => {
      const iban = await ctx.services.keyring.encrypt(tx, tenantId, "marketplace_sellers.iban", "EE382200221020145685");
      await tx`insert into marketplace_sellers (tenant_id, iban, iban_hint, iban_platform) values (${tenantId}, ${iban}, '…5685', ${sealConsole(keys.consoleKey, "EE382200221020145685")})`;
    });
    await rekeyConsoleSecrets(sql, keys, "back");
    const [s] = await sql<
      { ibanPlatform: Buffer | null }[]
    >`select iban_platform from marketplace_sellers where tenant_id = ${tenantId}`;
    expect(s!.ibanPlatform).toBeNull();
    await rekeyConsoleSecrets(sql, keys, "rekey");
    const [again] = await sql<
      { ibanPlatform: Buffer | null }[]
    >`select iban_platform from marketplace_sellers where tenant_id = ${tenantId}`;
    expect(openConsole(keys.consoleKey, again!.ibanPlatform!)).toBe("EE382200221020145685");
  });
});
