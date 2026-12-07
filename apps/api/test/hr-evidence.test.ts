import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { HrEvidenceView } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { withTenant } from "../src/db/client.js";
import { BadgeIssuer } from "../src/interop/badges.js";
import { sendHrEvidence } from "../src/hr/evidence.js";
import { F_HR_CREDENTIALS } from "../src/hr/sync.js";
import { localDay } from "../src/time/calendar.js";
import { platformTimeZone } from "../src/time/platform-zone.js";

let ctx: TestContext;
const servers: Server[] = [];
beforeAll(async () => {
  ctx = await createTestApp();
  // sendHrEvidence goes through every HR connection of the database, and the worker's database holds those
  // of the files before this one (their HR systems long gone): switched off, so the rounds count only this
  // file's connections (ADR 0360).
  await ctx.services.sql`update hr_connections set enabled = false where enabled`;
});
afterAll(async () => {
  for (const s of servers) await new Promise((resolve) => s.close(resolve));
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
interface Seen {
  method: string;
  path: string;
  type: string;
  body: string;
}
async function fake(handler: (req: IncomingMessage, url: URL, body: string) => { status?: number; json: unknown }) {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1");
      const url = new URL(req.url!, "http://x");
      seen.push({
        method: req.method!,
        path: url.pathname + url.search,
        type: String(req.headers["content-type"] ?? ""),
        body,
      });
      const out = handler(req, url, body);
      res.writeHead(out.status ?? 200, { "content-type": "application/json" });
      res.end(JSON.stringify(out.json));
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
}
const quiet = { error() {} };
const send = () =>
  sendHrEvidence(
    {
      sql: ctx.services.sql,
      keyring: ctx.services.keyring,
      config: loadConfig(),
      issuer: new BadgeIssuer(ctx.services.kms, "https://api.academy.test"),
    },
    quiet,
  );
// fixed clock: compared as the day before or after a call, never alone; the organisation's day, in its zone, which
// is the platform zone for an organisation made here (ADR 0535, stage 2): never the UTC day
const today = () => localDay(platformTimeZone(), new Date());
/**
 * The day (UTC) a learner's latest training was completed, as stored: what the HR system is sent.
 * Not today(): a test running over midnight would compare with the next day (ADR 0518).
 */
const completedDay = async (userId: string) =>
  (
    await ctx.services.sql<{ completedAt: Date }[]>`select completed_at from training_records
      where user_id = ${userId} and status = 'completed' order by completed_at desc limit 1`
  )[0]!.completedAt
    .toISOString()
    .slice(0, 10);

/** An organisation with an HR connection already confirmed, and a learner the HR system knows as `E-1`. */
async function organisation(kind: string, base: string, creds: object, extra: { database?: string } = {}) {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const tenantId = owner.user.tenantId;
  await withTenant(ctx.services.sql, { tenantId }, async (tx) => {
    const sealed = JSON.stringify(await ctx.services.keyring.sealJson(tx, tenantId, F_HR_CREDENTIALS, creds));
    const [c] = await tx<
      { id: string }[]
    >`insert into hr_connections (tenant_id, kind, credentials, credentials_hint, base_url, database, confirmed_at)
      values (${tenantId}, ${kind}, ${sealed}, 'test', ${base}, ${extra.database ?? null}, now()) returning id`;
    await tx`insert into hr_person_links (tenant_id, connection_id, external_id, user_id) values (${tenantId}, ${c!.id}, 'E-1', ${learner.user.id})`;
  });
  return { owner, learner };
}
/** The learner completes a required course; the round is the evidence. */
async function complete(
  owner: Awaited<ReturnType<typeof signup>>,
  learner: { user: { id: string }; token: string },
  title = "Erste Hilfe",
) {
  const { course, lo } = await draftCourse(ctx.app, owner.token, title);
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  const team = (await call("POST", "/v1/teams", owner.token, { name: `Team ${title}` })).json().team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
  await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, {
    courseId: course.id,
    kind: "mandatory",
    recurMonths: 24,
  });
  await call("PUT", `/v1/learning-objects/${lo.id}/progress`, learner.token, { completed: true });
  const [record] = await ctx.services.sql<
    { id: string; validUntil: Date }[]
  >`select id, valid_until from training_records
    where user_id = ${learner.user.id} and status = 'completed' order by completed_at desc limit 1`;
  return { course, record: record! };
}
const view = async (token: string) =>
  (await call("GET", "/v1/admin/hr/evidence", token)).json().evidence as HrEvidenceView;

describe("evidence back to the HR system (ADR 0074)", () => {
  it("HiBob: one entry in the chosen custom table, once; failures are tried again, then kept for a retry", async () => {
    let fail = false;
    const bob = await fake((_req, url) => {
      if (url.pathname === "/v1/people/custom-tables/metadata")
        return {
          json: [
            {
              id: "T1",
              name: "Trainings",
              columns: [
                { id: "c1", name: "Course" },
                { id: "c2", name: "Completed" },
                { id: "c3", name: "Valid until" },
              ],
            },
          ],
        };
      if (url.pathname.startsWith("/v1/people/custom-tables/"))
        return fail ? { status: 503, json: { error: "unavailable" } } : { json: {} };
      return { status: 404, json: {} };
    });
    const { owner, learner } = await organisation("hibob", bob.base, { clientId: "svc", clientSecret: "token" });
    const { record } = await complete(owner, learner);
    expect((await view(owner.token)).supported).toBe(true);
    const targets = (await call("GET", "/v1/admin/hr/evidence/targets", owner.token)).json().targets;
    expect(targets.tables[0].columns.map((c: { id: string }) => c.id)).toEqual(["c1", "c2", "c3"]);
    expect(
      (
        await call("PUT", "/v1/admin/hr/evidence", owner.token, {
          enabled: true,
          hibobTableId: "T1",
          hibobColumns: { course: "c1", completedAt: "nope" },
        })
      ).json().error,
    ).toBe("hr_evidence_target_unknown");
    const savedFrom = today();
    const saved = await call("PUT", "/v1/admin/hr/evidence", owner.token, {
      enabled: true,
      hibobTableId: "T1",
      hibobColumns: { course: "c1", completedAt: "c2", validUntil: "c3" },
    });
    expect(saved.statusCode, saved.body).toBe(200);
    // The day it was switched on: the one before the call or, over midnight, the one after.
    expect([savedFrom, today()]).toContain(saved.json().evidence.settings.since);

    expect(await send()).toBe(1);
    const posted = bob.seen.filter((s) => s.method === "POST");
    expect(posted.map((s) => s.path)).toEqual(["/v1/people/custom-tables/E-1/T1"]);
    expect(JSON.parse(posted[0]!.body)).toEqual({
      values: [
        {
          c1: "Erste Hilfe",
          c2: await completedDay(learner.user.id),
          // fixed clock: dates the test read back from the database
          c3: record.validUntil.toISOString().slice(0, 10),
        },
      ],
    });
    expect(await send()).toBe(0);
    expect(bob.seen.filter((s) => s.method === "POST")).toHaveLength(1);
    expect((await view(owner.token)).counts).toEqual({ pending: 0, sent: 1, failed: 0 });

    // A second round while Bob is down: kept with Bob's answer, failed after the last try, sent after a retry.
    fail = true;
    const second = await complete(owner, learner, "Brandschutz");
    expect(await send()).toBe(0);
    let item = (await view(owner.token)).items.find((i) => i.recordId === second.record.id)!;
    expect(item).toMatchObject({ status: "pending", attempts: 1 });
    expect(item.error).toBeTruthy();
    await ctx.services
      .sql`update hr_evidence set attempts = 4, next_attempt_at = now() - interval '1 minute' where record_id = ${second.record.id}`;
    await send();
    item = (await view(owner.token)).items.find((i) => i.recordId === second.record.id)!;
    expect(item.status).toBe("failed");
    fail = false;
    expect((await call("POST", `/v1/admin/hr/evidence/${second.record.id}/retry`, owner.token)).statusCode).toBe(200);
    expect(await send()).toBe(1);
    expect((await view(owner.token)).counts).toEqual({ pending: 0, sent: 2, failed: 0 });
  });

  it("Personio: the certificate as a PDF document of the chosen category", async () => {
    const personio = await fake((_req, url) => {
      if (url.pathname === "/v2/auth/token") return { json: { access_token: "p-token", expires_in: 3600 } };
      if (url.pathname === "/v1/company/document-categories")
        return {
          json: { success: true, data: [{ type: "DocumentCategory", attributes: { id: 42, name: "Zertifikate" } }] },
        };
      if (url.pathname === "/v1/company/documents") return { status: 201, json: { success: true, data: { id: 9001 } } };
      return { status: 404, json: {} };
    });
    const { owner, learner } = await organisation("personio", personio.base, {
      clientId: "id",
      clientSecret: "secret",
    });
    await complete(owner, learner);
    expect(
      (await call("PUT", "/v1/admin/hr/evidence", owner.token, { enabled: true, pdf: false, personioCategoryId: "42" }))
        .statusCode,
    ).toBe(400);
    expect(
      (await call("PUT", "/v1/admin/hr/evidence", owner.token, { enabled: true, personioCategoryId: "7" })).json()
        .error,
    ).toBe("hr_evidence_target_unknown");
    expect(
      (await call("PUT", "/v1/admin/hr/evidence", owner.token, { enabled: true, personioCategoryId: "42" })).statusCode,
    ).toBe(200);
    expect(await send()).toBe(1);
    const upload = personio.seen.find((s) => s.path === "/v1/company/documents")!;
    expect(upload.type).toContain("multipart/form-data");
    expect(upload.body).toContain('name="employee_id"\r\n\r\nE-1');
    expect(upload.body).toContain('name="category_id"\r\n\r\n42');
    expect(upload.body).toContain("%PDF-");
  });

  it("Factorial: the course as a training, the membership's completion day; Odoo and Frappe HRMS: résumé line, comment and attachments", async () => {
    const factorial = await fake((_req, url, body) => {
      const p = url.pathname.replace(/^\/api\/[0-9-]+\/resources\//, "");
      if (p === "trainings/trainings") return { json: { id: 77 } };
      if (p === "trainings/training_memberships")
        return { json: { data: factorialMembers, meta: { has_next_page: false } } };
      if (p === "trainings/training_memberships/bulk_create") {
        factorialMembers.push({ id: 5, employee_id: JSON.parse(body).employee_ids[0], training_id: 77 });
        return { json: {} };
      }
      if (p.startsWith("trainings/training_memberships/")) return { json: { id: 5 } };
      return { status: 404, json: {} };
    });
    const factorialMembers: { id: number; employee_id: string; training_id: number }[] = [];
    const f = await organisation("factorial", factorial.base, { clientId: "", clientSecret: "key" });
    await complete(f.owner, f.learner);
    expect((await call("PUT", "/v1/admin/hr/evidence", f.owner.token, { enabled: true })).statusCode).toBe(200);
    expect(await send()).toBe(1);
    const writes = factorial.seen.filter((s) => s.method !== "GET");
    expect(writes.map((s) => [s.method, s.path.replace(/^\/api\/[0-9-]+\/resources\//, "")])).toEqual([
      ["POST", "trainings/trainings"],
      ["POST", "trainings/training_memberships/bulk_create"],
      ["PUT", "trainings/training_memberships/5"],
    ]);
    expect(JSON.parse(writes[0]!.body)).toMatchObject({
      name: "Erste Hilfe",
      external: true,
      external_provider: "Test Academy",
    });
    expect(JSON.parse(writes[2]!.body)).toEqual({
      id: "5",
      training_completed_at: await completedDay(f.learner.user.id),
    });

    const odoo = await fake((_req, url, body) => {
      if (url.pathname === "/json/2/hr.employee/search_count") return { json: 1 };
      if (url.pathname === "/json/2/hr.resume.line.type/search_read") return { json: [{ id: 3 }] };
      if (url.pathname === "/json/2/hr.resume.line/create") return { json: [101] };
      if (url.pathname === "/json/2/ir.attachment/create")
        return { json: [JSON.parse(body).vals_list[0].datas.length > 100 ? 202 : 0] };
      return { status: 404, json: {} };
    });
    const o = await organisation("odoo", odoo.base, { clientId: "admin", clientSecret: "key" }, { database: "acme" });
    await ctx.services.sql`update hr_person_links set external_id = '17' where user_id = ${o.learner.user.id}`;
    await complete(o.owner, o.learner);
    expect((await call("PUT", "/v1/admin/hr/evidence", o.owner.token, { enabled: true })).statusCode).toBe(200);
    expect(await send()).toBeGreaterThanOrEqual(1);
    const line = odoo.seen.find((s) => s.path === "/json/2/hr.resume.line/create")!;
    expect(JSON.parse(line.body).vals_list[0]).toMatchObject({
      employee_id: 17,
      name: "Erste Hilfe",
      date_start: await completedDay(o.learner.user.id),
      line_type_id: 3,
    });
    expect(odoo.seen.some((s) => s.path === "/json/2/ir.attachment/create")).toBe(true);

    const frappe = await fake((_req, url) => {
      if (url.pathname === "/api/method/upload_file") return { json: { message: { name: "file-1" } } };
      if (url.pathname === "/api/resource/Comment") return { json: { data: { name: "c-1" } } };
      return { status: 404, json: {} };
    });
    const fr = await organisation("frappe", frappe.base, { clientId: "k", clientSecret: "s" });
    await complete(fr.owner, fr.learner);
    expect((await call("PUT", "/v1/admin/hr/evidence", fr.owner.token, { enabled: true, pdf: true })).statusCode).toBe(
      200,
    );
    expect(await send()).toBeGreaterThanOrEqual(1);
    const upload = frappe.seen.find((s) => s.path === "/api/method/upload_file")!;
    expect(upload.body).toContain('name="docname"\r\n\r\nE-1');
    expect(upload.body).toContain("%PDF-");
    expect(JSON.parse(frappe.seen.find((s) => s.path === "/api/resource/Comment")!.body)).toMatchObject({
      reference_doctype: "Employee",
      reference_name: "E-1",
    });

    // A system without evidence says so.
    const fileOrg = await signup(ctx.app);
    await ctx.services
      .sql`insert into hr_connections (tenant_id, kind, credentials, credentials_hint, file_settings, confirmed_at)
      values (${fileOrg.user.tenantId}, 'file', '{}', 'x', ${ctx.services.sql.json({ transport: "https", url: "https://x.test/a.csv" })}, now())`;
    expect((await view(fileOrg.token)).supported).toBe(false);
    expect((await call("PUT", "/v1/admin/hr/evidence", fileOrg.token, { enabled: true })).json().error).toBe(
      "hr_evidence_unsupported",
    );
  });
});
