import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AuthResponse, OrganisationContractsView } from "@academy/contracts";
import { addUser, bearer, createTestApp, signup, type TestContext } from "./helpers.js";
import { withTenant } from "../src/db/client.js";
import { buildExport } from "../src/modules/organisation/export.js";
import { sweepExports } from "../src/modules/organisation/contract-duties.js";
import { unzipStored } from "../src/interop/zip.js";
import { OWN_ONLY } from "../src/compliance/privacy.js";

/**
 * Whose data an export holds (ADR 0276): the person's own export everything, an administrator's
 * export of a person and the organisation's export without the person's own spaces (ADR 0272, 0138),
 * the organisation's encrypted content readable, and files beyond the package one by one.
 */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});

const call = (u: AuthResponse, method: "GET" | "POST" | "PUT", url: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(u.token), ...(payload ? { payload } : {}) });
const quiet = { warn: () => undefined };

async function fixture() {
  const owner = await signup(ctx.app);
  const tenantId = owner.user.tenantId;
  const learner = await addUser(ctx.app, owner, "student");
  // The organisation shows staff the learning estimate (ADR 0328).
  expect(
    (await call(owner, "PUT", "/v1/admin/staff-estimate", { enabled: true, notForPerformanceEvaluation: true }))
      .statusCode,
  ).toBe(200);
  const colleague = await addUser(ctx.app, owner, "student");
  const sql = ctx.services.sql;
  const [skill] = await sql<
    { id: string }[]
  >`insert into skills (tenant_id, key, name) values (${tenantId}, 'k8s.networking', 'Networking') returning id`;
  // The learner's own estimate moved with AI-written practice (0.9137); staff see the estimate without it (0.4).
  await sql`insert into mastery (tenant_id, user_id, skill_id, p_mastery, evidence_count, staff_p_mastery, staff_evidence_count, stability)
    values (${tenantId}, ${learner.user.id}, ${skill!.id}, 0.9137, 3, 0.4, 1, 2.5)`;
  await sql`insert into mastery_evidence (tenant_id, user_id, skill_id, source, correct, p_before, p_after)
    values (${tenantId}, ${learner.user.id}, ${skill!.id}, 'quiz', true, 0.2, 0.4),
           (${tenantId}, ${learner.user.id}, ${skill!.id}, 'practice', true, 0.4, 0.9137)`;
  // A private message between two members.
  const [conv] = await sql<{ id: string }[]>`insert into conversations (tenant_id, kind, subject, created_by)
    values (${tenantId}, 'direct', 'Lunch?', ${learner.user.id}) returning id`;
  await sql`insert into conversation_members (conversation_id, tenant_id, user_id) values (${conv!.id}, ${tenantId}, ${learner.user.id}), (${conv!.id}, ${tenantId}, ${colleague.user.id})`;
  await sql`insert into messages (tenant_id, conversation_id, author_id, body) values (${tenantId}, ${conv!.id}, ${learner.user.id}, 'private-hello-7f3a')`;
  // External evidence with its file, the file's key stored encrypted (ADR 0120): the organisation's own.
  const fileKey = `${tenantId}/external-evidence/first-aid.pdf`;
  await ctx.services.store.put(fileKey, Buffer.from("%PDF-1.4 first aid certificate"));
  const sealed = await withTenant(sql, { tenantId }, (tx) =>
    ctx.services.keyring.encrypt(tx, tenantId, "external_trainings.file_key", fileKey),
  );
  await sql`insert into external_trainings (tenant_id, user_id, title, provider, completed_on, passed, status, kind, source, file_name, file_type, file_bytes, file_key, created_by)
    values (${tenantId}, ${learner.user.id}, 'First aid', 'Red Cross', '2026-10-01', true, 'submitted', 'external', 'upload', 'first-aid.pdf', 'application/pdf', 30, ${sealed}, ${learner.user.id})`;
  return { owner, learner, tenantId, fileKey };
}

/** Whether a number (or a number written as text) close to `value` stands anywhere in `doc`. */
function holdsValue(doc: unknown, value: number): boolean {
  if (typeof doc === "number") return Math.abs(doc - value) < 1e-4;
  if (typeof doc === "string") return /^-?\d+(\.\d+)?$/.test(doc) && Math.abs(Number(doc) - value) < 1e-4;
  if (Array.isArray(doc)) return doc.some((d) => holdsValue(d, value));
  if (doc && typeof doc === "object") return Object.values(doc).some((d) => holdsValue(d, value));
  return false;
}

