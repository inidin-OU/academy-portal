import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AiUsageView, AuthResponse } from "@academy/contracts";
import { sendOrgOutage } from "../src/ai/outages.js";
import type { FellBack } from "../src/ai/provider.js";
import { withTenant } from "../src/db/client.js";
import { bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { atInstant } from "./time.js";

/**
 * An organisation's administrators see their own AI fallbacks and total outages (ADR 0551): kept
 * with the organisation, codes only, and strictly its own: another organisation's never show.
 */

/** Words a provider might send back that must never be kept. */
const QUOTED = "your prompt was: the learner's secret question";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(async () => {
  await ctx.close();
});

const usage = async (u: AuthResponse, days = 30) => {
  const res = await ctx.app.inject({ method: "GET", url: `/v1/admin/ai/usage?days=${days}`, headers: bearer(u.token) });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as AiUsageView;
};

/** An organisation with one provider of its own and a model on it. */
async function org() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId!;
  const [conn] = await ctx.services.sql<{ id: string }[]>`
    insert into ai_connections (tenant_id, name, vendor) values (${tenantId}, 'Own', 'mistral') returning id`;
  return { owner, tenantId, connectionId: conn!.id };
}

const given = (connectionId: string, code: string, model = "mistral-large"): FellBack => ({
  modelId: randomUUID(),
  connectionId,
  vendor: "mistral",
  model,
  code,
  error: QUOTED,
});

/** A usage record of the organisation's provider, with the models given up before it answered. */
const used = (o: { tenantId: string; connectionId: string }, fellBack: FellBack[] | null) =>
  ctx.services.sql`
    insert into ai_usage (tenant_id, connection_id, feature, provider, model, purpose, fell_back)
    values (${o.tenantId}, ${o.connectionId}, 'mentor', 'mistral', 'mistral-small', 'chat.companion',
            ${fellBack ? JSON.stringify(fellBack.map(({ error: _e, ...row }) => row)) : null}::text::jsonb)`;

describe("the period of the usage view (ADR 0535 addendum Z6)", () => {
  it("is N calendar days, today included, from 00:00 in the organisation's zone, and names it", async () => {
    const a = await org();
    await ctx.services.sql`update tenants set time_zone = 'Asia/Tokyo' where id = ${a.tenantId}`;
    // 23:30Z on 2 December is 08:30 on the 3rd in Tokyo: the last 7 days began at 00:00 on 27 November there.
    const view = await atInstant("2026-12-02T23:30:00Z", () => usage(a.owner, 7));
    expect(view).toMatchObject({ days: 7, since: "2026-11-26T15:00:00.000Z", timeZone: "Asia/Tokyo" });
  });
});

