import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationContractsView } from "@academy/contracts";
import {
  SESSION_ZONES,
  addUser,
  bearer,
  createTestApp,
  databaseUrlInZone,
  publishOrganisation,
  setMarketplace,
  signup,
  type TestContext,
} from "./helpers.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { notifyRestriction, sendContractNotices, sweepExports } from "../src/modules/organisation/contract-duties.js";
import { PLATFORM_JOB_KINDS } from "../src/ops/platform-jobs.js";
import { unzipStored } from "../src/interop/zip.js";
import { TERMS_VERSION } from "../src/legal/terms.js";
import { localDay } from "../src/time/calendar.js";
import { zoneOfTenant } from "../src/time/zones.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await setMarketplace(ctx, { enabled: false });
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "PUT" | "POST" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const URL = "/v1/admin/organisation/contracts";
const mailer = () => ctx.services.mailer as MemoryMailer;
const quiet = { warn: () => undefined };
const deps = () => ({ sql: ctx.services.sql, mailer: ctx.services.mailer, config: ctx.config });
const restrict = async (tenantId: string, kind: string, effective = new Date(Date.now() - 1000)) =>
  (
    await ctx.services.sql<{ id: string }[]>`
    insert into organisation_restrictions (tenant_id, kind, facts, rule, effective_at, imposed_by)
    values (${tenantId}, ${kind}, 'Courses copied from another provider without its consent.', 'Terms § 5(1), Annex D', ${effective}, 'ops@platform.test')
    returning id`
  )[0]!.id;

