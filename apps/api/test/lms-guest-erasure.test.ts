import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sweepLmsGuests } from "../src/compliance/lms-guest-erasure.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { addUser, createTestApp, signup, type TestContext } from "./helpers.js";

/**
 * People from a foreign LMS are ephemeral (ADR 0429, points 4 and 5): a guest whose time is up is
 * erased by the sweep; earlier LMS people wait until their administrators were told, then 30 days.
 * Members are never touched.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const deps = () => ({
  sql: ctx.services.sql,
  redis: ctx.services.redis,
  collab: ctx.services.collab,
  identities: ctx.services.identities,
  store: ctx.services.store,
  keyring: ctx.services.keyring,
  mailer: ctx.services.mailer,
  config: ctx.config,
  directory: ctx.services.directory,
  log: { error: () => {}, warn: () => {} },
});

async function person(owner: Awaited<ReturnType<typeof signup>>) {
  const p = await addUser(ctx.app, owner, "student");
  return p.user.id;
}
const row = async (id: string) =>
  (
    await ctx.services.sql<{ erasedAt: Date | null; until: Date | null }[]>`
  select erased_at, lms_guest_until as until from users where id = ${id}`
  )[0]!;

describe("guests from a foreign LMS", () => {
  it("are erased once their time is up, members never", async () => {
    const owner = await signup(ctx.app);
    const guest = await person(owner);
    const later = await person(owner);
    const member = await person(owner);
    // People an LMS makes have no platform account; the test's people have one, so it is taken away here.
    await ctx.services
      .sql`update users set lms_guest_until = now() - interval '1 minute', account_id = null where id = ${guest}`;
    await ctx.services.sql`update users set lms_guest_until = now() + interval '1 day' where id = ${later}`;

    await sweepLmsGuests(deps());
    expect((await row(guest)).erasedAt).not.toBeNull();
    expect((await row(later)).erasedAt).toBeNull();
    expect((await row(member)).erasedAt).toBeNull();
  });

  it("made before wait until the administrators were told, then 30 days", async () => {
    const owner = await signup(ctx.app);
    const earlier = await person(owner);
    await ctx.services.sql`update users set lms_guest_until = 'infinity' where id = ${earlier}`;
    await ctx.services.sql`insert into lms_guest_notices (tenant_id, guests) values (${owner.user.tenantId}, 1)`;
    const mailer = ctx.services.mailer as MemoryMailer;
    const before = mailer.sent.length;

    await sweepLmsGuests(deps());
    const mails = mailer.sent.slice(before).filter((m) => m.to === owner.user.email);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.subject).toContain("learning platform");
    const r = await row(earlier);
    expect(r.erasedAt).toBeNull();
    expect(r.until!.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    const [n] = await ctx.services.sql<
      { mailedAt: Date | null }[]
    >`select mailed_at from lms_guest_notices where tenant_id = ${owner.user.tenantId}`;
    expect(n!.mailedAt).not.toBeNull();

    // A second sweep sends nothing again.
    await sweepLmsGuests(deps());
    expect(mailer.sent.slice(before).filter((m) => m.to === owner.user.email)).toHaveLength(1);
  });
});
