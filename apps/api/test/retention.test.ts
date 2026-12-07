import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  defaultRetention,
  type AuthResponse,
  type RetentionConfig,
  type RetentionPreview,
  type RetentionState,
} from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { cleanupRetentionFiles, runRetention, validCleanupKey } from "../src/retention/engine.js";
import { withTenant } from "../src/db/client.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const base = "/v1/admin/retention";
const call = (who: AuthResponse, method: "GET" | "POST" | "PUT", suffix = "", payload?: object) =>
  ctx.app.inject({ method, url: base + suffix, headers: bearer(who.token), ...(payload ? { payload } : {}) });
const config = (days: Partial<RetentionConfig["days"]>, enabled = true): RetentionConfig => ({
  enabled,
  days: { ...defaultRetention.days, ...days },
});
async function state(owner: AuthResponse) {
  const res = await call(owner, "GET");
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as RetentionState;
}
async function preview(owner: AuthResponse, value: RetentionConfig) {
  const current = await state(owner);
  const res = await call(owner, "POST", "/preview", { config: value, expectedRevision: current.revision });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as RetentionPreview;
}
async function enable(owner: AuthResponse, value: RetentionConfig) {
  const p = await preview(owner, value);
  const res = await call(owner, "PUT", "", {
    config: value,
    expectedRevision: p.revision,
    previewId: p.id,
    confirm: true,
  });
  expect(res.statusCode, res.body).toBe(200);
}
async function fixture() {
  const owner = await signup(ctx.app),
    learner = await addUser(ctx.app, owner, "student");
  const course = await draftCourse(ctx.app, owner.token);
  await ctx.app.inject({
    method: "POST",
    url: `/v1/courses/${course.course.id}/publish`,
    headers: bearer(owner.token),
  });
  return { owner, learner, tenantId: owner.user.tenantId, ...course };
}
async function expiredProof(owner: AuthResponse, person: AuthResponse, validUntil: string | null = "2020-12-31") {
  const res = await ctx.app.inject({
    method: "POST",
    url: "/v1/external-trainings",
    headers: bearer(owner.token),
    payload: {
      title: "External certificate",
      provider: "Example",
      userId: person.user.id,
      source: "retention-test",
      completedOn: "2020-01-01",
      validUntil,
      passed: true,
      file: {
        name: "certificate.pdf",
        contentBase64: Buffer.from("%PDF-1.4\nExample certificate\n%%EOF").toString("base64"),
      },
    },
  });
  expect(res.statusCode, res.body).toBe(201);
  const id = res.json().evidence.id as string;
  await ctx.services.sql`update external_trainings set created_at = now() - interval '3 years' where id = ${id}`;
  return { id, key: `external-evidence/${owner.user.tenantId}/${person.user.id}/${id}` };
}
async function recording(f: Awaited<ReturnType<typeof fixture>>) {
  const [video] = await ctx.services.sql<
    { id: string }[]
  >`insert into video_assets(tenant_id, status, original_filename, content_type, size_bytes, created_by, created_at)
    values (${f.tenantId}, 'ready', 'recording.mp4', 'video/mp4', 10, ${f.owner.user.id}, now() - interval '3 years') returning id`;
  const [session] = await ctx.services.sql<
    { id: string }[]
  >`insert into live_sessions(tenant_id, title, status, scheduled_start, ended_at, host_id, recording_video_asset_id)
    values (${f.tenantId}, 'Old session', 'ended', now() - interval '3 years', now() - interval '2 years', ${f.owner.user.id}, ${video!.id}) returning id`;
  return { videoId: video!.id, sessionId: session!.id, key: `videos/${f.tenantId}/${video!.id}` };
}

