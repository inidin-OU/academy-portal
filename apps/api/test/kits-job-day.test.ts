import { randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobDay } from "../src/kits/job-day.js";
import { localDay } from "../src/time/calendar.js";
import { zoneOf } from "../src/time/zones.js";
import { createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const tag = randomBytes(3).toString("hex");

describe("the course factory's today (ADR 0535)", () => {
  it("is the day of whoever started the job: the person who ordered it, the organisation, else the platform", async () => {
    const sql = ctx.services.sql;
    const owner = await signup(ctx.app);
    const tenantId = owner.user.tenantId;
    await sql`update tenants set time_zone = 'America/New_York' where id = ${tenantId}`;
    const [account] = await sql<{ accountId: string }[]>`select account_id from users where id = ${owner.user.id}`;
    await sql`update accounts set time_zone = 'Pacific/Auckland' where id = ${account!.accountId}`;
    const topic = async (org: string | null, key: string) => {
      const [row] = await sql<{ id: string }[]>`
        insert into kit_topics (key, title, description, language, plan, tenant_id, work_path)
        values (${`${key}-${tag}`}, 'Days', '', 'en', ${sql.json({ goal: "Count days" })}, ${org},
                ${org ? "org_internal" : "public"}) returning id`;
      return row!.id;
    };
    const job = async (topicId: string, tenant: string | null, ownerAccount: string | null) => {
      const [row] = await sql<{ id: string }[]>`
        insert into kit_jobs (topic_id, kind, stage, state, cost_cap_eur, stepwise, status, owner_account_id)
        values (${topicId}, 'plan', 'understand', '{}'::jsonb, 1, false, 'running', ${ownerAccount}) returning id`;
      return { id: row!.id, tenantId: tenant };
    };
    const platform = await job(await topic(null, "platform-day"), null, null);
    const org = await job(await topic(tenantId, "org-day"), tenantId, null);
    const ordered = await job(await topic(tenantId, "ordered-day"), tenantId, account!.accountId);

    // 23:30 UTC on 10 March 2027: still the 10th in UTC and New York, already the 11th in Paris and Auckland.
    const at = new Date("2027-03-10T23:30:00Z");
    expect(await jobDay(sql, platform, at)).toBe(localDay(zoneOf("operation"), at));
    expect(await jobDay(sql, org, at)).toBe("2027-03-10");
    expect(await jobDay(sql, ordered, at)).toBe("2027-03-11");
  });
});
