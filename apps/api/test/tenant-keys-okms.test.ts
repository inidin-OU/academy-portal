// The organisations' data keys wrapped by OVHcloud's KMS (ADR 0618): new keys, the re-wrap there and back, the guards.
import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import { Keyring } from "../src/crypto/keyring.js";
import { KeyUnavailableError, LocalKms, open, seal } from "../src/crypto/kms.js";
import { describeRewrap, rewrapTenantKeys } from "../src/crypto/tenant-rewrap.js";
import { tenantWrapping, tenantWrappingBack, type OkmsSealer } from "../src/crypto/tenant-wrap.js";
import { withTenant } from "../src/db/client.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

/** A stand-in for the KMS's service key: AES-GCM under a key the test holds, bound to the context; `refuse` says no. */
function fakeSealer() {
  const key = randomBytes(32);
  const calls = { encrypt: 0, decrypt: 0 };
  const state = { refuse: false };
  const sealer: OkmsSealer = {
    encrypt: async (plaintext, context) => {
      calls.encrypt++;
      if (state.refuse) throw new Error("refused");
      return seal(key, plaintext, context).toString("base64");
    },
    decrypt: async (ciphertext, context) => {
      calls.decrypt++;
      if (state.refuse) throw new Error("refused");
      return open(key, Buffer.from(ciphertext, "base64"), context);
    },
  };
  return { sealer, calls, state };
}

const connection = { endpoint: "https://kms.invalid", okmsId: "o", keyId: "11111111-2222-4333-8444-555555555555" };

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx?.close());

type Row = { id: string; wrapSource: string; wrapRef: string | null; wrappedKey: Buffer };
const rowsOf = (tenantId: string) =>
  ctx.services.sql<
    Row[]
  >`select id, wrap_source, wrap_ref, wrapped_key from tenant_keys where tenant_id = ${tenantId} order by version`;

describe("new keys with TENANT_KEY_SOURCE=okms", () => {
  it("wraps by the KMS, opens without the master key, and not with a keyring that doesn't name the KMS", async () => {
    const { user } = await signup(ctx.app);
    const tenantId = user.tenantId;
    const { sql, kms } = ctx.services;
    const fake = fakeSealer();
    const keyring = new Keyring(kms, tenantWrapping(kms, connection, fake.sealer));
    // A fresh organisation may have its first key already: a new one goes where the settings say.
    await withTenant(sql, { tenantId }, (tx) => keyring.createKey(tx, tenantId, { provider: "platform" }));
    const sealed = await withTenant(sql, { tenantId }, (tx) => keyring.encrypt(tx, tenantId, "sample", "hello"));
    const active = (await rowsOf(tenantId)).pop()!;
    expect(active.wrapSource).toBe("okms");
    expect(active.wrapRef).toBe(connection.keyId);
    // Another master key (the host's lost or never there): the KMS alone opens it.
    const otherMaster = new LocalKms(randomBytes(32));
    const withoutMaster = new Keyring(otherMaster, tenantWrapping(otherMaster, connection, fake.sealer));
    expect(await withTenant(sql, { tenantId }, (tx) => withoutMaster.decrypt(tx, tenantId, "sample", sealed))).toBe(
      "hello",
    );
    // A keyring of the master key only can't, and says why.
    await expect(
      withTenant(sql, { tenantId }, (tx) => new Keyring(kms).decrypt(tx, tenantId, "sample", sealed)),
    ).rejects.toBeInstanceOf(KeyUnavailableError);
    // The KMS refusing (access taken away) is a KeyUnavailableError too, so list views fall back.
    fake.state.refuse = true;
    const fresh = new Keyring(kms, tenantWrapping(kms, connection, fake.sealer));
    await expect(
      withTenant(sql, { tenantId }, (tx) => fresh.decrypt(tx, tenantId, "sample", sealed)),
    ).rejects.toBeInstanceOf(KeyUnavailableError);
  });

  it("binds the wrapped key to its organisation", async () => {
    const a = (await signup(ctx.app)).user.tenantId;
    const b = (await signup(ctx.app)).user.tenantId;
    const fake = fakeSealer();
    const wrapping = tenantWrapping(ctx.services.kms, connection, fake.sealer);
    const wrapped = await wrapping.preferred.wrap(randomBytes(32), a);
    await expect(wrapping.preferred.unwrap(wrapped, b)).rejects.toBeInstanceOf(KeyUnavailableError);
  });
});

