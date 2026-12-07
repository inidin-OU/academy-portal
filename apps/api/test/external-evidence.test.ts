import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AuthResponse, ExternalEvidence } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { proofKey } from "../src/modules/teams/external-evidence.js";
import { reencryptTenant } from "../src/crypto/reencrypt.js";
import { Keyring } from "../src/crypto/keyring.js";
import { reconcile } from "../src/modules/teams/records.js";
import { localDay } from "../src/time/calendar.js";
import { platformTimeZone } from "../src/time/platform-zone.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const base = "/v1/external-trainings";
const call = (user: AuthResponse, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(user.token), ...(payload ? { payload } : {}) });
// fixed clock: today for the learner, in their organisation's zone (Europe/Paris here): not after their round opened
// and not in the future for whoever enters it (ADR 0535, stage 2)
const today = () => localDay(platformTimeZone(), new Date());
const pdf = Buffer.from("%PDF-1.4\nprivate proof for the learner\n%%EOF");
const body = () => ({
  title: "External safety",
  provider: "Training company",
  completedOn: today(),
  passed: true,
  file: { name: "proof.pdf", contentBase64: pdf.toString("base64") },
});
async function fixture() {
  const owner = await signup(ctx.app);
  const lead = await addUser(ctx.app, owner, "student");
  const learner = await addUser(ctx.app, owner, "student");
  const stranger = await addUser(ctx.app, owner, "trainer");
  const { course, lo } = await draftCourse(ctx.app, stranger.token);
  expect((await call(stranger, "POST", `/v1/courses/${course.id}/publish`)).statusCode).toBe(200);
  const team = (await call(owner, "POST", "/v1/teams", { name: "Staff" })).json().team;
  await call(owner, "POST", `/v1/teams/${team.id}/members`, { userIds: [learner.user.id, lead.user.id] });
  await call(owner, "PUT", `/v1/teams/${team.id}/leads`, { leads: [{ userId: lead.user.id, kind: "lead" }] });
  expect(
    (
      await call(owner, "POST", `/v1/teams/${team.id}/requirements`, {
        courseId: course.id,
        kind: "mandatory",
        recurMonths: 12,
        renewDays: 1,
      })
    ).statusCode,
  ).toBe(201);
  const [record] = await ctx.services.sql<
    { id: string; requirementId: string }[]
  >`select id, requirement_id from training_records where user_id = ${learner.user.id}`;
  return { owner, lead, learner, stranger, course, lo, team, record: record! };
}
async function submit(user: AuthResponse, extra = {}) {
  const res = await call(user, "POST", base, { ...body(), ...extra });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().evidence as ExternalEvidence;
}
describe("external evidence", () => {
  it("restricts private proofs to their person, current management and admins, including direct RLS and cross-tenant reads", async () => {
    const f = await fixture(),
      other = await signup(ctx.app);
    const e = await submit(f.learner);
    expect(e.status).toBe("submitted");
    for (const u of [f.learner, f.lead, f.owner]) {
      expect((await call(u, "GET", `${base}/${e.id}`)).statusCode).toBe(200);
      const file = await call(u, "GET", `${base}/${e.id}/file`);
      expect(file.statusCode, file.body).toBe(200);
      expect(file.rawPayload.equals(pdf)).toBe(true);
      expect(file.headers["cache-control"]).toBe("no-store");
      expect(file.headers["content-disposition"]).toContain("attachment");
    }
    // Course authorship grants certificate access, never access to the learner's proof.
    for (const u of [f.stranger, other]) {
      expect((await call(u, "GET", `${base}/${e.id}/file`)).statusCode).toBe(404);
      expect((await call(u, "GET", base)).json().evidence).toEqual([]);
    }
    expect(
      await withTenant(
        ctx.services.sql,
        { tenantId: f.owner.user.tenantId, userId: f.stranger.user.id },
        (tx) => tx`select id from external_trainings`,
      ),
    ).toHaveLength(0);
    expect(
      (await call(f.learner, "POST", `${base}/${e.id}/review`, { status: "approved", reason: "self" })).statusCode,
    ).toBe(403);
    const own = await submit(f.lead);
    expect(
      (await call(f.lead, "POST", `${base}/${own.id}/review`, { status: "approved", reason: "self" })).statusCode,
    ).toBe(403);
    expect((await call(f.lead, "POST", base, { ...body(), userId: f.learner.user.id })).statusCode).toBe(403);
    await call(f.owner, "PUT", `/v1/teams/${f.team.id}/leads`, { leads: [] });
    expect((await call(f.lead, "GET", `${base}/${e.id}/file`)).statusCode).toBe(404);
    await ctx.services.sql`update users set manager_id = ${f.lead.user.id} where id = ${f.learner.user.id}`;
    expect((await call(f.lead, "GET", `${base}/${e.id}/file`)).statusCode).toBe(200);
    await ctx.services.sql`update users set suspended_at = now() where id = ${f.lead.user.id}`;
    expect([401, 403]).toContain((await call(f.lead, "GET", base)).statusCode);
  });

  it("encrypts files with a rotatable wrapped key, rejects bad uploads and removes rolled-back objects", async () => {
    const f = await fixture(),
      e = await submit(f.learner);
    const key = proofKey(f.owner.user.tenantId, f.learner.user.id, e.id);
    const stream = (await ctx.services.store.get(key))!;
    const parts = [];
    for await (const part of stream) parts.push(Buffer.from(part));
    expect(Buffer.concat(parts).includes(pdf)).toBe(false);
    const [before] = await ctx.services.sql<
      { fileKey: string }[]
    >`select file_key from external_trainings where id = ${e.id}`;
    expect(Keyring.keyIdOf(before!.fileKey)).not.toBeNull();
    await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, async (tx) => {
      await ctx.services.keyring.createKey(tx, f.owner.user.tenantId, { provider: "platform" });
      expect(
        (await reencryptTenant(tx, ctx.services.keyring, f.owner.user.tenantId))["external_trainings.file_key"],
      ).toBe(1);
    });
    const [after] = await ctx.services.sql<
      { fileKey: string }[]
    >`select file_key from external_trainings where id = ${e.id}`;
    expect(Keyring.keyIdOf(after!.fileKey)).not.toBe(Keyring.keyIdOf(before!.fileKey));
    expect((await call(f.learner, "GET", `${base}/${e.id}/file`)).rawPayload.equals(pdf)).toBe(true);
    for (const file of [
      { name: "fake.pdf", contentBase64: Buffer.from("<html>bad</html>").toString("base64") },
      { name: "../proof.pdf", contentBase64: pdf.toString("base64") },
      { name: "proof.pdf", contentBase64: "%%%bad" },
    ]) {
      expect((await call(f.learner, "POST", base, { ...body(), file })).statusCode).toBe(400);
    }
    expect((await call(f.learner, "POST", base, { ...body(), file: undefined })).statusCode).toBe(400);
    const large = Buffer.alloc(10 * 1024 * 1024, 32);
    pdf.copy(large);
    const largeEvidence = await submit(f.learner, {
      file: { name: "large.pdf", contentBase64: large.toString("base64") },
    });
    expect((await call(f.learner, "GET", `${base}/${largeEvidence.id}/file`)).rawPayload.equals(large)).toBe(true);
    expect(
      (
        await call(f.learner, "POST", base, {
          ...body(),
          file: { name: "too-large.pdf", contentBase64: Buffer.concat([large, Buffer.from("x")]).toString("base64") },
        })
      ).json().error,
    ).toBe("proof_file_size");
    const put = vi.spyOn(ctx.services.store, "put");
    const failed = await call(f.owner, "POST", base, {
      ...body(),
      source: "Manual",
      userId: f.learner.user.id,
      completedOn: "2000-01-01",
      recordId: f.record.id,
    });
    expect(failed.json().error, failed.body).toBe("evidence_too_old");
    const failedKey = put.mock.calls[0]![0];
    put.mockRestore();
    expect(await ctx.services.store.get(failedKey)).toBeNull();
    await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) =>
      ctx.services.keyring.destroyAll(tx, f.owner.user.tenantId),
    );
    expect((await call(f.learner, "GET", `${base}/${e.id}/file`)).statusCode).toBe(410);
  });

  it("atomically approves and fulfils exactly one round without fabricating course progress or quiz claims", async () => {
    const f = await fixture(),
      e = await submit(f.learner, { score: 0.8 });
    const response = await call(f.lead, "POST", `${base}/${e.id}/review`, {
      status: "approved",
      reason: "Verified original certificate",
      recordId: f.record.id,
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(
      response
        .json()
        .events.map((v: { action: string }) => v.action)
        .sort(),
    ).toEqual(["approved", "credited", "submitted"]);
    const [r] = await ctx.services.sql`select * from training_records where id = ${f.record.id}`;
    expect(r).toMatchObject({ status: "completed", evidenceKind: "external", evidenceId: e.id, passed: true });
    expect(
      await ctx.services.sql`select 1 from lo_progress where user_id = ${f.learner.user.id} and status = 'completed'`,
    ).toHaveLength(0);
    expect((await call(f.lead, "POST", `${base}/${e.id}/credit`, { recordId: f.record.id })).statusCode).toBe(200);
    expect(
      await ctx.services
        .sql`select id from external_training_events where evidence_id = ${e.id} and action = 'credited'`,
    ).toHaveLength(1);
    const cert = await call(f.learner, "GET", `/v1/certificates/${f.record.id}`);
    expect(cert.statusCode, cert.body).toBe(200);
    expect(cert.json().certificate.evidenceKind).toBe("external");
    const [badge] = await ctx.services.sql<
      { credential: object }[]
    >`select credential from badges where training_record_id = ${f.record.id}`;
    expect(JSON.stringify(badge!.credential)).toContain("approved external evidence");
    expect(JSON.stringify(badge!.credential)).not.toContain("graded quizzes");
    const reviewAgain = await call(f.owner, "POST", `${base}/${e.id}/review`, { status: "rejected", reason: "Again" });
    expect(reviewAgain.statusCode).toBe(409);
    await expect(
      withTenant(
        ctx.services.sql,
        { tenantId: f.owner.user.tenantId, userId: f.owner.user.id },
        (tx) => tx`update external_training_events set reason = 'changed' where evidence_id = ${e.id}`,
      ),
    ).rejects.toMatchObject({ code: "42501" });
  });

  it("rejects old, expired, failed, wrong-person and closed-round credit without leaving a partial approval", async () => {
    const f = await fixture();
    for (const extra of [{ completedOn: "2000-01-01" }, { passed: false }]) {
      const e = await submit(f.learner, extra);
      const response = await call(f.lead, "POST", `${base}/${e.id}/review`, {
        status: "approved",
        reason: "Check",
        recordId: f.record.id,
      });
      expect(response.statusCode, response.body).toBe(400);
      expect((await call(f.learner, "GET", `${base}/${e.id}`)).json().evidence.status).toBe("submitted");
    }
    const e = await submit(f.learner);
    const [wrong] = await ctx.services.sql<
      { id: string }[]
    >`select id from training_records where user_id = ${f.lead.user.id}`;
    await ctx.services.sql`update training_records set opened_at = '2000-01-01' where id = ${f.record.id}`;
    const expired = await submit(f.learner, { completedOn: "2001-01-01", validUntil: "2002-01-01" });
    expect(
      (
        await call(f.lead, "POST", `${base}/${expired.id}/review`, {
          status: "approved",
          reason: "Expired",
          recordId: f.record.id,
        })
      ).json().error,
    ).toBe("evidence_too_old");
    await ctx.services.sql`update training_records set opened_at = now() where id = ${f.record.id}`;
    expect(
      (
        await call(f.lead, "POST", `${base}/${e.id}/review`, {
          status: "approved",
          reason: "Wrong",
          recordId: wrong!.id,
        })
      ).statusCode,
    ).toBe(409);
    await call(f.stranger, "POST", `/v1/courses/${f.course.id}/publish`);
    expect(
      (await call(f.learner, "PUT", `/v1/learning-objects/${f.lo.id}/progress`, { completed: true })).statusCode,
    ).toBe(200);
    expect(
      (
        await call(f.lead, "POST", `${base}/${e.id}/review`, {
          status: "approved",
          reason: "Closed",
          recordId: f.record.id,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await call(f.lead, "POST", `${base}/${e.id}/review`, {
          status: "rejected",
          reason: "Does not meet this requirement",
        })
      ).statusCode,
    ).toBe(200);
    expect((await call(f.lead, "POST", `${base}/${e.id}/credit`, { recordId: f.record.id })).statusCode).toBe(400);
  });

  it("serialises competing approvals and course completion so one round has one provenance", async () => {
    const f = await fixture(),
      a = await submit(f.learner),
      b = await submit(f.learner);
    const approvals = await Promise.all(
      [a, b].map((e) =>
        call(f.lead, "POST", `${base}/${e.id}/review`, {
          status: "approved",
          reason: "Validated",
          recordId: f.record.id,
        }),
      ),
    );
    expect(approvals.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const [r] = await ctx.services.sql<
      { evidenceId: string }[]
    >`select evidence_id from training_records where id = ${f.record.id}`;
    await call(f.learner, "PUT", `/v1/learning-objects/${f.lo.id}/progress`, { completed: true });
    expect(
      (
        await ctx.services.sql<
          { evidenceId: string }[]
        >`select evidence_id from training_records where id = ${f.record.id}`
      )[0]!.evidenceId,
    ).toBe(r!.evidenceId);
    expect(
      await ctx.services
        .sql`select id from external_training_events where evidence_id in ${ctx.services.sql([a.id, b.id])} and action = 'credited'`,
    ).toHaveLength(1);
  });

  it("exports proof metadata/history and erases encrypted files while retaining pseudonymised training rounds", async () => {
    const f = await fixture(),
      e = await submit(f.owner, { userId: f.learner.user.id, source: "Verified provider", recordId: f.record.id });
    const exported = (await call(f.learner, "GET", "/v1/me/export")).json();
    expect(exported.externalTrainings).toEqual([
      expect.objectContaining({ id: e.id, fileName: "proof.pdf", source: "Verified provider" }),
    ]);
    expect(exported.externalTrainingEvents).toHaveLength(2);
    expect(JSON.stringify(exported)).not.toContain("fileKey");
    const erased = await call(f.owner, "DELETE", `/v1/admin/users/${f.learner.user.id}`);
    expect(erased.statusCode, erased.body).toBe(200);
    expect(await ctx.services.store.get(proofKey(f.owner.user.tenantId, f.learner.user.id, e.id))).toBeNull();
    expect(await ctx.services.sql`select id from external_trainings where id = ${e.id}`).toHaveLength(0);
    expect(await ctx.services.sql`select id from external_training_events where evidence_id = ${e.id}`).toHaveLength(0);
    const [r] = await ctx.services
      .sql`select evidence_kind, evidence_id from training_records where id = ${f.record.id}`;
    expect(r).toMatchObject({ evidenceKind: "external", evidenceId: null });
  });
});

describe("historical evidence imports", () => {
  it("previews without writes, rejects the entire invalid batch and safely repeats concurrent imports", async () => {
    const f = await fixture();
    const row = {
      externalId: "legacy-1",
      email: f.learner.user.email,
      provider: "Legacy LMS",
      completedOn: "2020-01-31",
      requirementId: f.record.requirementId,
    };
    const payload = { source: "Migration 2026", rows: [row] };
    expect((await call(f.lead, "POST", base + "/import", payload)).statusCode).toBe(403);
    const preview = await call(f.owner, "POST", base + "/import", payload);
    expect(preview.statusCode, preview.body).toBe(200);
    expect(preview.json()).toMatchObject({ dryRun: true, applied: false, rows: [{ error: null, skipped: false }] });
    expect(
      await ctx.services.sql`select id from external_trainings where tenant_id = ${f.owner.user.tenantId}`,
    ).toHaveLength(0);
    const bad = await call(f.owner, "POST", base + "/import", {
      ...payload,
      dryRun: false,
      rows: [row, { ...row, externalId: "bad", email: "absent@example.test" }],
    });
    expect(bad.json().applied).toBe(false);
    expect(bad.json().rows[1].error).toBe("person_not_found");
    expect(
      await ctx.services.sql`select id from external_trainings where tenant_id = ${f.owner.user.tenantId}`,
    ).toHaveLength(0);
    const imports = await Promise.all(
      [1, 2].map(() => call(f.owner, "POST", base + "/import", { ...payload, dryRun: false })),
    );
    expect(imports.every((r) => r.statusCode === 200 && r.json().applied)).toBe(true);
    expect(imports.map((r) => r.json().rows[0].skipped).sort()).toEqual([false, true]);
    const conflict = await call(f.owner, "POST", base + "/import", {
      ...payload,
      dryRun: false,
      rows: [{ ...row, provider: "Changed" }],
    });
    expect(conflict.json()).toMatchObject({ applied: false, rows: [{ error: "import_conflict" }] });
    expect(
      await ctx.services.sql`select id from external_trainings where tenant_id = ${f.owner.user.tenantId}`,
    ).toHaveLength(1);
    expect(
      await ctx.services.sql`select id from training_records where user_id = ${f.learner.user.id} and status = 'open'`,
    ).toHaveLength(1);
    const [done] = await ctx.services.sql<
      { id: string; completedAt: Date; validUntil: Date }[]
    >`select id, completed_at, valid_until from training_records
      where user_id = ${f.learner.user.id} and status = 'completed'`;
    // The day of the completion and of the end of validity are the person's, in their organisation's zone here,
    // Europe/Paris (+01:00 in winter; ADR 0535, stage 2).
    expect(done!.completedAt.toISOString()).toBe("2020-01-30T23:00:00.000Z");
    expect(done!.validUntil.toISOString()).toBe("2021-01-31T22:59:59.999Z");
    const certificate = (await call(f.learner, "GET", `/v1/certificates/${done!.id}`)).json().certificate;
    expect(certificate.evidenceKind).toBe("import");
  });

  it("requires unambiguous same-tenant assignments and clamps monthly validity correctly", async () => {
    const f = await fixture(),
      other = await fixture();
    await ctx.services.sql`update training_requirements set recur_months = 1 where id = ${f.record.requirementId}`;
    const rows = [
      {
        externalId: "month-end",
        email: f.learner.user.email,
        provider: "Old LMS",
        completedOn: "2020-01-31",
        courseId: f.course.id,
      },
    ];
    const result = await call(f.owner, "POST", base + "/import", { source: "Legacy", rows, dryRun: false });
    expect(result.json().applied, result.body).toBe(true);
    const [done] = await ctx.services.sql<
      { validUntil: Date }[]
    >`select valid_until from training_records where user_id = ${f.learner.user.id} and status = 'completed'`;
    // 24:00 on 29 February in the person's zone, Europe/Paris.
    expect(done!.validUntil.toISOString()).toBe("2020-02-29T22:59:59.999Z");
    const wrong = await call(f.owner, "POST", base + "/import", {
      source: "Other",
      rows: [{ ...rows[0], courseId: other.course.id }],
    });
    expect(wrong.json().rows[0].error).toBe("assignment_not_found");
    const second = (await call(f.owner, "POST", "/v1/teams", { name: "Second" })).json().team;
    await call(f.owner, "POST", `/v1/teams/${second.id}/members`, { userIds: [f.learner.user.id] });
    await call(f.owner, "POST", `/v1/teams/${second.id}/requirements`, { courseId: f.course.id, kind: "mandatory" });
    const ambiguous = await call(f.owner, "POST", base + "/import", { source: "Other", rows });
    expect(ambiguous.json().rows[0].error).toBe("assignment_ambiguous");
    const specific = await call(f.owner, "POST", base + "/import", {
      source: "Other",
      rows: [{ ...rows[0], requirementId: f.record.requirementId }],
    });
    expect(specific.json().rows[0].error).toBeNull();
  });

  it("keeps the latest actual completion authoritative and lets the normal sweep renew externally fulfilled rounds", async () => {
    const f = await fixture();
    await submit(f.owner, { userId: f.learner.user.id, source: "Original", recordId: f.record.id });
    await call(f.owner, "POST", base + "/import", {
      source: "Older",
      dryRun: false,
      rows: [
        {
          externalId: "old",
          email: f.learner.user.email,
          provider: "Legacy",
          completedOn: "2000-01-01",
          requirementId: f.record.requirementId,
        },
      ],
    });
    // Imported later, even if its opening timestamp is later, does not supersede a recent completion.
    await ctx.services
      .sql`update training_records set opened_at = now() + interval '1 day' where user_id = ${f.learner.user.id} and evidence_kind = 'import'`;
    const report = (await call(f.owner, "POST", "/v1/reports/training/query", { kind: "compliance" })).json();
    expect(report.rows.find((r: { userId: string }) => r.userId === f.learner.user.id).state).toBe("done");
    const mine = (await call(f.learner, "GET", "/v1/me/trainings")).json();
    expect(mine.trainings[0].history[0].evidenceKind).toBe("external");
    await ctx.services
      .sql`update training_records set valid_until = now() - interval '1 day' where id = ${f.record.id}`;
    await withTenant(ctx.services.sql, { tenantId: f.owner.user.tenantId }, (tx) =>
      reconcile(tx, f.owner.user.tenantId),
    );
    const open = await ctx.services
      .sql`select id from training_records where user_id = ${f.learner.user.id} and status = 'open'`;
    expect(open).toHaveLength(1);
  });
});
