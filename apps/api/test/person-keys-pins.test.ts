// Pins the person's keyring (crypto/person-keys.ts) as it is before its read methods take an options object: what
// decrypt, openJson and decryptOr return for the person's own, the organisation's and plain values, which purpose
// they note in the key audit, and when decryptOr falls back instead of throwing.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse } from "@academy/contracts";
import { PersonKeyring } from "../src/crypto/person-keys.js";
import { withTenant, type Tx } from "../src/db/client.js";
import { addUser, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 120000);
afterAll(async () => {
  await ctx?.close();
});

const F = "pin_values.text";
const keys = () => ctx.services.personKeys;

/** The person's rows are visible to their own sessions alone (row-level security on app.user_id). */
const asPerson = <T>(user: AuthResponse, fn: (tx: Tx) => Promise<T>) =>
  withTenant(ctx.services.sql, { tenantId: user.user.tenantId, userId: user.user.id }, fn);

/** How often the person's key was unwrapped for this purpose. */
const noted = async (user: AuthResponse, purpose: string) =>
  (
    await asPerson(
      user,
      (tx) =>
        tx<
          { purpose: string }[]
        >`select purpose from person_key_audit where owner_id = ${user.user.id} and purpose = ${purpose}`,
    )
  ).length;

async function twoPeople() {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const colleague = await addUser(ctx.app, owner, "student");
  return { learner, colleague };
}

describe("person keyring reads (pins)", () => {
  it("decrypt opens the person's own values, passes plain ones and reads the organisation's older sealing", async () => {
    const { learner } = await twoPeople();
    const tid = learner.user.tenantId;
    const uid = learner.user.id;
    const sealed = await asPerson(learner, (tx) => keys().encrypt(tx, uid, F, "Hello, Grüße ✓"));
    expect(sealed).toMatch(/^penc:v1:/);
    expect(await asPerson(learner, (tx) => keys().decrypt(tx, { tenantId: tid, userId: uid, field: F }, sealed))).toBe(
      "Hello, Grüße ✓",
    );
    expect(
      await asPerson(learner, (tx) => keys().decrypt(tx, { tenantId: tid, userId: uid, field: F }, "just text")),
    ).toBe("just text");
    const old = await asPerson(learner, (tx) => ctx.services.keyring.encrypt(tx, tid, F, "From before"));
    expect(old).toMatch(/^enc:v1:/);
    expect(await asPerson(learner, (tx) => keys().decrypt(tx, { tenantId: tid, userId: uid, field: F }, old))).toBe(
      "From before",
    );
    // Bound to the field: under another field it does not open.
    await expect(
      asPerson(learner, (tx) => keys().decrypt(tx, { tenantId: tid, userId: uid, field: "pin_values.other" }, sealed)),
    ).rejects.toThrow();
  });

  it("decrypt notes the purpose it is given, and 'read' when none is given", async () => {
    const { learner } = await twoPeople();
    const tid = learner.user.tenantId;
    const uid = learner.user.id;
    const sealed = await asPerson(learner, (tx) => keys().encrypt(tx, uid, F, "Noted"));
    keys().invalidate();
    expect(
      await asPerson(learner, (tx) =>
        keys().decrypt(tx, { tenantId: tid, userId: uid, field: F, purpose: "pin-export" }, sealed),
      ),
    ).toBe("Noted");
    expect(await noted(learner, "pin-export")).toBe(1);
    keys().invalidate();
    expect(await asPerson(learner, (tx) => keys().decrypt(tx, { tenantId: tid, userId: uid, field: F }, sealed))).toBe(
      "Noted",
    );
    expect(await noted(learner, "read")).toBeGreaterThanOrEqual(1);
  });

  it("openJson parses sealed values, returns unsealed ones as they are and notes its purpose", async () => {
    const { learner } = await twoPeople();
    const tid = learner.user.tenantId;
    const uid = learner.user.id;
    const value = { a: [1, "two"], b: null, c: { d: true } };
    const sealed = await asPerson(learner, (tx) => keys().sealJson(tx, uid, F, value));
    expect(PersonKeyring.sealed(sealed)).toBe(true);
    expect(PersonKeyring.sealed({ a: 1 })).toBe(false);
    expect(
      await asPerson(learner, (tx) => keys().openJson(tx, { tenantId: tid, userId: uid, field: F }, sealed)),
    ).toEqual(value);
    expect(
      await asPerson(learner, (tx) => keys().openJson(tx, { tenantId: tid, userId: uid, field: F }, { plain: [1] })),
    ).toEqual({ plain: [1] });
    expect(
      await asPerson(learner, (tx) => keys().openJson(tx, { tenantId: tid, userId: uid, field: F }, null)),
    ).toBeNull();
    keys().invalidate();
    expect(
      await asPerson(learner, (tx) =>
        keys().openJson(tx, { tenantId: tid, userId: uid, field: F, purpose: "pin-json" }, sealed),
      ),
    ).toEqual(value);
    expect(await noted(learner, "pin-json")).toBe(1);
  });

  it("decryptOr falls back when the key is gone or another person's, and throws on any other failure", async () => {
    const { learner, colleague } = await twoPeople();
    const tid = learner.user.tenantId;
    const uid = learner.user.id;
    const sealed = await asPerson(learner, (tx) => keys().encrypt(tx, uid, F, "Mine"));
    expect(
      await asPerson(learner, (tx) => keys().decryptOr(tx, { tenantId: tid, userId: uid, field: F }, sealed, "gone")),
    ).toBe("Mine");
    expect(
      await asPerson(learner, (tx) => keys().decryptOr(tx, { tenantId: tid, userId: uid, field: F }, "plain", "gone")),
    ).toBe("plain");
    const unknown = `penc:v1:${randomUUID()}:AAAA`;
    expect(
      await asPerson(learner, (tx) => keys().decryptOr(tx, { tenantId: tid, userId: uid, field: F }, unknown, "gone")),
    ).toBe("gone");
    const cid = colleague.user.id;
    expect(
      await asPerson(colleague, (tx) =>
        keys().decryptOr(tx, { tenantId: tid, userId: cid, field: F }, sealed, "not yours"),
      ),
    ).toBe("not yours");
    await expect(
      asPerson(learner, (tx) =>
        keys().decryptOr(tx, { tenantId: tid, userId: uid, field: "pin_values.other" }, sealed, "gone"),
      ),
    ).rejects.toThrow();
    keys().invalidate();
    expect(
      await asPerson(learner, (tx) =>
        keys().decryptOr(tx, { tenantId: tid, userId: uid, field: F, purpose: "pin-list" }, sealed, "gone"),
      ),
    ).toBe("Mine");
    expect(await noted(learner, "pin-list")).toBe(1);
  });
});