describe("an organisation's own total outages (ADR 0551)", () => {
  it("are kept with the organisation, codes only, the same chain failing the same way counted up", async () => {
    const a = await org();
    const links = [given(a.connectionId, "http_529"), given(a.connectionId, "no_credit")];
    for (let i = 0; i < 3; i++)
      expect(await sendOrgOutage(ctx.services.sql, a.tenantId, "json", "chat.course", links)).toBe(true);
    const rows = await ctx.services.sql<{ kind: string; purpose: string; links: unknown; count: number }[]>`
      select kind, purpose, links, count from ai_org_outages where tenant_id = ${a.tenantId}`;
    // One chain failing the same way: one row a minute, counted (a minute may turn between the reports).
    expect(rows.reduce((n, r) => n + r.count, 0)).toBe(3);
    expect(rows.every((r) => r.kind === "json" && r.purpose === "chat.course")).toBe(true);
    expect(rows[0]!.links).toEqual(links.map(({ error: _e, ...row }) => row));
    expect(JSON.stringify(rows)).not.toContain("secret");
    // Nothing of it reaches the console's log.
    const [platform] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from platform.ai_outages where purpose = 'chat.course'
        and links @> ${JSON.stringify([{ connectionId: a.connectionId }])}::text::jsonb`;
    expect(platform!.n).toBe(0);
  });

  it("drops a report that doesn't fit and keeps nothing of it", async () => {
    const a = await org();
    const ok = given(a.connectionId, "http_500");
    const wrong: [string, string, FellBack[]][] = [
      ["other", "chat.default", [ok]],
      ["chat", "Chat Default", [ok]],
      ["chat", "chat.default", []],
      ["chat", "chat.default", Array.from({ length: 11 }, () => ok)],
      ["chat", "chat.default", [{ ...ok, code: `HTTP 500: ${QUOTED}` }]],
      ["chat", "chat.default", [{ ...ok, model: "my model" }]],
      ["chat", "chat.default", [{ ...ok, modelId: "m-a" }]],
    ];
    for (const [kind, purpose, links] of wrong)
      expect(await sendOrgOutage(ctx.services.sql, a.tenantId, kind as "chat", purpose, links)).toBe(false);
    const [kept] = await ctx.services.sql<{ n: number }[]>`
      select count(*)::int as n from ai_org_outages where tenant_id = ${a.tenantId}`;
    expect(kept!.n).toBe(0);
  });

  it("an organisation's chain reports into its own table through the router", async () => {
    const a = await org();
    ctx.services.aiRouter.outage(a.tenantId, "chat.practice")("chat", [given(a.connectionId, "network")]);
    await vi.waitFor(async () => {
      const rows = await ctx.services
        .sql`select 1 from ai_org_outages where tenant_id = ${a.tenantId} and purpose = 'chat.practice'`;
      expect(rows).toHaveLength(1);
    });
  });
});

describe("AI set-up → Usage shows the organisation's own fallbacks and outages, and nobody else's", () => {
  it("per task, model given up and reason, the outages per chain, and the calls after a fallback", async () => {
    const a = await org();
    const b = await org();
    await used(a, null);
    await used(a, [given(a.connectionId, "call_timeout:pause")]);
    await used(a, [given(a.connectionId, "call_timeout:pause")]);
    await used(b, [given(b.connectionId, "http_401", "b-model")]);
    await sendOrgOutage(ctx.services.sql, a.tenantId, "chat", "chat.companion", [given(a.connectionId, "no_credit")]);
    await sendOrgOutage(ctx.services.sql, b.tenantId, "speech", "speech.narration", [
      given(b.connectionId, "http_503", "b-tts"),
    ]);

    const seen = await usage(a.owner);
    expect(seen.rows).toEqual([expect.objectContaining({ connectionId: a.connectionId, calls: 3, fellBack: 2 })]);
    expect(seen.fallbacks).toEqual([
      expect.objectContaining({
        purpose: "chat.companion",
        connectionId: a.connectionId,
        vendor: "mistral",
        model: "mistral-large",
        code: "call_timeout:pause",
        count: 2,
      }),
    ]);
    expect(seen.outages).toEqual([
      expect.objectContaining({
        kind: "chat",
        purpose: "chat.companion",
        count: 1,
        links: [{ connectionId: a.connectionId, vendor: "mistral", model: "mistral-large", code: "no_credit" }],
      }),
    ]);
    // Nothing of the other organisation, not even a model's name or a code.
    expect(JSON.stringify(seen)).not.toMatch(/b-model|b-tts|http_401|http_503/);
    expect(JSON.stringify(seen)).not.toContain(b.connectionId);

    const other = await usage(b.owner);
    expect(other.fallbacks.map((f) => f.code)).toEqual(["http_401"]);
    expect(other.outages.map((o) => o.purpose)).toEqual(["speech.narration"]);
  });

  it("row-level security keeps an organisation's outages to it", async () => {
    const a = await org();
    const b = await org();
    await sendOrgOutage(ctx.services.sql, b.tenantId, "json", "chat.default", [given(b.connectionId, "error")]);
    const seen = await withTenant(
      ctx.services.sql,
      { tenantId: a.tenantId },
      (tx) => tx`select tenant_id from ai_org_outages`,
    );
    expect(seen).toEqual([]);
    // Writing into another organisation's rows is refused too.
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId: a.tenantId },
        // fixed clock: the policy refuses the row before any of its times counts
        (tx) => tx`insert into ai_org_outages (tenant_id, minute, kind, purpose, chain_key, links)
          values (${b.tenantId}, date_trunc('minute', now()), 'json', 'chat.default', md5('x'),
                  ${JSON.stringify([{ modelId: randomUUID(), connectionId: b.connectionId, vendor: "x", model: "y", code: "error" }])}::text::jsonb)`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("an organisation without a provider of its own still sees its outages and no fallbacks", async () => {
    const owner = await signup(ctx.app);
    const seen = await usage(owner, 7);
    expect(seen).toMatchObject({ days: 7, rows: [], fallbacks: [], outages: [] });
  });
});
