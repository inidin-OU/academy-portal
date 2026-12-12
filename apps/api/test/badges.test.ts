import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { importJWK, jwtVerify } from "jose";
import type { AuthResponse } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { badgeHandler } from "../src/modules/badges/handler.js";
import { BadgeIssuer } from "../src/interop/badges.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(() => ctx.close());

const call = (user: AuthResponse | null, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, ...(user ? { headers: bearer(user.token) } : {}), ...(payload ? { payload } : {}) });

async function completeCourse() {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const { course, module, lo } = await draftCourse(ctx.app, owner.token, "Cloud Security Basics");
  const reading = (
    await call(owner, "POST", `/v1/modules/${module.id}/learning-objects`, {
      type: "reading",
      title: "Threats",
      content: { body: "x" },
    })
  ).json().learningObject;
  await call(owner, "POST", `/v1/courses/${course.id}/publish`);
  const handler = badgeHandler(
    ctx.services.sql,
    new BadgeIssuer(ctx.services.kms, "http://localhost:4000"),
    ctx.services.hub,
  );
  const completed = (loId: string) =>
    handler({
      specversion: "1.0",
      id: randomUUID(),
      source: "t",
      type: "lo.completed",
      time: new Date().toISOString(),
      datacontenttype: "application/json",
      tenantid: owner.user.tenantId,
      data: { learningObjectId: loId, courseId: course.id, userId: learner.user.id },
    });
  return { owner, learner, course, items: [lo, reading], completed };
}

