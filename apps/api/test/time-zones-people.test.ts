import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AccountInfo, AuthResponse, OrganisationProfileView } from "@academy/contracts";
import { platformTimeZone } from "../src/time/platform-zone.js";
import { zoneOfPerson, zoneOfTenant } from "../src/time/zones.js";
import {
  bearer,
  createTestApp,
  platformAccountSession,
  signup,
  signupWith,
  uniqueSlug,
  type TestContext,
} from "./helpers.js";

// The time zones of people and organisations (ADR 0535, bundle Z2): a person's chosen and detected zone on
// their account, an organisation's on the tenant; the device reports its zone in X-Time-Zone.

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const get = (who: AuthResponse, url: string, headers: Record<string, string> = {}) =>
  ctx.app.inject({ method: "GET", url, headers: { ...bearer(who.token), ...headers } });
const send = (who: AuthResponse, method: "PATCH" | "PUT", url: string, payload: object) =>
  ctx.app.inject({ method, url, headers: bearer(who.token), payload });
const accountOf = async (who: AuthResponse) => (await get(who, "/v1/me/account")).json<AccountInfo>();
const detectedOf = async (email: string) =>
  (
    await ctx.services.sql<{ detectedTimeZone: string | null }[]>`
    select detected_time_zone from accounts where email = ${email.toLowerCase()}`
  )[0]?.detectedTimeZone ?? null;

describe("a person's time zone", () => {
  it("is automatic until chosen, then the chosen one; an abbreviation is refused", async () => {
    const learner = await platformAccountSession(ctx);
    expect((await accountOf(learner)).timeZone).toEqual({
      chosen: null,
      detected: null,
      organisation: null,
      effective: platformTimeZone(),
    });
    expect((await send(learner, "PATCH", "/v1/me", { timeZone: "CET" })).json().error).toBe("time_zone_invalid");
    expect((await send(learner, "PATCH", "/v1/me", { timeZone: "America/New_York" })).statusCode).toBe(200);
    expect((await accountOf(learner)).timeZone).toMatchObject({
      chosen: "America/New_York",
      effective: "America/New_York",
    });
    expect((await send(learner, "PATCH", "/v1/me", { timeZone: null })).statusCode).toBe(200);
    expect((await accountOf(learner)).timeZone.chosen).toBeNull();
  });

  it("takes the device's zone from X-Time-Zone once per session, and only an IANA name", async () => {
    const learner = await platformAccountSession(ctx);
    const email = learner.user.email;
    await get(learner, "/v1/me/account", { "x-time-zone": "Asia/Tokyo" });
    expect(await detectedOf(email)).toBe("Asia/Tokyo");
    // Reported again in the same session: not written again (here: what the database holds stays).
    await ctx.services.sql`update accounts set detected_time_zone = 'UTC' where email = ${email}`;
    await get(learner, "/v1/me/account", { "x-time-zone": "Asia/Tokyo" });
    expect(await detectedOf(email)).toBe("UTC");
    // Another zone from the device: written.
    await get(learner, "/v1/me/account", { "x-time-zone": "Asia/Kolkata" });
    expect(await detectedOf(email)).toBe("Asia/Kolkata");
    // Not a zone, or none: nothing changes.
    await get(learner, "/v1/me/account", { "x-time-zone": "CET" });
    await get(learner, "/v1/me/account");
    expect(await detectedOf(email)).toBe("Asia/Kolkata");
    // What the session reported is remembered for about a session's life, not for ever.
    const keys = await ctx.services.redis.keys("tz:*");
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) expect(await ctx.services.redis.ttl(key)).toBeGreaterThan(0);
    // The effective zone: the device's while none is chosen.
    expect((await accountOf(learner)).timeZone).toMatchObject({ detected: "Asia/Kolkata", effective: "Asia/Kolkata" });
  });

  it("comes with the person's own session, so the web shows times in it (Z6)", async () => {
    const learner = await platformAccountSession(ctx);
    expect(learner.user.timeZone).toBeNull();
    await send(learner, "PATCH", "/v1/me", { timeZone: "Pacific/Auckland" });
    expect((await platformAccountSession(ctx, { email: learner.user.email })).user.timeZone).toBe("Pacific/Auckland");

    const owner = await signup(ctx.app);
    expect(owner.user.timeZone).toBeNull();
    await send(owner, "PATCH", "/v1/me", { timeZone: "Asia/Kolkata" });
    const again = await ctx.app.inject({
      method: "POST",
      url: "/v1/auth/dev-login",
      payload: { tenantSlug: owner.slug, email: owner.user.email },
    });
    expect(again.statusCode, again.body).toBe(200);
    expect(again.json<AuthResponse>().user.timeZone).toBe("Asia/Kolkata");
    // Lists of people never carry it.
    expect(JSON.stringify((await get(owner, "/v1/users")).json())).not.toContain("Asia/Kolkata");
  });

  it("is in the person's own data export", async () => {
    const learner = await platformAccountSession(ctx);
    await send(learner, "PATCH", "/v1/me", { timeZone: "Europe/Helsinki" });
    const data = (await get(learner, "/v1/me/export")).json<{ timeZones: unknown }>();
    expect(data.timeZones).toMatchObject({ timeZone: "Europe/Helsinki" });
  });

  it("is in a member's export of an organisation too", async () => {
    const owner = await signup(ctx.app);
    await send(owner, "PATCH", "/v1/me", { timeZone: "Europe/Riga" });
    expect(JSON.stringify((await get(owner, "/v1/me/export")).json())).toContain('"timeZone":"Europe/Riga"');
  });
});