describe("exports by whose data it is (ADR 0276)", () => {
  it("gives the person everything and the administrator only what the organisation may see", async () => {
    const f = await fixture();
    const own = (await call(f.learner, "GET", "/v1/me/export")).json();
    expect(own.learning.mastery[0]).toMatchObject({
      pMastery: expect.closeTo(0.9137, 3),
      staffPMastery: expect.closeTo(0.4),
    });
    expect(own.learning.masteryEvidence.map((e: { source: string }) => e.source).sort()).toEqual(["practice", "quiz"]);
    expect(JSON.stringify(own.inbox)).toContain("private-hello-7f3a");

    const res = await call(f.owner, "GET", `/v1/admin/users/${f.learner.user.id}/export`);
    expect(res.statusCode, res.body).toBe(200);
    const byAdmin = res.json();
    expect(byAdmin.learning.mastery).toEqual([
      { key: "k8s.networking", staffPMastery: expect.closeTo(0.4), staffEvidenceCount: 1 },
    ]);
    expect(byAdmin.learning.masteryEvidence).toEqual([expect.objectContaining({ source: "quiz", correct: true })]);
    expect(byAdmin.learning.masteryEvidence[0]).not.toHaveProperty("pAfter");
    expect(byAdmin.inbox).toBe(OWN_ONLY);
    expect(byAdmin.learning.notes).toBe(OWN_ONLY);
    expect(byAdmin.mentor.practiceSets).toBe(OWN_ONLY);
    expect(res.body).not.toContain("private-hello-7f3a");
    // The person's own estimate is in no field of the organisation's copy. Looked for as a value, not as
    // a piece of the text, which a time or another number could hold by chance.
    expect(holdsValue(byAdmin, 0.9137)).toBe(false);
    expect(holdsValue(own, 0.9137)).toBe(true);
  });

  it("leaves the people's own spaces out of the organisation's export and decrypts the organisation's content", async () => {
    const f = await fixture();
    expect((await call(f.owner, "POST", "/v1/admin/organisation/exports")).statusCode).toBe(200);
    await sweepExports(
      {
        sql: ctx.services.sql,
        mailer: ctx.services.mailer,
        config: ctx.config,
        store: ctx.services.store,
        keyring: ctx.services.keyring,
      },
      quiet,
    );
    const view = (await call(f.owner, "GET", "/v1/admin/organisation/contracts")).json<OrganisationContractsView>();
    const ready = view.exports[0]!;
    expect(ready).toMatchObject({ status: "ready", leftFiles: [] });
    const zip = await call(f.owner, "GET", `/v1/admin/organisation/exports/${ready.id}/download`);
    const files = unzipStored(zip.rawPayload);
    const names = [...files.keys()];
    // Private messages and the security tables are not in it.
    for (const t of ["messages", "conversations", "conversation_members", "passkeys", "auth_tokens", "tenant_keys"])
      expect(names).not.toContain(`tables/${t}.jsonl`);
    const whole = names.map((n) => files.get(n)!.toString()).join("\n");
    expect(whole).not.toContain("private-hello-7f3a");
    // The learner's own estimate is not exported; staff's is.
    const mastery = files
      .get("tables/mastery.jsonl")!
      .toString()
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(mastery).toHaveLength(1);
    expect(mastery[0]).toMatchObject({
      pMastery: "[not exported]",
      stability: "[not exported]",
      staffPMastery: expect.closeTo(0.4),
    });
    const evidence = files
      .get("tables/mastery_evidence.jsonl")!
      .toString()
      .trim()
      .split("\n")
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(evidence.map((e) => e.source)).toEqual(["quiz"]);
    expect(evidence[0]).toMatchObject({ pBefore: "[not exported]", pAfter: "[not exported]" });
    // The external evidence's file key comes decrypted, and the file itself is in the package.
    const training = JSON.parse(files.get("tables/external_trainings.jsonl")!.toString().trim()) as Record<
      string,
      unknown
    >;
    expect(training.fileKey).toBe(f.fileKey);
    expect(files.get(`files/${f.fileKey}`)?.toString()).toContain("first aid certificate");
    expect(files.get("README.txt")!.toString()).toContain("each person's own spaces");
  });

  it("lists files beyond the package and lets the organisation download each while the export lasts", async () => {
    const f = await fixture();
    const [job] = await ctx.services.sql<
      { id: string }[]
    >`insert into organisation_exports (tenant_id, requested_by) values (${f.tenantId}, ${f.owner.user.id}) returning id`;
    // A package of 10 bytes: the evidence's file does not fit.
    const built = await buildExport(
      { sql: ctx.services.sql, store: ctx.services.store, keyring: ctx.services.keyring },
      f.tenantId,
      job!.id,
      10,
    );
    expect(built.leftFiles).toEqual([{ key: f.fileKey, bytes: expect.any(Number) }]);
    expect(built.filesIncluded).toBe(0);
    await ctx.services
      .sql`update organisation_exports set status = 'ready', object_key = ${built.key}, files_left = ${built.filesLeft},
      left_files = ${ctx.services.sql.json(built.leftFiles)}, expires_at = now() + interval '1 day' where id = ${job!.id}`;
    const view = (await call(f.owner, "GET", "/v1/admin/organisation/contracts")).json<OrganisationContractsView>();
    expect(view.exports.find((e) => e.id === job!.id)?.leftFiles).toEqual(built.leftFiles);
    const url = (key: string) => `/v1/admin/organisation/exports/${job!.id}/files?key=${encodeURIComponent(key)}`;
    const file = await call(f.owner, "GET", url(f.fileKey));
    expect(file.statusCode, file.body).toBe(200);
    expect(file.body).toContain("first aid certificate");
    // Only files the export listed, only for its global administrators.
    expect((await call(f.owner, "GET", url(`${f.tenantId}/other.pdf`))).statusCode).toBe(404);
    const admin = await addUser(ctx.app, f.owner, "org_admin");
    expect((await call(admin, "GET", url(f.fileKey))).statusCode).toBe(403);
    const [logged] = await ctx.services
      .sql`select details from audit_log where tenant_id = ${f.tenantId} and action = 'organisation.export_file_downloaded'`;
    expect(logged?.details).toMatchObject({ key: f.fileKey });
    await ctx.services
      .sql`update organisation_exports set expires_at = now() - interval '1 minute' where id = ${job!.id}`;
    expect((await call(f.owner, "GET", url(f.fileKey))).statusCode).toBe(404);
  });
});
