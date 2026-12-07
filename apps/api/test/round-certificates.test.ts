import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, TeamDetail, TrainingCertificate } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { BadgeIssuer } from "../src/interop/badges.js";
import { issueRoundCertificates } from "../src/modules/teams/certificates.js";

let ctx: TestContext;
let issuer: BadgeIssuer;
beforeAll(async () => {
  ctx = await createTestApp();
  issuer = new BadgeIssuer(ctx.services.kms, "https://api.example");
});
afterAll(async () => {
  await ctx.close();
});

const call = (method: "GET" | "POST" | "PUT", url: string, token?: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(token ? { headers: bearer(token) } : {}), ...(payload ? { payload } : {}) });

async function requiredCourse(owner: AuthResponse, people: AuthResponse[], recurMonths: number | null) {
  const { course, lo } = await draftCourse(ctx.app, owner.token, "Security awareness");
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  const team = (await call("POST", "/v1/teams", owner.token, { name: `Staff ${course.id.slice(0, 6)}` })).json()
    .team as TeamDetail;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: people.map((p) => p.user.id) });
  await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, {
    courseId: course.id,
    kind: "mandatory",
    recurMonths,
  });
  return { course, lo };
}

const recordOf = async (userId: string) =>
  (
    await ctx.services.sql<
      { id: string }[]
    >`select id from training_records where user_id = ${userId} and status = 'completed'`
  )[0]!.id;

describe("a certificate per round", () => {
  it("issues an Open Badge valid until the training is due again, and a certificate for the right people", async () => {
    const owner = await signup(ctx.app);
    const ana = await addUser(ctx.app, owner, "student");
    const ben = await addUser(ctx.app, owner, "student");
    const { lo } = await requiredCourse(owner, [ana, ben], 6);
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, ana.token, { completed: true });
    await issueRoundCertificates(ctx.services.sql, issuer);

    const recordId = await recordOf(ana.user.id);
    const [badge] = await ctx.services.sql<{ id: string; credential: { validUntil?: string; name: string } }[]>`
      select id, credential from badges where training_record_id = ${recordId}
    `;
    expect(badge!.credential.name).toBe("Security awareness: required training completed");
    // The list names its kind and course, for the web app to word in the reader's language.
    expect((await call("GET", "/v1/me/badges", ana.token)).json().badges).toContainEqual(
      expect.objectContaining({ id: badge!.id, kind: "training", course: "Security awareness" }),
    );
    const months = (Date.parse(badge!.credential.validUntil!) - Date.now()) / (30.4 * 86400_000);
    expect(months).toBeGreaterThan(5.5);
    expect((await call("GET", `/v1/badges/credentials/${badge!.id}`, owner.token)).json().verification.valid).toBe(
      true,
    );
    // Issued once.
    await issueRoundCertificates(ctx.services.sql, issuer);
    expect((await ctx.services.sql`select 1 from badges where training_record_id = ${recordId}`).length).toBe(1);

    const mine = (await call("GET", `/v1/certificates/${recordId}`, ana.token)).json()
      .certificate as TrainingCertificate;
    expect(mine).toMatchObject({
      person: ana.user.name,
      course: { title: "Security awareness" },
      organisation: `Org ${owner.slug}`,
      badgeId: badge!.id,
    });
    expect((await call("GET", `/v1/certificates/${recordId}`, owner.token)).statusCode).toBe(200);
    expect((await call("GET", `/v1/certificates/${recordId}`, ben.token)).statusCode).toBe(403);
  });

  it("reports a certificate past its validity as expired", async () => {
    const owner = await signup(ctx.app);
    const cleo = await addUser(ctx.app, owner, "student");
    const { lo } = await requiredCourse(owner, [cleo], 12);
    await call("PUT", `/v1/learning-objects/${lo.id}/progress`, cleo.token, { completed: true });
    const recordId = await recordOf(cleo.user.id);
    await ctx.services.sql`update training_records set valid_until = now() - interval '1 day' where id = ${recordId}`;
    await issueRoundCertificates(ctx.services.sql, issuer);
    const [badge] = await ctx.services.sql<
      { id: string }[]
    >`select id from badges where training_record_id = ${recordId}`;
    expect((await call("GET", `/v1/badges/credentials/${badge!.id}`, owner.token)).json().verification).toMatchObject({
      valid: false,
      reason: "expired",
    });
  });
});
