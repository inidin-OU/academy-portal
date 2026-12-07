// Organisations after leaving (ADR 0315): the erasure schedule, its notices and the platform job that erases them.
// One part of the provider deletion tests (see provider-deletions.test.ts).
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";
import type { MemoryMailer } from "../src/mail/mailer.js";
import { ProviderDeletionRunner } from "../src/integrations/provider-deletions.js";
import { scheduleErasures } from "../src/modules/organisation/erasure.js";
import { createTestApp, platformJobRunner, runPlatformJob, signup, type TestContext } from "./helpers.js";

/** What reached the fake providers: method, path and the key it came with. */
const seen: { method: string; url: string; key: string | undefined }[] = [];
/** HeyGen fails the next deletions of a video with 503 this many times. */
let failDeletes = 0;

/** HeyGen v3, Synthesia v2 and LiveAvatar on one fake server. */
function fakeProviders(): Server {
  return createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url!;
      seen.push({
        method: req.method!,
        url,
        key: (req.headers["x-api-key"] ?? req.headers.authorization) as string | undefined,
      });
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (url === "/v3/users/me") return json(200, { data: { name: "Erste-Hilfe GmbH" } });
      if (url === "/v3/webhooks/endpoints") return json(200, { data: { endpoint_id: "wh_1", secret: "hg_secret" } });
      if (req.method === "DELETE" && url.startsWith("/v3/videos/")) {
        if (failDeletes > 0) {
          failDeletes--;
          return json(503, { error: { message: "busy" } });
        }
        return json(200, { data: { id: url.split("/").pop(), deleted: true } });
      }
      if (req.method === "DELETE" && url.startsWith("/v3/")) return json(200, { data: { id: url.split("/").pop() } });
      if (url.startsWith("/v2/videos") && req.method === "GET") return json(200, { videos: [] });
      if (url === "/v2/webhooks") return json(200, { id: "swh_1", secret: "sy_secret" });
      if (req.method === "DELETE" && url.startsWith("/v2/videos/")) {
        res.writeHead(204);
        return res.end();
      }
      json(404, { error: "not found" });
    });
  });
}

let server: Server;
let ctx: TestContext;
// oxlint-disable-next-line eslint/no-unused-vars -- set in beforeAll; this part drains no deletions.
let deletions: ProviderDeletionRunner;

beforeAll(async () => {
  server = fakeProviders();
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const aiVideo = {
    heygenUrl: base,
    synthesiaUrl: base,
    synthesiaUploadUrl: base,
    synthesiaDeveloperUrl: base,
    liveAvatarUrl: base,
    workers: 0,
  };
  ctx = await createTestApp({ aiVideo });
  const config = { ...loadConfig(), logLevel: "silent" as const, aiVideo };
  deletions = new ProviderDeletionRunner({
    sql: ctx.services.sql,
    keyring: ctx.services.keyring,
    config,
    log: { info: () => {}, error: () => {} },
  });
}, 60_000);
afterAll(async () => {
  await ctx.close();
  server.close();
});

const mailer = () => ctx.services.mailer as MemoryMailer;
const quiet = { warn: () => undefined };