describe("the re-wrap", () => {
  it("moves every platform key to the KMS in batches, leaves the data, goes on after a stop, and goes back", async () => {
    const { user } = await signup(ctx.app);
    const tenantId = user.tenantId;
    const { sql, kms, keyring } = ctx.services;
    // Two keys under the master key (one retired), each with a value sealed by it.
    const first = await withTenant(sql, { tenantId }, (tx) => keyring.encrypt(tx, tenantId, "sample", "one"));
    await withTenant(sql, { tenantId }, (tx) => keyring.createKey(tx, tenantId, { provider: "platform" }));
    const second = await withTenant(sql, { tenantId }, (tx) => keyring.encrypt(tx, tenantId, "sample", "two"));
    expect((await rowsOf(tenantId)).every((r) => r.wrapSource === "platform")).toBe(true);

    const fake = fakeSealer();
    const toOkms = tenantWrapping(kms, connection, fake.sealer);
    // The KMS refuses: nothing changes, counted as unreadable, the next run goes on.
    fake.state.refuse = true;
    const refused = await rewrapTenantKeys(sql, toOkms, { batch: 1, tenantId });
    expect(refused.rewrapped).toBe(0);
    expect(refused.unreadable).toBe((await rowsOf(tenantId)).length);
    expect(describeRewrap(refused)).toMatch(/could not be opened/);
    expect((await rowsOf(tenantId)).every((r) => r.wrapSource === "platform")).toBe(true);
    fake.state.refuse = false;
    const moved = await rewrapTenantKeys(sql, toOkms, { batch: 1, tenantId });
    expect(moved.rewrapped).toBeGreaterThanOrEqual(2);
    expect(moved.unreadable).toBe(0);
    expect((await rowsOf(tenantId)).every((r) => r.wrapSource === "okms" && r.wrapRef === connection.keyId)).toBe(true);
    // Idempotent: nothing left.
    expect((await rewrapTenantKeys(sql, toOkms, { tenantId })).rewrapped).toBe(0);
    // The data as it was, opened by a keyring with another master key.
    const otherMaster = new LocalKms(randomBytes(32));
    const viaKms = new Keyring(otherMaster, tenantWrapping(otherMaster, connection, fake.sealer));
    const read = (k: Keyring, v: string) => withTenant(sql, { tenantId }, (tx) => k.decrypt(tx, tenantId, "sample", v));
    expect(await read(viaKms, first)).toBe("one");
    expect(await read(viaKms, second)).toBe("two");

    // Back (a rollback): all to the master key, which alone opens them again.
    const back = await rewrapTenantKeys(sql, tenantWrappingBack(kms, connection, fake.sealer), { tenantId });
    expect(back.to).toBe("platform");
    expect((await rowsOf(tenantId)).every((r) => r.wrapSource === "platform" && r.wrapRef === null)).toBe(true);
    const masterOnly = new Keyring(kms);
    expect(await read(masterOnly, first)).toBe("one");
    expect(await read(masterOnly, second)).toBe("two");
  });

  it("never brings back a destroyed key and leaves an organisation's own key service alone", async () => {
    const { user } = await signup(ctx.app);
    const tenantId = user.tenantId;
    const { sql, kms, keyring } = ctx.services;
    await withTenant(sql, { tenantId }, (tx) => keyring.encrypt(tx, tenantId, "sample", "gone"));
    await withTenant(sql, { tenantId }, (tx) => keyring.destroyAll(tx, tenantId));
    const fake = fakeSealer();
    await rewrapTenantKeys(sql, tenantWrapping(kms, connection, fake.sealer), { tenantId });
    const rows = await rowsOf(tenantId);
    expect(rows.every((r) => r.wrappedKey === null && r.wrapSource === "platform")).toBe(true);
    const external = await sql<{ n: number }[]>`
      select count(*)::int as n from tenant_keys where provider = 'external' and wrap_source <> 'platform'`;
    expect(external[0]!.n).toBe(0);
  });
});

describe("the settings", () => {
  const base = { NODE_ENV: "test", FILES_OKMS_ENDPOINT: "https://eu-west-rbx.okms.ovh.net" };
  const okmsId = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

  it("keeps the master key by default", () => {
    expect(loadConfig({ NODE_ENV: "test" }).tenantKeys).toEqual({ source: "platform", okms: null });
  });

  it("needs the KMS connection and a key for okms, and takes TENANT_OKMS_KEY_ID before the file key's", () => {
    expect(() => loadConfig({ ...base, TENANT_KEY_SOURCE: "okms" })).toThrow(/TENANT_KEY_SOURCE=okms needs/);
    expect(() =>
      loadConfig({ ...base, TENANT_KEY_SOURCE: "okms", FILES_OKMS_ID: okmsId, FILES_OKMS_KEY_ID: connection.keyId }),
    ).toThrow(/FILES_OKMS_TOKEN_FILE/);
    const own = "99999999-8888-4777-8666-555555555555";
    const config = loadConfig({
      ...base,
      TENANT_KEY_SOURCE: "okms",
      FILES_OKMS_ID: okmsId,
      FILES_OKMS_KEY_ID: connection.keyId,
      TENANT_OKMS_KEY_ID: own,
      FILES_OKMS_TOKEN_FILE: "/etc/academy/okms-token",
    });
    expect(config.tenantKeys.okms).toMatchObject({ okmsId, keyId: own, tokenFile: "/etc/academy/okms-token" });
    // The file key keeps its own source.
    expect(config.files.okms).toBeNull();
  });
});

describe("the command", () => {
  it("is built, so the update's migrations and a rollback find dist/crypto/tenant-keys-cli.js", async () => {
    const { readFileSync } = await import("node:fs");
    const tsup = readFileSync(new URL("../tsup.config.ts", import.meta.url), "utf8");
    expect(tsup).toContain('"src/crypto/tenant-keys-cli.ts"');
    const migrate = readFileSync(new URL("../src/db/migrate-cli.ts", import.meta.url), "utf8");
    expect(migrate).toContain("rewrapTenantKeys(");
  });
});
