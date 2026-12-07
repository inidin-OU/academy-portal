import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { CertificateTemplateView } from "@academy/contracts";
import { addUser, bearer, createTestApp, draftCourse, signup, type TestContext } from "./helpers.js";
import { BadgeIssuer } from "../src/interop/badges.js";
import { mailRoundCertificates } from "../src/modules/teams/certificates.js";
import type { Mail } from "../src/mail/mailer.js";

let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestApp();
});
afterAll(async () => {
  await ctx.close();
});
const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, token: string, payload?: object) =>
  ctx.app.inject({ method, url, headers: bearer(token), ...(payload ? { payload } : {}) });
const isPdf = (body: Buffer) => body.subarray(0, 5).toString("latin1") === "%PDF-";

async function completedRound() {
  const owner = await signup(ctx.app);
  const learner = await addUser(ctx.app, owner, "student");
  const { course, lo } = await draftCourse(ctx.app, owner.token, "Erste Hilfe");
  await call("POST", `/v1/courses/${course.id}/publish`, owner.token);
  const team = (await call("POST", "/v1/teams", owner.token, { name: "Lager" })).json().team;
  await call("POST", `/v1/teams/${team.id}/members`, owner.token, { userIds: [learner.user.id] });
  await call("POST", `/v1/teams/${team.id}/requirements`, owner.token, {
    courseId: course.id,
    kind: "mandatory",
    recurMonths: 24,
  });
  // Names outside Latin-1 must print as written.
  await ctx.services
    .sql`update users set name = 'Łucja Dvořák-Ægirsdóttir', locale = 'de' where id = ${learner.user.id}`;
  await call("PUT", `/v1/learning-objects/${lo.id}/progress`, learner.token, { completed: true });
  const [record] = await ctx.services.sql<
    { id: string }[]
  >`select id from training_records where user_id = ${learner.user.id} and status = 'completed'`;
  return { owner, learner, course, record: record! };
}

describe("certificate templates and PDFs", () => {
  it("renders the PDF from the standard, the organisation's and the course's template", async () => {
    const f = await completedRound();
    const standard = await ctx.app.inject({
      method: "GET",
      url: `/v1/certificates/${f.record.id}/pdf`,
      headers: bearer(f.learner.token),
    });
    expect(standard.statusCode, standard.body).toBe(200);
    expect(standard.headers["content-type"]).toContain("application/pdf");
    expect(isPdf(standard.rawPayload)).toBe(true);
    const doc = await PDFDocument.load(standard.rawPayload);
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getWidth()).toBeGreaterThan(doc.getPage(0).getHeight());
    expect(doc.getTitle()).toBe("Zertifikat: Erste Hilfe");

    // Someone else in the organisation sees no one else's certificate.
    const other = await addUser(ctx.app, f.owner, "student");
    expect((await call("GET", `/v1/certificates/${f.record.id}/pdf`, other.token)).statusCode).toBe(403);

    expect(
      (await call("PUT", "/v1/certificate-templates", f.owner.token, { courseId: null, body: "# {name} {nope}" }))
        .statusCode,
    ).toBe(400);
    const org = await call("PUT", "/v1/certificate-templates", f.owner.token, {
      courseId: null,
      title: "Nachweis",
      body: "# {name}\n## {course}\nam {completedOn}",
      signerName: "Dr. Weber",
      signerRole: "Geschäftsführung",
      accent: "#0f766e",
      orientation: "portrait",
    });
    expect(org.statusCode, org.body).toBe(200);
    const portrait = await PDFDocument.load(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/certificates/${f.record.id}/pdf`,
          headers: bearer(f.learner.token),
        })
      ).rawPayload,
    );
    expect(portrait.getPage(0).getHeight()).toBeGreaterThan(portrait.getPage(0).getWidth());
    expect(portrait.getTitle()).toBe("Nachweis: Erste Hilfe");

    // The course's own template wins; a trainer may keep one for their course, not the organisation's.
    const trainer = await addUser(ctx.app, f.owner, "trainer");
    expect(
      (await call("PUT", "/v1/certificate-templates", trainer.token, { courseId: null, title: "Mine" })).statusCode,
    ).toBe(403);
    expect(
      (await call("PUT", "/v1/certificate-templates", trainer.token, { courseId: f.course.id, title: "Mine" }))
        .statusCode,
    ).toBe(403);
    const own = await call("PUT", "/v1/certificate-templates", f.owner.token, {
      courseId: f.course.id,
      title: "Erste-Hilfe-Schein",
    });
    expect(own.json().template).toMatchObject({
      course: { id: f.course.id, title: "Erste Hilfe" },
      orientation: "landscape",
    });
    const english = await PDFDocument.load(
      (
        await ctx.app.inject({
          method: "GET",
          url: `/v1/certificates/${f.record.id}/pdf?locale=en`,
          headers: bearer(f.owner.token),
        })
      ).rawPayload,
    );
    expect(english.getTitle()).toBe("Erste-Hilfe-Schein: Erste Hilfe");
    const templates = (await call("GET", "/v1/certificate-templates", f.owner.token)).json()
      .templates as CertificateTemplateView[];
    expect(templates.map((t) => t.course?.id ?? null)).toEqual([null, f.course.id]);

    const preview = await ctx.app.inject({
      method: "POST",
      url: "/v1/certificate-templates/preview",
      headers: bearer(f.owner.token),
      payload: { courseId: f.course.id, body: "# {name}" },
    });
    expect(isPdf(preview.rawPayload)).toBe(true);
    expect(
      (await call("POST", "/v1/certificate-templates/preview", f.learner.token, { courseId: null })).statusCode,
    ).toBe(403);
    expect(
      (await call("DELETE", `/v1/certificate-templates/${own.json().template.id}`, f.owner.token)).statusCode,
    ).toBe(200);
  });

  it("mails the PDF once when a round is completed", async () => {
    const f = await completedRound();
    const mail: Mail[] = [];
    const issuer = new BadgeIssuer(ctx.services.kms, "http://localhost:4000");
    const mailer = {
      send: async (m: Mail) => {
        mail.push(m);
      },
    };
    await mailRoundCertificates(ctx.services.sql, issuer, mailer, "https://academy.test");
    const mine = mail.filter((m) => m.to === f.learner.user.email);
    expect(mine).toHaveLength(1);
    expect(mine[0]!.subject).toBe("Ihr Zertifikat: Erste Hilfe");
    expect(mine[0]!.attachments?.[0]).toMatchObject({ filename: "certificate.pdf", contentType: "application/pdf" });
    expect(isPdf(mine[0]!.attachments![0]!.content as Buffer)).toBe(true);
    // It belongs to the organisation, so its portal design applies.
    expect(mine[0]!.brandingTenantId).toBe(f.owner.user.tenantId);
    await mailRoundCertificates(ctx.services.sql, issuer, mailer, "https://academy.test");
    expect(mail.filter((m) => m.to === f.learner.user.email)).toHaveLength(1);
  });
});