describe("Open Badges 3.0", () => {
  it("issues one signed credential when every item of a course is done", async () => {
    const { learner, course, items, completed } = await completeCourse();
    await call(learner, "PUT", `/v1/learning-objects/${items[0].id}/progress`, { completed: true });
    await completed(items[0].id);
    expect((await call(learner, "GET", "/v1/me/badges")).json().badges).toEqual([]);

    await call(learner, "PUT", `/v1/learning-objects/${items[1].id}/progress`, { completed: true });
    await completed(items[1].id);
    await completed(items[1].id); // redelivered event: still one badge
    const badges = (await call(learner, "GET", "/v1/me/badges")).json().badges;
    expect(badges).toHaveLength(1);
    expect(badges[0]).toMatchObject({
      courseId: course.id,
      name: "Cloud Security Basics: course completed",
      kind: "course",
      course: "Cloud Security Basics",
      revoked: false,
      url: expect.stringMatching(/\/badges\/[0-9a-f-]{36}$/),
    });

    // The credential, for signed-in people (ADR 0337): an OpenBadgeCredential that names the course, not the person.
    expect((await call(null, "GET", `/v1/badges/credentials/${badges[0].id}`)).statusCode).toBe(401);
    const pub = (await call(learner, "GET", `/v1/badges/credentials/${badges[0].id}`)).json();
    expect(pub.credential.type).toEqual(["VerifiableCredential", "OpenBadgeCredential"]);
    expect(pub.credential["@context"][0]).toBe("https://www.w3.org/ns/credentials/v2");
    expect(pub.credential.credentialSubject.achievement).toMatchObject({
      type: ["Achievement"],
      achievementType: "Course",
      name: "Cloud Security Basics",
    });
    expect(JSON.stringify(pub.credential)).not.toContain(learner.user.email);
    const id = pub.credential.credentialSubject.identifier[0];
    expect(id.identityHash).toBe(
      `sha256$${createHash("sha256")
        .update(learner.user.email + id.salt)
        .digest("hex")}`,
    );
    expect(pub.verification).toMatchObject({ valid: true });
  });

  it("can be verified independently from the issuer's published key, and fails when tampered or revoked", async () => {
    const { owner, learner, items, completed } = await completeCourse();
    for (const lo of items) {
      await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
      await completed(lo.id);
    }
    const [badge] = (await call(learner, "GET", "/v1/me/badges")).json().badges;

    // A relying party: fetch the issuer profile named in the credential, verify the JWT with its key.
    const issuer = (await call(null, "GET", `/v1/badges/issuers/${owner.user.tenantId}`)).json();
    expect(issuer.type).toEqual(["Profile"]);
    const key = await importJWK(issuer.verificationMethod[0].publicKeyJwk, "EdDSA");
    const { payload, protectedHeader } = await jwtVerify(badge.jwt, key);
    expect(protectedHeader).toMatchObject({ alg: "EdDSA", typ: "vc+jwt" });
    expect(payload.issuer).toMatchObject({ id: issuer.id });

    // Change the achievement name and keep the signature: rejected.
    const [h, p, s] = badge.jwt.split(".");
    const forged = JSON.parse(Buffer.from(p, "base64url").toString());
    forged.credentialSubject.achievement.name = "Senior Security Architect";
    const tampered = `${h}.${Buffer.from(JSON.stringify(forged)).toString("base64url")}.${s}`;
    expect((await call(owner, "POST", "/v1/badges/verify", { jwt: tampered })).json().verification).toMatchObject({
      valid: false,
    });
    expect((await call(owner, "POST", "/v1/badges/verify", { jwt: badge.jwt })).json().verification.valid).toBe(true);

    expect((await call(learner, "POST", `/v1/admin/badges/${badge.id}/revoke`)).statusCode).toBe(403);
    expect((await call(owner, "POST", `/v1/admin/badges/${badge.id}/revoke`)).statusCode).toBe(200);
    expect((await call(owner, "POST", "/v1/badges/verify", { jwt: badge.jwt })).json().verification).toMatchObject({
      valid: false,
      reason: "revoked by the issuer",
    });
    expect((await call(learner, "GET", "/v1/me/badges")).json().badges[0].revoked).toBe(true);
  });

  it("records its cryptosuite and key, and refuses a suite this release doesn't know (ADR 0623)", async () => {
    const { owner, learner, items, completed } = await completeCourse();
    for (const lo of items) {
      await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
      await completed(lo.id);
    }
    const [badge] = (await call(learner, "GET", "/v1/me/badges")).json().badges;
    const sql = ctx.services.sql;
    const [row] = await sql<{ suite: string; kid: string }[]>`select suite, kid from badges where id = ${badge.id}`;
    const [key] = await sql<{ suite: string; kid: string }[]>`
      select suite, kid from badge_issuer_keys where tenant_id = ${owner.user.tenantId}`;
    expect(row).toEqual({ suite: "jose-eddsa-ed25519", kid: key!.kid });
    expect(key!.suite).toBe("jose-eddsa-ed25519");

    // A key whose recorded suite is unknown: the credential is refused, whatever its header says.
    await sql`update badge_issuer_keys set suite = 'future-suite' where tenant_id = ${owner.user.tenantId}`;
    expect((await call(owner, "POST", "/v1/badges/verify", { jwt: badge.jwt })).json().verification).toMatchObject({
      valid: false,
      reason: "unknown cryptosuite future-suite",
    });
    await sql`update badge_issuer_keys set suite = 'jose-eddsa-ed25519' where tenant_id = ${owner.user.tenantId}`;
    expect((await call(owner, "POST", "/v1/badges/verify", { jwt: badge.jwt })).json().verification.valid).toBe(true);
  });

  it("is erased with the person", async () => {
    const { owner, learner, items, completed } = await completeCourse();
    for (const lo of items) {
      await call(learner, "PUT", `/v1/learning-objects/${lo.id}/progress`, { completed: true });
      await completed(lo.id);
    }
    const [badge] = (await call(learner, "GET", "/v1/me/badges")).json().badges;
    const res = await call(owner, "DELETE", `/v1/admin/users/${learner.user.id}`);
    expect(res.json().erasure.deleted.badges).toBe(1);
    expect((await call(owner, "GET", `/v1/badges/credentials/${badge.id}`)).statusCode).toBe(404);
    expect((await call(owner, "POST", "/v1/badges/verify", { jwt: badge.jwt })).json().verification).toMatchObject({
      valid: false,
    });
  });
});
