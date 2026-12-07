// A committed destruction observed by a reader takes precedence over that process's cached authorisation.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { OrganisationFileKeys } from "../src/crypto/file-keys.js";
import { Keyring } from "../src/crypto/keyring.js";
import { KeyDestroyedError } from "../src/crypto/kms.js";
import { PersonKeyring } from "../src/crypto/person-keys.js";
import { withTenant } from "../src/db/client.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

describe("known destruction across keyring instances", () => {
  it("discards cached field and derived file keys after observing tenant key destruction", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const { sql, keyring: writer, kms } = ctx.services;
    const reader = new Keyring(kms);
    const files = new OrganisationFileKeys({ sql, keyring: reader });
    const sealed = await withTenant(sql, { tenantId }, (tx) => writer.encrypt(tx, tenantId, "sample", "hello"));
    const read = () => withTenant(sql, { tenantId }, (tx) => reader.decrypt(tx, tenantId, "sample", sealed));
    expect(await read()).toBe("hello");
    const active = await files.current(tenantId);
    if (!active) throw new Error("expected an active file key");
    expect(await files.byId(tenantId, active.id)).toEqual(active.key);
    await withTenant(sql, { tenantId }, (tx) => writer.destroyAll(tx, tenantId));
    await expect(read()).rejects.toBeInstanceOf(KeyDestroyedError);
    await expect(files.byId(tenantId, active.id)).rejects.toBeInstanceOf(KeyDestroyedError);
    expect(await files.current(tenantId)).toBeNull();
  });

  it("honours an erased personal key on a previously authorised reader", async () => {
    const { user } = await signup(ctx.app);
    const person = { tenantId: user.tenantId, userId: user.id };
    const { sql, personKeys: writer, kms, keyring } = ctx.services;
    const reader = new PersonKeyring(kms, keyring);
    const sealed = await withTenant(sql, person, (tx) => writer.encrypt(tx, user.id, "sample", "hello"));
    const read = () => withTenant(sql, person, (tx) => reader.decrypt(tx, { ...person, field: "sample" }, sealed));
    expect(await read()).toBe("hello");
    await withTenant(sql, person, (tx) => tx`select companion_erase(${user.id})`);
    await expect(read()).rejects.toBeInstanceOf(KeyDestroyedError);
  });
});
