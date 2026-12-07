// Pins eraseOrganisation (organisation/erasure.ts) for an organisation that never left, as it is before its
// schedule's checks become their own step: the platform job refuses with not_scheduled and the organisation stays.
import { afterAll, beforeAll, expect, it } from "vitest";
import { createTestApp, platformJobRunner, runPlatformJob, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

it("an organisation that never left is not erased: not_scheduled, and it stays", async () => {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  const job = await runPlatformJob(ctx, platformJobRunner(ctx), "erase_organisation", { tenantId });
  expect(job).toMatchObject({ status: "failed", error: "not_scheduled" });
  const [t] = await ctx.services.sql<{ n: number }[]>`select count(*)::int as n from tenants where id = ${tenantId}`;
  expect(t!.n).toBe(1);
});