describe("retention policies", () => {
  it("starts disabled and requires an exact, current, actor-bound preview before enabling", async () => {
    const f = await fixture();
    expect((await state(f.owner)).config).toEqual(defaultRetention);
    expect(await runRetention(ctx.services.sql, f.tenantId, { manual: true, actorId: f.owner.user.id })).toBeNull();
    const rules = config({
      records: 365,
      attemptContents: 90,
      recordings: 365,
      chat: 90,
      externalEvidence: 365,
      usageLogs: 90,
    });
    const p = await preview(f.owner, rules);
    const altered = await call(f.owner, "PUT", "", {
      config: config({ chat: 1 }),
      expectedRevision: p.revision,
      previewId: p.id,
      confirm: true,
    });
    expect(altered.statusCode).toBe(409);
    const secondAdmin = await addUser(ctx.app, f.owner, "org_admin");
    expect(
      (
        await call(secondAdmin, "PUT", "", {
          config: rules,
          expectedRevision: p.revision,
          previewId: p.id,
          confirm: true,
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (await call(f.owner, "PUT", "", { config: rules, expectedRevision: p.revision, previewId: p.id, confirm: true }))
        .statusCode,
    ).toBe(200);
    expect(
      (await call(f.owner, "PUT", "", { config: rules, expectedRevision: p.revision, previewId: p.id, confirm: true }))
        .statusCode,
    ).toBe(409);
    const newer = await preview(f.owner, rules);
    await ctx.services
      .sql`update retention_previews set expires_at = now() - interval '1 second' where id = ${newer.id}`;
    expect(
      (
        await call(f.owner, "PUT", "", {
          config: rules,
          expectedRevision: newer.revision,
          previewId: newer.id,
          confirm: true,
        })
      ).statusCode,
    ).toBe(409);
  });

  it("preserves current and latest evidence while removing superseded expired rounds", async () => {
    const f = await fixture();
    const team = (
      await ctx.app.inject({
        method: "POST",
        url: "/v1/teams",
        headers: bearer(f.owner.token),
        payload: { name: "Team" },
      })
    ).json().team;
    await ctx.app.inject({
      method: "POST",
      url: `/v1/teams/${team.id}/members`,
      headers: bearer(f.owner.token),
      payload: { userIds: [f.learner.user.id] },
    });
    await ctx.app.inject({
      method: "POST",
      url: `/v1/teams/${team.id}/requirements`,
      headers: bearer(f.owner.token),
      payload: { courseId: f.course.id, kind: "mandatory" },
    });
    const [old] = await ctx.services.sql<
      { id: string; requirementId: string }[]
    >`update training_records set status = 'completed',
      completed_at = now() - interval '3 years', valid_until = now() - interval '2 years'
      where user_id = ${f.learner.user.id} returning id, requirement_id`;
    const [latest] = await ctx.services.sql<
      { id: string }[]
    >`insert into training_records(tenant_id, requirement_id, user_id, status, due_at, completed_at)
      values (${f.tenantId}, ${old!.requirementId}, ${f.learner.user.id}, 'completed', now() - interval '1 year', now() - interval '1 year') returning id`;
    const [valid] = await ctx.services.sql<
      { id: string }[]
    >`insert into training_records(tenant_id, requirement_id, user_id, status, due_at, completed_at, valid_until)
      values (${f.tenantId}, ${old!.requirementId}, ${f.learner.user.id}, 'completed', now() - interval '4 years', now() - interval '4 years', now() + interval '1 year') returning id`;
    const rules = config({ records: 30 });
    expect((await preview(f.owner, rules)).categories.find((c) => c.category === "records")).toMatchObject({
      eligible: 1,
      protected: 2,
    });
    await enable(f.owner, rules);
    expect((await call(f.owner, "POST", "/run", { confirm: true })).json().counts.records).toBe(1);
    const remaining = await ctx.services.sql<
      { id: string }[]
    >`select id from training_records where user_id = ${f.learner.user.id}`;
    expect(remaining.map((x) => x.id).sort()).toEqual([latest!.id, valid!.id].sort());
  });

  it("purges quiz payloads without resetting scores or attempt limits and keeps active sessions", async () => {
    const f = await fixture();
    const question = {
      id: "q",
      prompt: "Ready?",
      options: [
        { id: "yes", text: "Yes" },
        { id: "no", text: "No" },
      ],
      correctOptionIds: ["yes"],
      explanation: "",
    };
    const created = await ctx.app.inject({
      method: "POST",
      url: `/v1/modules/${f.module.id}/learning-objects`,
      headers: bearer(f.owner.token),
      payload: { type: "quiz", title: "Exam", content: { questions: [question], maxAttempts: 1 } },
    });
    expect(created.statusCode, created.body).toBe(201);
    const quizId = created.json().learningObject.id;
    const [attempt] = await ctx.services.sql<
      { id: string }[]
    >`insert into quiz_attempts(tenant_id, user_id, learning_object_id, kind, answers, score, passed, created_at)
      values (${f.tenantId}, ${f.learner.user.id}, ${quizId}, 'quiz', '{"q":["no"]}', 0, false, now() - interval '1 year') returning id`;
    const [expired] = await ctx.services.sql<
      { id: string }[]
    >`insert into quiz_sessions(tenant_id, user_id, learning_object_id, started_at, deadline_at, questions, state)
      values (${f.tenantId}, ${f.learner.user.id}, ${quizId}, now() - interval '1 year', now() - interval '1 year', ${ctx.services.sql.json([question])}, 'expired') returning id`;
    const [active] = await ctx.services.sql<
      { id: string }[]
    >`insert into quiz_sessions(tenant_id, user_id, learning_object_id, started_at, questions)
      values (${f.tenantId}, ${f.learner.user.id}, ${quizId}, now() - interval '1 year', ${ctx.services.sql.json([question])}) returning id`;
    await enable(f.owner, config({ attemptContents: 30 }));
    expect((await call(f.owner, "POST", "/run", { confirm: true })).json().counts.attemptContents).toBe(2);
    const [after] = await ctx.services
      .sql`select answers, score, passed, content_purged_at from quiz_attempts where id = ${attempt!.id}`;
    expect(after).toMatchObject({ answers: {}, passed: false });
    expect(Number(after!.score)).toBe(0);
    expect(after!.contentPurgedAt).toBeInstanceOf(Date);
    expect(
      (await ctx.services.sql`select questions from quiz_sessions where id = ${expired!.id}`)[0]!.questions,
    ).toEqual([]);
    expect(
      (await ctx.services.sql`select content_purged_at from quiz_sessions where id = ${active!.id}`)[0]!
        .contentPurgedAt,
    ).toBeNull();
    // The purged attempt still counts: this quiz (answered without a start) has no attempt left (ADR 0564).
    const again = await ctx.app.inject({
      method: "POST",
      url: `/v1/learning-objects/${quizId}/attempts`,
      headers: bearer(f.learner.token),
      payload: { answers: { [question.id]: ["yes"] } },
    });
    expect(again.json().error, again.body).toBe("quiz_no_attempts_left");
  });

  it("holds cleanup, invalidates earlier previews, and retries physical deletion without losing the queued file", async () => {
    const f = await fixture();
    const proof = await expiredProof(f.owner, f.learner);
    const permanent = await expiredProof(f.owner, f.learner, null);
    const rules = config({ externalEvidence: 30 });
    const beforeHold = await preview(f.owner, rules);
    const hold = await call(f.owner, "POST", "/holds", { category: "externalEvidence", reason: "Case reference" });
    const holdId = hold.json().id;
    expect(
      (
        await call(f.owner, "PUT", "", {
          config: rules,
          expectedRevision: beforeHold.revision,
          previewId: beforeHold.id,
          confirm: true,
        })
      ).statusCode,
    ).toBe(409);
    const held = await preview(f.owner, rules);
    expect(held.categories.find((x) => x.category === "externalEvidence")).toMatchObject({
      eligible: 0,
      protected: 2,
      held: true,
    });
    await enable(f.owner, rules);
    expect((await call(f.owner, "POST", "/run", { confirm: true })).json().counts.externalEvidence).toBe(0);
    await call(f.owner, "POST", `/holds/${holdId}/release`, { confirm: true });
    const counts = await runRetention(ctx.services.sql, f.tenantId, { manual: true, actorId: f.owner.user.id });
    expect(counts!.externalEvidence).toBe(1);
    expect(await ctx.services.sql`select id from external_trainings where id = ${permanent.id}`).toHaveLength(1);
    expect(await ctx.services.store.size(proof.key)).toBeGreaterThan(0);
    const queuedHold = await call(f.owner, "POST", "/holds", { category: null, reason: "Preserve queued files" });
    expect(await cleanupRetentionFiles(ctx.services.sql, ctx.services.store, f.tenantId)).toBe(0);
    expect(await ctx.services.store.size(proof.key)).toBeGreaterThan(0);
    await call(f.owner, "POST", `/holds/${queuedHold.json().id}/release`, { confirm: true });
    const failing = vi
      .spyOn(ctx.services.store, "deletePrefix")
      .mockRejectedValueOnce(new Error("temporary storage failure"));
    try {
      expect(await cleanupRetentionFiles(ctx.services.sql, ctx.services.store, f.tenantId)).toBe(0);
    } finally {
      failing.mockRestore();
    }
    expect((await state(f.owner)).pendingFiles).toBe(1);
    await ctx.services.sql`update retention_file_cleanup set retry_at = now() where tenant_id = ${f.tenantId}`;
    await call(f.owner, "POST", "/pause");
    expect(await cleanupRetentionFiles(ctx.services.sql, ctx.services.store, f.tenantId)).toBe(0);
    await enable(f.owner, rules);
    expect(await cleanupRetentionFiles(ctx.services.sql, ctx.services.store, f.tenantId)).toBe(1);
    expect(await ctx.services.store.size(proof.key)).toBeNull();
    expect((await state(f.owner)).pendingFiles).toBe(0);
  });

  it("preserves course-version recordings and removes only an unused recording and its files", async () => {
    const f = await fixture(),
      unused = await recording(f),
      historical = await recording(f);
    await ctx.services.store.put(unused.key + "/source.mp4", Buffer.from("video"));
    await ctx.services.sql`insert into course_versions(tenant_id, course_id, number, snapshot, content_hash)
      values (${f.tenantId}, ${f.course.id}, 99, ${ctx.services.sql.json({ videoAssetId: historical.videoId })}, 'historical-retention-test')`;
    const rules = config({ recordings: 30 });
    expect((await preview(f.owner, rules)).categories.find((x) => x.category === "recordings")).toMatchObject({
      eligible: 1,
      protected: 1,
    });
    await enable(f.owner, rules);
    const result = await call(f.owner, "POST", "/run", { confirm: true });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().counts.recordings).toBe(1);
    expect(await ctx.services.store.size(unused.key + "/source.mp4")).toBeNull();
    expect(await ctx.services.sql`select id from video_assets where id = ${historical.videoId}`).toHaveLength(1);
    expect(validCleanupKey(f.tenantId, "recordings", "videos/" + f.tenantId + "/../other")).toBe(false);
    expect(
      validCleanupKey(
        f.tenantId,
        "externalEvidence",
        `external-evidence/${randomUUID()}/${f.learner.user.id}/${randomUUID()}`,
      ),
    ).toBe(false);
  });

  it("cleans inactive chat and old usage logs while protecting recent activity and the audit chain", async () => {
    const f = await fixture(),
      oldSession = await recording(f);
    await ctx.services.sql`insert into live_chat_messages(tenant_id, session_id, user_id, text, created_at)
      values (${f.tenantId}, ${oldSession.sessionId}, ${f.learner.user.id}, 'Old chat', now() - interval '1 year')`;
    // The companion's conversations are the person's: the organisation's rule never reaches them (ADR 0138).
    const asLearner = { tenantId: f.tenantId, userId: f.learner.user.id };
    const [companion] = await withTenant(
      ctx.services.sql,
      asLearner,
      (tx) => tx<{ id: string }[]>`insert into mentor_conversations(tenant_id, user_id, created_at)
      values (${f.tenantId}, ${f.learner.user.id}, now() - interval '1 year') returning id`,
    );
    await ctx.services.sql`insert into ai_usage(tenant_id, user_id, feature, provider, model, created_at)
      values (${f.tenantId}, ${f.learner.user.id}, 'test', 'test', 'test', now() - interval '1 year')`;
    await ctx.services.sql`insert into xapi_statements(id, tenant_id, user_id, verb, object_id, statement, stored_at)
      values (${randomUUID()}, ${f.tenantId}, ${f.learner.user.id}, 'completed', 'test', '{}', now() - interval '1 year')`;
    // The organisation's own AI outages go with its AI records, counted from a minute's last failure (ADR 0551).
    const outageLinks = JSON.stringify([
      { modelId: randomUUID(), connectionId: randomUUID(), vendor: "mistral", model: "m-x", code: "no_credit" },
    ]);
    await ctx.services
      .sql`insert into ai_org_outages(tenant_id, minute, kind, purpose, chain_key, links, first_at, last_at)
      values (${f.tenantId}, date_trunc('minute', now() - interval '1 year'), 'json', 'chat.default', md5('old'),
              ${outageLinks}::text::jsonb, now() - interval '1 year', now() - interval '1 year'),
             (${f.tenantId}, date_trunc('minute', now() - interval '1 day'), 'json', 'chat.default', md5('new'),
              ${outageLinks}::text::jsonb, now() - interval '1 day', now() - interval '1 day')`;
    const auditBefore = await ctx.services.sql`select id from audit_log where tenant_id = ${f.tenantId}`;
    await enable(f.owner, config({ chat: 30, usageLogs: 32 }));
    const result = await call(f.owner, "POST", "/run", { confirm: true });
    expect(result.statusCode, result.body).toBe(200);
    expect(result.json().counts).toMatchObject({ chat: 1, usageLogs: 3 });
    expect(
      (
        await ctx.services.sql<
          { chainKey: string }[]
        >`select chain_key from ai_org_outages where tenant_id = ${f.tenantId}`
      ).map((r) => r.chainKey),
    ).toEqual([(await ctx.services.sql<{ k: string }[]>`select md5('new') as k`)[0]!.k]);
    expect(
      await withTenant(
        ctx.services.sql,
        asLearner,
        (tx) => tx`select id from mentor_conversations where id = ${companion!.id}`,
      ),
    ).toHaveLength(1);
    expect(
      (await ctx.services.sql`select id from audit_log where tenant_id = ${f.tenantId}`).length,
    ).toBeGreaterThanOrEqual(auditBefore.length);
  });

  it("lets the detailed package logs of finished registrations expire and keeps registrations and open ones (ADR 0077)", async () => {
    const f = await fixture();
    const [version] = await ctx.services.sql<
      { id: string }[]
    >`select id from course_versions where course_id = ${f.course.id} order by number desc limit 1`;
    const packageId = randomUUID();
    await ctx.services.sql`insert into learning_packages(id, tenant_id, learning_object_id, manifest, file_count, bytes)
      values (${packageId}, ${f.tenantId}, ${f.lo.id}, '{}', 0, 0)`;
    const registration = async (completed: boolean, terminated: boolean, ago: string) => {
      const [r] = await ctx.services.sql<
        { id: string }[]
      >`insert into package_registrations(tenant_id, user_id, package_id, course_version_id, completed_at, created_at)
        values (${f.tenantId}, ${f.learner.user.id}, ${packageId}, ${version!.id}, ${completed ? new Date(Date.now() - 300 * 86400_000) : null}, now() - ${ago}::interval) returning id`;
      const [s] = await ctx.services.sql<
        { id: string }[]
      >`insert into package_sessions(tenant_id, registration_id, unit_id, terminated_at, created_at)
        values (${f.tenantId}, ${r!.id}, 'u1', ${terminated ? new Date(Date.now() - 300 * 86400_000) : null}, now() - ${ago}::interval) returning id`;
      await ctx.services
        .sql`insert into package_statements(id, tenant_id, session_id, statement, stored) values (${randomUUID()}, ${f.tenantId}, ${s!.id}, '{}', now() - interval '1 year')`;
      await ctx.services
        .sql`insert into package_states(tenant_id, registration_id, unit_id, state_id, body, content_type, etag, updated_at)
        values (${f.tenantId}, ${r!.id}, 'u1', 'resume', ${Buffer.from("{}")}, 'application/json', 'e1', now() - interval '1 year')`;
      return r!.id;
    };
    const done = await registration(true, true, "400 days");
    const open = await registration(false, false, "380 days");
    await enable(f.owner, config({ usageLogs: 32 }));
    const result = await call(f.owner, "POST", "/run", { confirm: true });
    expect(result.statusCode, result.body).toBe(200);
    const logs = async (id: string) => ({
      statements: (
        await ctx.services
          .sql`select 1 from package_statements s join package_sessions ps on ps.id = s.session_id where ps.registration_id = ${id}`
      ).length,
      states: (await ctx.services.sql`select 1 from package_states where registration_id = ${id}`).length,
      registration: (await ctx.services.sql`select 1 from package_registrations where id = ${id}`).length,
    });
    expect(await logs(done)).toEqual({ statements: 0, states: 0, registration: 1 });
    expect(await logs(open)).toEqual({ statements: 1, states: 1, registration: 1 });
  });

  it("isolates tenants and denies stale administrator permissions", async () => {
    const f = await fixture(),
      other = await signup(ctx.app);
    expect((await call(f.learner, "GET")).statusCode).toBe(403);
    const p = await preview(f.owner, config({ chat: 30 }));
    expect(
      await withTenant(
        ctx.services.sql,
        { tenantId: other.user.tenantId },
        (tx) => tx`select id from retention_previews where id = ${p.id}`,
      ),
    ).toHaveLength(0);
    const hold = (await call(f.owner, "POST", "/holds", { category: null, reason: "All categories" })).json();
    expect((await call(other, "POST", `/holds/${hold.id}/release`, { confirm: true })).statusCode).toBe(404);
    await addUser(ctx.app, f.owner, "global_admin"); // The organisation must keep a global administrator.
    await ctx.services.sql`update users set roles = array['student'] where id = ${f.owner.user.id}`;
    expect((await call(f.owner, "GET")).statusCode).toBe(403);
    expect((await call(f.owner, "POST", "/run", { confirm: true })).statusCode).toBe(403);
  });

  it("serialises concurrent cleanup and records each bounded batch without duplicate file jobs", async () => {
    const f = await fixture();
    await expiredProof(f.owner, f.learner);
    await enable(f.owner, config({ externalEvidence: 30 }));
    const results = await Promise.all([
      runRetention(ctx.services.sql, f.tenantId, { manual: true, actorId: f.owner.user.id }),
      runRetention(ctx.services.sql, f.tenantId, { manual: true, actorId: f.owner.user.id }),
    ]);
    expect(results.map((r) => r!.externalEvidence).sort()).toEqual([0, 1]);
    expect((await state(f.owner)).pendingFiles).toBe(1);
    expect(await runRetention(ctx.services.sql, f.tenantId)).toBeNull(); // Today is already recorded.
  });
});