describe("organisations after leaving (ADR 0315)", () => {
  /** A switch whose time to retrieve the data ended `endedDaysAgo` days ago (negative: still to come). */
  const switched = async (tenantId: string, endedDaysAgo: number) => {
    // In calendar days in SQL, as the table's checks and the switch route count them: 30 × 24 h fall an hour
    // short when the window holds the end of daylight saving time.
    await ctx.services.sql`
      insert into organisation_switch_requests (tenant_id, requested_at, switch_at, transition_until, retrieve_until)
      select ${tenantId}, r - interval '61 days', r - interval '60 days', r - interval '30 days', r
      from (select now() + make_interval(days => ${-endedDaysAgo}) as r) x`;
  };
  const schedule = (tenantId: string) =>
    ctx.services.sql<
      {
        eraseAt: Date;
        exportEndsAt: Date;
        firstNoticeAt: Date | null;
        lastNoticeAt: Date | null;
        dueTicketAt: Date | null;
      }[]
    >`
      select erase_at, export_ends_at, first_notice_at, last_notice_at, due_ticket_at from organisation_erasures where tenant_id = ${tenantId}`;
  const deps = () => ({ sql: ctx.services.sql, mailer: ctx.services.mailer, config: ctx.config });

  it("announces the deadline during retrieval, prepares seven days ahead and erases when due", async () => {
    const early = await signup(ctx.app);
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await switched(early.user.tenantId, -5);
    await switched(tenantId, 1);
    expect(ctx.config.orgDeleteAfterExportDays).toBe(30);

    await scheduleErasures(deps(), quiet);
    expect((await schedule(early.user.tenantId))[0]!.eraseAt.getTime() - Date.now()).toBeGreaterThan(34 * 86_400_000);
    expect(mailer().sent.filter((m) => m.to === early.user.email && /erased/.test(m.subject))).toHaveLength(1);
    const [s] = await schedule(tenantId);
    expect(Math.round((s!.eraseAt.getTime() - Date.now()) / 86_400_000)).toBe(29);
    const first = mailer().sent.filter((m) => m.to === owner.user.email && /will be erased on/.test(m.subject));
    expect(first).toHaveLength(1);
    expect(first[0]!.text).toContain("Organisation → Contracts");

    // Nothing more the next hour; erasing now is refused.
    await scheduleErasures(deps(), quiet);
    expect(mailer().sent.filter((m) => m.to === owner.user.email && /will be erased on/.test(m.subject))).toHaveLength(
      1,
    );
    const runner = platformJobRunner(ctx);
    const early1 = await runPlatformJob(ctx, runner, "erase_organisation", { tenantId });
    expect(early1).toMatchObject({ status: "failed", error: "not_due" });
    expect(await runPlatformJob(ctx, runner, "erase_organisation", { tenantId: early.user.tenantId })).toMatchObject({
      status: "failed",
      error: "not_due",
    });

    // 7 days before: the second notice.
    await ctx.services
      .sql`update organisation_switch_requests set retrieve_until = now() - interval '24 days', transition_until = now() - interval '54 days', switch_at = now() - interval '84 days', requested_at = now() - interval '85 days' where tenant_id = ${tenantId}`;
    await scheduleErasures(deps(), quiet);
    await scheduleErasures(deps(), quiet);
    expect(mailer().sent.filter((m) => m.to === owner.user.email && /will be erased on/.test(m.subject))).toHaveLength(
      3,
    );
    expect((await schedule(tenantId))[0]!.dueTicketAt).not.toBeNull();
    expect((await schedule(tenantId))[0]!.lastNoticeAt).not.toBeNull();

    // Due: the platform's team gets a ticket and erases it with the platform job.
    await ctx.services
      .sql`update organisation_switch_requests set retrieve_until = now() - interval '31 days', transition_until = now() - interval '61 days', switch_at = now() - interval '91 days', requested_at = now() - interval '92 days' where tenant_id = ${tenantId}`;
    await scheduleErasures(deps(), quiet);
    await scheduleErasures(deps(), quiet);
    expect((await schedule(tenantId))[0]!.dueTicketAt).not.toBeNull();
    const done = await runPlatformJob(ctx, runner, "erase_organisation", { tenantId });
    expect(done.status).toBe("done");
    expect(done.result).toMatchObject({ erased: true, basis: "switch", members: 1 });
    expect(await ctx.services.sql`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
    expect(await ctx.services.sql`select 1 from users where tenant_id = ${tenantId}`).toHaveLength(0);
    expect(mailer().last(owner.user.email)!.subject).toMatch(/has been erased/);
  });

  it("takes the schedule back when the switch is withdrawn, and follows a termination", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await switched(tenantId, 2);
    await scheduleErasures(deps(), quiet);
    expect(await schedule(tenantId)).toHaveLength(1);
    await ctx.services.sql`update organisation_switch_requests set withdrawn_at = now() where tenant_id = ${tenantId}`;
    await scheduleErasures(deps(), quiet);
    expect(await schedule(tenantId)).toEqual([]);

    // A termination in force: 30 days to export, then ORG_DELETE_AFTER_EXPORT_DAYS (here 21, within the maximum 30).
    await ctx.services.sql`
      insert into organisation_restrictions (tenant_id, kind, facts, rule, effective_at, imposed_by)
      values (${tenantId}, 'termination', 'Repeated breaches of Annex D after warnings.', 'Terms § 12(4)', now() - interval '31 days', 'ops@platform.test')`;
    await scheduleErasures({ ...deps(), config: { ...ctx.config, orgDeleteAfterExportDays: 21 } }, quiet);
    const [s] = await schedule(tenantId);
    expect(Math.round((s!.eraseAt.getTime() - Date.now()) / 86_400_000)).toBe(20);
  });
  it("never moves an overdue deadline to the sweep date and refuses withdrawn or extended sources", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await switched(tenantId, 35);
    await scheduleErasures(deps(), quiet);
    const first = (await schedule(tenantId))[0]!;
    expect(Math.round((first.eraseAt.getTime() - Date.now()) / 86_400_000)).toBe(-5);
    const runner = platformJobRunner(ctx);
    expect(await runPlatformJob(ctx, runner, "erase_organisation", { tenantId })).toMatchObject({
      status: "failed",
      error: "not_told",
    });
    await scheduleErasures(deps(), quiet);
    expect((await schedule(tenantId))[0]!.eraseAt).toEqual(first.eraseAt);
    await ctx.services
      .sql`update organisation_switch_requests set retrieve_until = retrieve_until + interval '60 days' where tenant_id = ${tenantId}`;
    expect(await runPlatformJob(ctx, runner, "erase_organisation", { tenantId })).toMatchObject({
      status: "failed",
      error: "schedule_changed",
    });
    await scheduleErasures(deps(), quiet);
    expect((await schedule(tenantId))[0]).toMatchObject({ lastNoticeAt: null, dueTicketAt: null });
    await ctx.services.sql`update organisation_switch_requests set withdrawn_at = now() where tenant_id = ${tenantId}`;
    expect(await runPlatformJob(ctx, runner, "erase_organisation", { tenantId })).toMatchObject({
      status: "failed",
      error: "schedule_changed",
    });
    expect(await ctx.services.sql`select 1 from tenants where id = ${tenantId}`).toHaveLength(1);
  });

  it("accepts an earlier verified controller instruction only with its own open data_request ticket (ADR 0439)", async () => {
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    const other = await signup(ctx.app);
    const ticketFor = async (id: string, category = "data_request", status = "open") =>
      (
        await ctx.services.sql<{ number: number }[]>`
      insert into support_tickets (tenant_id, reporter_account_id, queue, subject, category, status)
      values (${id}, (select account_id from users where tenant_id = ${id} limit 1), 'platform', 'Verified erasure instruction', ${category}, ${status}) returning number::int`
      )[0]!.number;
    const runner = platformJobRunner(ctx);
    const controllerInstruction = {
      confirmed: true,
      reference: "Verified instruction, authorised controller, 2026-11-15",
    };
    expect(await runPlatformJob(ctx, runner, "erase_organisation", { tenantId, controllerInstruction })).toMatchObject({
      status: "failed",
      error: "instruction_invalid",
    });
    expect(
      await runPlatformJob(ctx, runner, "erase_organisation", {
        tenantId,
        ticket: await ticketFor(other.user.tenantId),
        controllerInstruction,
      }),
    ).toMatchObject({ status: "failed", error: "instruction_invalid" });
    // Any other category, or a ticket already resolved or closed, carries no instruction.
    for (const [category, status] of [
      ["privacy", "open"],
      ["question", "new"],
      ["data_request", "resolved"],
      ["data_request", "closed"],
    ] as const) {
      expect(
        await runPlatformJob(ctx, runner, "erase_organisation", {
          tenantId,
          ticket: await ticketFor(tenantId, category, status),
          controllerInstruction,
        }),
        `${category} ${status}`,
      ).toMatchObject({ status: "failed", error: "instruction_invalid" });
    }
    expect(await ctx.services.sql`select 1 from tenants where id = ${tenantId}`).toHaveLength(1);
    const ticket = await ticketFor(tenantId);
    const done = await runPlatformJob(ctx, runner, "erase_organisation", { tenantId, ticket, controllerInstruction });
    expect(done).toMatchObject({
      status: "done",
      result: { erased: true, basis: "controller_instruction", instructionTicket: ticket },
    });
    expect(await ctx.services.sql`select 1 from tenants where id = ${tenantId}`).toHaveLength(0);
  });
});
