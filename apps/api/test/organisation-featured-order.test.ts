// A featured trainer stops being selectable after losing the teaching role.
import { CONSENT_TEXTS, type OrganisationProfileView } from "@academy/contracts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
}, 60_000);
afterAll(() => ctx.close());

it("returns the remaining featured trainers in order and accepts them when the organisation is saved", async () => {
  const owner = await signup(ctx.app);
  const admin = bearer(owner.token);
  const trainers = [];
  for (let i = 0; i < 3; i++) {
    const trainer = await addUser(ctx.app, owner, "trainer");
    const consent = await ctx.app.inject({
      method: "PATCH",
      url: "/v1/me/public-profile",
      headers: bearer(trainer.token),
      payload: { listed: true, listedVersion: CONSENT_TEXTS.trainer_listing.version },
    });
    expect(consent.statusCode).toBe(200);
    trainers.push(trainer.user.id);
  }
  const update = (trainerIds: string[]) =>
    ctx.app.inject({ method: "PATCH", url: "/v1/admin/organisation", headers: admin, payload: { trainerIds } });
  expect((await update(trainers)).statusCode).toBe(200);
  const former = trainers[1];
  const remaining = trainers.filter((id) => id !== former);
  const role = await ctx.app.inject({
    method: "PATCH",
    url: "/v1/users/" + former,
    headers: admin,
    payload: { roles: ["student"] },
  });
  expect(role.statusCode).toBe(200);
  const view = (
    await ctx.app.inject({ method: "GET", url: "/v1/admin/organisation", headers: admin })
  ).json<OrganisationProfileView>();
  expect(view.trainerOptions.map((option) => option.id)).not.toContain(former);
  expect(view.organisation.trainerIds).toEqual(remaining);
  const reordered = [...remaining].reverse();
  const saved = await update(reordered);
  expect(saved.statusCode).toBe(200);
  expect(saved.json<OrganisationProfileView>().organisation.trainerIds).toEqual(reordered);
});