describe("an organisation's time zone", () => {
  it("starts as its founder's zone, else the platform's", async () => {
    const slug = uniqueSlug();
    const made = await signupWith(ctx.app, {
      tenantName: `Org ${slug}`,
      tenantSlug: slug,
      ownerName: "Owner",
      ownerEmail: `owner@${slug}.test`,
      acceptTerms: true,
      audience: "internal",
      staffInformed: true,
      timeZone: "Asia/Tokyo",
    });
    expect(made.statusCode).toBe(201);
    const owner = made.json<AuthResponse>();
    expect(await zoneOfTenant(ctx.services.sql, owner.user.tenantId)).toBe("Asia/Tokyo");
    const plain = await signup(ctx.app);
    expect(await zoneOfTenant(ctx.services.sql, plain.user.tenantId)).toBe(platformTimeZone());
  });

  it("is changed by its administrators, with an audit entry, and becomes its members' zone while they set none", async () => {
    const owner = await signup(ctx.app);
    expect((await get(owner, "/v1/admin/organisation")).json<OrganisationProfileView>().timeZone).toBe(
      platformTimeZone(),
    );
    expect((await send(owner, "PATCH", "/v1/admin/organisation", { timeZone: "EST" })).json().error).toBe(
      "time_zone_invalid",
    );
    const saved = await send(owner, "PATCH", "/v1/admin/organisation", { timeZone: "America/New_York" });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(saved.json<OrganisationProfileView>().timeZone).toBe("America/New_York");
    const log = JSON.stringify((await get(owner, "/v1/admin/audit")).json());
    expect(log).toContain("organisation.time_zone_changed");
    expect(log).toContain("America/New_York");
    // The owner's own account belongs to the organisation (one account per organisation): its zone counts.
    expect((await accountOf(owner)).timeZone).toMatchObject({
      organisation: "America/New_York",
      effective: "America/New_York",
    });
    const [a] = await ctx.services.sql<
      { accountId: string }[]
    >`select account_id from users where id = ${owner.user.id}`;
    expect(await zoneOfPerson(ctx.services.sql, a!.accountId, owner.user.tenantId)).toBe("America/New_York");
    // A new HR connection starts in it.
    expect((await get(owner, "/v1/admin/hr")).json().organisationTimeZone).toBe("America/New_York");
  });
});
