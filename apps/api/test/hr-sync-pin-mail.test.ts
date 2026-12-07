/**
 * Pinning tests for the HR sync's failure alert (hr/sync.ts, notifyFailure): which administrators get it, at most
 * once per 24 hours (a preview's failure too), what happens when the mail cannot be sent, and no alert when another
 * worker already ended the run.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Locale } from "@academy/contracts";
import { renderMail } from "../src/mail/templates.js";
import { addUser, createTestApp, type TestContext } from "./helpers.js";
import { pinOrg, type PinOrg } from "./hr-sync-pin-kit.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const offline = async () => {
  throw new Error("Offline for the test");
};
/** Sets the connection's last alert to this long ago (a Postgres interval). */
const alertedAgo = (f: PinOrg, interval: string) =>
  ctx.services.sql`update hr_connections set failure_alerted_at = now() - ${interval}::interval
    where id = ${f.connectionId}`;
const alertedAt = async (f: PinOrg) =>
  (await ctx.services.sql`select failure_alerted_at from hr_connections where id = ${f.connectionId}`)[0]!
    .failureAlertedAt as Date | null;

describe("HR sync pins: the failure alert", () => {
  it("goes to the active administrators once per 24 hours, and an apply's success clears it", async () => {
    const f = await pinOrg(ctx, 1);
    const admin = (await addUser(ctx.app, f.org, "org_admin")).user.id;
    const away = (await addUser(ctx.app, f.org, "org_admin")).user.id;
    await ctx.services.sql`update users set suspended_at = now() where id = ${away}`;
    const people = await ctx.services.sql<
      { name: string; email: string; locale: Locale | null; organisation: string }[]
    >`
      select u.name, u.email, u.locale, t.name as organisation from users u join tenants t on t.id = u.tenant_id
      where u.id in ${ctx.services.sql([f.org.user.id, admin])}`;
    const alert = people
      .map((a) =>
        renderMail("hr_sync_failed", a.locale, a.email, {
          name: a.name,
          organisation: a.organisation,
          link: `${f.deps.config.webUrl}/admin/integrations#hr`,
        }),
      )
      .sort((x, y) => x.to.localeCompare(y.to));
    const sent = () => [...f.mailer.sent].sort((x, y) => x.to.localeCompare(y.to));

    f.during = offline;
    expect((await f.preview()).status).toBe("failed");
    expect(sent()).toEqual(alert);
    expect(await alertedAt(f)).not.toBeNull();
    expect((await f.preview()).status).toBe("failed");
    expect(f.mailer.sent).toHaveLength(2);
    await alertedAgo(f, "23 hours 59 minutes");
    await f.preview();
    expect(f.mailer.sent).toHaveLength(2);
    await alertedAgo(f, "24 hours 1 minute");
    await f.preview();
    expect(f.mailer.sent).toHaveLength(4);

    f.during = null;
    const preview = await f.preview();
    expect(await alertedAt(f)).not.toBeNull();
    expect((await f.apply(preview.id)).status).toBe("succeeded");
    expect(await alertedAt(f)).toBeNull();
  });

  it("a mail that cannot be sent is logged and the alert is tried again after five minutes", async () => {
    const f = await pinOrg(ctx, 0);
    let attempts = 0;
    const logged: [unknown, string | undefined][] = [];
    f.deps.mailer = {
      send: async () => {
        attempts++;
        throw new Error("Mail server down for the test");
      },
    };
    f.deps.log = { error: (obj, msg) => void logged.push([obj, msg]) };
    f.during = offline;
    expect((await f.preview()).status).toBe("failed");
    expect(attempts).toBe(1);
    expect(logged).toEqual([[{ err: expect.any(Error), tenantId: f.tid }, "HR failure notification failed"]]);
    const [mark] = await ctx.services.sql`select failure_alerted_at <= now() - interval '23 hours 55 minutes'
      and failure_alerted_at > now() - interval '23 hours 56 minutes' as ok from hr_connections
      where id = ${f.connectionId}`;
    expect(mark!.ok).toBe(true);
    await f.preview();
    expect(attempts).toBe(1);
  });

  it("no alert when another worker already ended the run: the answer is that worker's run", async () => {
    const f = await pinOrg(ctx, 1);
    f.during = async () => {
      await ctx.services.sql`update hr_runs set status = 'failed', finished_at = now(), error = 'Ended by the test',
        error_code = 'test_ended' where connection_id = ${f.connectionId} and status = 'running'`;
    };
    const run = await f.preview();
    expect(run).toMatchObject({ status: "failed", error: "Ended by the test", errorCode: "test_ended" });
    expect(f.mailer.sent).toHaveLength(0);
    expect(await alertedAt(f)).toBeNull();
    const [c] = await ctx.services.sql`select last_run_at from hr_connections where id = ${f.connectionId}`;
    expect(c!.lastRunAt).toBeNull();
  });
});