describe("contracts in operation (ADR 0267)", () => {
  it("tells organisations once of a contract to accept or of a new version, with the day it takes effect", async () => {
    const fresh = await signup(ctx.app, undefined, { acceptTerms: false });
    const older = await signup(ctx.app);
    // As if it had accepted an earlier version of the Terms.
    await ctx.services
      .sql`update organisation_contracts set version = '2026-10-1' where tenant_id = ${older.user.tenantId} and kind = 'terms'`;
    // Only the notices count, not the sign-up's confirmation email (ADR 0422).
    const start = mailer().sent.length;
    await sendContractNotices(deps(), quiet, 10_000);
    const toFresh = mailer()
      .sent.slice(start)
      .filter((m) => m.to === fresh.user.email);
    expect(toFresh.map((m) => m.subject).sort()).toEqual([
      "Please accept: Terms for Organisations",
      "Please accept: data processing agreement",
    ]);
    const toOlder = mailer()
      .sent.slice(start)
      .filter((m) => m.to === older.user.email);
    expect(toOlder.map((m) => m.subject)).toEqual(["New version: Terms for Organisations"]);
    // Accepted 2026-10-1: every version's note since, oldest first.
    expect(toOlder[0]!.text).toContain("What changes: Annex E names the complete export");
    expect(toOlder[0]!.text).toContain("§ 11(3) and § 16(3)");
    // Once per version.
    const before = mailer().sent.length;
    await sendContractNotices(deps(), quiet, 10_000);
    expect(
      mailer()
        .sent.slice(start)
        .filter((m) => [fresh.user.email, older.user.email].includes(m.to)).length,
    ).toBe(toFresh.length + toOlder.length);
    expect(mailer().sent.length).toBeGreaterThanOrEqual(before);
    const terms = (await call(older, "GET", URL))
      .json<OrganisationContractsView>()
      .contracts.find((c) => c.kind === "terms")!;
    expect(terms.version).toBe(TERMS_VERSION);
    const days = (Date.parse(terms.notice!.effectiveAt) - Date.parse(terms.notice!.sentAt)) / 86_400_000;
    expect(Math.round(days)).toBe(15);
  });

  it("hides a restricted organisation from the catalogue, stops its marketplace sales, explains why and lets it complain", async () => {
    await setMarketplace(ctx, { enabled: true, allowOwn: true, allowMarketplace: true });
    const owner = await signup(ctx.app);
    await publishOrganisation(ctx.app, owner);
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(200);
    const hidden = await restrict(owner.user.tenantId, "catalogue_hidden");
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(404);
    const directory = (
      await ctx.app.inject({
        method: "GET",
        url: `/v1/public/organisations?q=${owner.slug}`,
        headers: bearer(owner.token),
      })
    ).json();
    expect(JSON.stringify(directory)).not.toContain(owner.slug);

    await restrict(owner.user.tenantId, "marketplace_suspended");
    expect((await call(owner, "PUT", "/v1/admin/payments/route", { route: "marketplace" })).json().error).toBe(
      "marketplace_suspended",
    );
    // Announced for later: not in force yet.
    await restrict(owner.user.tenantId, "termination", new Date(Date.now() + 40 * 86_400_000));
    const view = (await call(owner, "GET", URL)).json<OrganisationContractsView>();
    expect(view.restrictions.map((r) => r.kind).sort()).toEqual([
      "catalogue_hidden",
      "marketplace_suspended",
      "termination",
    ]);

    expect(PLATFORM_JOB_KINDS).toContain("organisation_restriction_notice");
    expect(await notifyRestriction(deps(), hidden, "imposed")).toEqual({ told: 1 });
    const mail = mailer().last(owner.user.email)!;
    expect(mail.subject).toContain("your page and courses hidden from the catalogue");
    expect(mail.text).toContain("What happened: Courses copied from another provider");
    expect(mail.text).toContain("The rule it breaks: Terms § 5(1), Annex D");
    expect(mail.text).toContain("/help/tickets/new?category=complaint");
    await expect(notifyRestriction(deps(), hidden, "lifted")).rejects.toMatchObject({ code: "not_lifted" });

    // Lifted: back in the catalogue.
    await ctx.services
      .sql`update organisation_restrictions set lifted_at = now(), lifted_by = 'ops@platform.test' where id = ${hidden}`;
    expect(
      (await ctx.app.inject({ method: "GET", url: `/v1/public/orgs/${owner.slug}`, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(200);

    // A complaint goes to the platform's team, also from a member, with a receipt.
    const member = await addUser(ctx.app, owner, "student");
    const res = await call(member, "POST", "/v1/tickets", {
      subject: "Our page was hidden",
      category: "complaint",
      body: "We have the provider's consent; see attached.",
    });
    expect(res.statusCode, res.body).toBe(201);
    const [t] = await ctx.services.sql<
      { queue: string; priority: string }[]
    >`select queue, priority from support_tickets where id = ${res.json().ticket.id}`;
    expect(t).toEqual({ queue: "platform", priority: "high" });
    // The receipt ("within 14 days") is the console's to send (ADR 0457): it is in its outbox.
    const receipt = await ctx.services.sql<{ kind: string; news: string }[]>`
      select kind, news from platform.ticket_mail_outbox where ticket_id = ${res.json().ticket.id} and news = 'complaint'`;
    expect(receipt).toEqual([{ kind: "ticket_update", news: "complaint" }]);
  });

  it("exports all the organisation's data without secrets, and runs a switch with its dates", async () => {
    const owner = await signup(ctx.app);
    const admin = await addUser(ctx.app, owner, "org_admin");
    expect((await call(admin, "POST", "/v1/admin/organisation/exports")).statusCode).toBe(403);
    expect(
      (await call(owner, "POST", "/v1/admin/organisation/exports")).json<OrganisationContractsView>().exports[0],
    ).toMatchObject({ status: "pending" });
    expect((await call(owner, "POST", "/v1/admin/organisation/exports")).json().error).toBe("export_running");
    await sweepExports({ ...deps(), store: ctx.services.store, keyring: ctx.services.keyring }, quiet);
    const ready = (await call(owner, "GET", URL)).json<OrganisationContractsView>().exports[0]!;
    expect(ready).toMatchObject({ status: "ready" });
    expect(ready.tables).toBeGreaterThan(2);
    expect(mailer().last(owner.user.email)!.subject).toContain("export");
    const zip = await call(owner, "GET", `/v1/admin/organisation/exports/${ready.id}/download`);
    expect(zip.statusCode).toBe(200);
    expect(zip.headers["content-type"]).toBe("application/zip");
    const files = unzipStored(zip.rawPayload);
    expect([...files.keys()]).toEqual(
      expect.arrayContaining([
        "README.txt",
        "files.csv",
        "tables/tenants.jsonl",
        "tables/users.jsonl",
        "tables/organisation_contracts.jsonl",
      ]),
    );
    const users = files.get("tables/users.jsonl")!.toString();
    expect(users).toContain(owner.user.email);
    // Another organisation's data never comes along.
    const other = await signup(ctx.app);
    expect(users).not.toContain(other.user.email);

    // Switching: up to 2 months ahead, 30 days' transition extended once by the time the organisation
    // needs (Data Act Art. 25(5)), 30 more days to retrieve after it.
    // fixed clock: 70 days ahead: far from any boundary
    const far = new Date(Date.now() + 70 * 86_400_000).toISOString().slice(0, 10);
    expect((await call(owner, "POST", "/v1/admin/organisation/switching", { switchAt: far })).json().error).toBe(
      "switch_date_invalid",
    );
    // fixed clock: 10 days ahead: far from any boundary
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const started = (
      await call(owner, "POST", "/v1/admin/organisation/switching", { switchAt: soon })
    ).json<OrganisationContractsView>();
    // It starts at midnight of that day in the organisation's zone (ADR 0535, stage 2).
    const zone = await zoneOfTenant(ctx.services.sql, owner.user.tenantId);
    expect(localDay(zone, new Date(started.switching!.switchAt))).toBe(soon);
    const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
    expect(days(started.switching!.switchAt, started.switching!.transitionUntil)).toBe(30);
    expect(days(started.switching!.transitionUntil, started.switching!.retrieveUntil)).toBe(30);
    const [ticket] = await ctx.services.sql<
      { queue: string }[]
    >`select queue from support_tickets where tenant_id = ${owner.user.tenantId} and subject like 'Switching provider%'`;
    expect(ticket?.queue).toBe("platform");
    expect((await call(owner, "POST", "/v1/admin/organisation/switching", { switchAt: soon })).json().error).toBe(
      "switch_open",
    );
    expect((await call(owner, "POST", "/v1/admin/organisation/switching/extend", { days: 0 })).statusCode).toBe(400);
    expect((await call(owner, "POST", "/v1/admin/organisation/switching/extend", { days: 366 })).statusCode).toBe(400);
    const extended = (
      await call(owner, "POST", "/v1/admin/organisation/switching/extend", { days: 75 })
    ).json<OrganisationContractsView>();
    expect(days(extended.switching!.switchAt, extended.switching!.transitionUntil)).toBe(105);
    expect(days(extended.switching!.transitionUntil, extended.switching!.retrieveUntil)).toBe(30);
    expect((await call(owner, "POST", "/v1/admin/organisation/switching/extend", { days: 10 })).json().error).toBe(
      "switch_not_extendable",
    );
    expect(
      (await call(owner, "DELETE", "/v1/admin/organisation/switching")).json<OrganisationContractsView>().switching,
    ).toBeNull();
  });
});

describe("a provider switch's dates (Data Act Art. 25)", () => {
  it("count 30 days as the table's checks do, in whatever zone the database session counts", async () => {
    // fixed clock: 10 days ahead: far from any boundary
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    for (const zone of SESSION_ZONES) {
      const z = await createTestApp({ databaseUrl: databaseUrlInZone(ctx.config.databaseUrl, zone) });
      try {
        const owner = await signup(z.app);
        const res = await z.app.inject({
          method: "POST",
          url: "/v1/admin/organisation/switching",
          headers: bearer(owner.token),
          payload: { switchAt: soon },
        });
        expect({ zone, status: res.statusCode }).toEqual({ zone, status: 200 });
        const [row] = await z.services.sql<{ transition: boolean; retrieve: boolean }[]>`
          select transition_until = switch_at + interval '30 days' as transition,
                 retrieve_until = transition_until + interval '30 days' as retrieve
          from organisation_switch_requests where tenant_id = ${owner.user.tenantId}`;
        expect({ zone, ...row }).toEqual({ zone, transition: true, retrieve: true });
      } finally {
        await z.close();
      }
    }
  });

  it("are refused over the end of daylight saving time when counted as 30 × 24 hours", async () => {
    // A switch on 20 October 2027: its transition holds the night Paris leaves summer time (31 October). The
    // table's checks count calendar days in the session's zone, as the route now writes them; 30 × 24 h,
    // as it wrote them before, are an hour short there.
    const owner = await signup(ctx.app);
    const at = new Date("2027-10-20T00:00:00Z");
    const hours = (n: number) => new Date(at.getTime() + n * 3_600_000);
    for (const zone of SESSION_ZONES) {
      await ctx.services.sql.begin(async (tx) => {
        await tx`select set_config('TimeZone', ${zone}, true)`;
        const inHours = await tx
          .savepoint(
            (
              sp,
            ) => sp`insert into organisation_switch_requests (tenant_id, requested_at, switch_at, transition_until, retrieve_until)
              values (${owner.user.tenantId}, ${hours(-24)}, ${at}, ${hours(720)}, ${hours(1440)})`,
          )
          .then(
            () => null,
            (err: { code?: string }) => err.code ?? "error",
          );
        expect({ zone, inHours }).toEqual({ zone, inHours: zone === "Europe/Paris" ? "23514" : null });
        await tx`delete from organisation_switch_requests where tenant_id = ${owner.user.tenantId}`;
        await tx`insert into organisation_switch_requests (tenant_id, requested_at, switch_at, transition_until, retrieve_until)
          values (${owner.user.tenantId}, ${hours(-24)}, ${at}, ${at}::timestamptz + interval '30 days', ${at}::timestamptz + interval '60 days')`;
        await tx`delete from organisation_switch_requests where tenant_id = ${owner.user.tenantId}`;
      });
    }
  });
});
