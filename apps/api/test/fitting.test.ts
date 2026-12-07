import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { bktUpdate, BKT_DEFAULTS, type BktParams } from "../src/adaptive/bkt.js";
import { recordEvidence } from "../src/adaptive/mastery.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse, method: "GET" | "POST", url: string) =>
  ctx.app.inject({ method, url, headers: bearer(user.token) });

function rng(seed: number) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}

/** Records simulated learners' answers on a skill (as the adaptivity consumer would). */
async function simulateClass(tenantId: string, skillKey: string, truth: BktParams, learners: number, answers: number) {
  const r = rng(11);
  const [skill] = await ctx.services.sql<{ id: string }[]>`
    insert into skills (tenant_id, key, name) values (${tenantId}, ${skillKey}, ${skillKey}) on conflict (tenant_id, key) do update set name = excluded.name returning id
  `;
  const rows = [];
  for (let i = 0; i < learners; i++) {
    const [u] = await ctx.services.sql<{ id: string }[]>`
      insert into users (tenant_id, email, name, roles) values (${tenantId}, ${`sim-${randomUUID()}@x.test`}, 'Sim', '{student}') returning id
    `;
    let known = r() < truth.init;
    for (let k = 0; k < answers; k++) {
      const correct = known ? r() >= truth.slip : r() < truth.guess;
      if (!known && r() < truth.learn) known = true;
      rows.push({ tenantId, userId: u!.id, skillId: skill!.id, source: "quiz", correct, pBefore: 0, pAfter: 0 });
    }
  }
  await ctx.services
    .sql`insert into mastery_evidence ${ctx.services.sql(rows, "tenantId", "userId", "skillId", "source", "correct", "pBefore", "pAfter")}`;
}

describe("fitted knowledge tracing", () => {
  it("learns per-skill parameters from evidence and uses them for new learners", async () => {
    const owner = await signup(ctx.app);
    const truth: BktParams = { init: 0.55, learn: 0.1, slip: 0.12, guess: 0.15 };
    await simulateClass(owner.user.tenantId, "sql.joins", truth, 300, 12);
    await simulateClass(owner.user.tenantId, "sql.rare", truth, 2, 3);

    const res = await call(owner, "POST", "/v1/admin/skills/fit");
    expect(res.statusCode, res.body).toBe(200);
    const fits = res.json().skills;
    const joins = fits.find((f: { key: string }) => f.key === "sql.joins");
    expect(joins).toMatchObject({ fitted: true, learners: 300, observations: 3600 });
    expect(joins.params.init).toBeCloseTo(truth.init, 1);
    expect(joins.params.slip).toBeCloseTo(truth.slip, 1);
    expect(joins.logLikelihood).toBeGreaterThan(joins.baselineLogLikelihood);
    expect(fits.find((f: { key: string }) => f.key === "sql.rare")).toMatchObject({
      fitted: false,
      reason: expect.stringContaining("needs"),
    });
    expect(
      (await call(owner, "GET", "/v1/admin/skills/params")).json().params.map((p: { key: string }) => p.key),
    ).toEqual(["sql.joins"]);

    // A new learner's first correct answer now moves mastery by the fitted model, not the defaults.
    const learner = await addUser(ctx.app, owner, "student");
    expect((await call(learner, "POST", "/v1/admin/skills/fit")).statusCode).toBe(403);
    const [changed] = await withTenant(ctx.services.sql, { tenantId: owner.user.tenantId }, (tx) =>
      recordEvidence(tx, {
        tenantId: owner.user.tenantId,
        userId: learner.user.id,
        skillKeys: ["sql.joins"],
        correct: true,
        source: "quiz",
      }),
    );
    expect(changed!.pMastery).toBeCloseTo(bktUpdate(joins.params.init, true, joins.params), 4);
    expect(changed!.pMastery).not.toBeCloseTo(bktUpdate(BKT_DEFAULTS.init, true), 2);
    const log = (await call(owner, "GET", "/v1/admin/audit")).json().entries;
    expect(log.find((e: { action: string }) => e.action === "model.fitted")).toMatchObject({
      details: { skills: 2, fitted: 1 },
    });
  });
});
