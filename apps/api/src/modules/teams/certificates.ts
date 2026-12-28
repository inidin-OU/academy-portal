/** Training certificates: issuing and mailing them for completed rounds, their views and PDFs, and templates. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  can,
  isEventType,
  Locale,
  SaveCertificateTemplateRequest,
  type CertificateTemplateFields,
  type CertificateTemplateView,
  type CloudEvent,
  type DomainEvent,
  type Role,
  type TrainingCertificate,
  textLocale,
  type TextLocale,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { forbidden, notFound, parseBody } from "../../errors.js";
import type { BadgeIssuer } from "../../interop/badges.js";
import type { Mail, Mailer } from "../../mail/mailer.js";
import { mailPortrait, PORTRAIT_MARK, withPortrait } from "../../mail/mascot.js";
import { audit } from "../../compliance/audit.js";
import { requirePermission } from "../../auth/plugin.js";
import { managedUserIds } from "./management.js";
import { renderCertificatePdf, type CertificateValues } from "./certificate-pdf.js";
import { zonesOfUsers } from "../../time/person-zone.js";
import { platformTimeZone } from "../../time/platform-zone.js";
import { warnIgnored } from "../../logging/ignored.js";

interface RoundRow {
  id: string;
  evidenceKind: TrainingCertificate["evidenceKind"];
  tenantId: string;
  userId: string;
  completedAt: Date;
  /** The learner's zone at completion (migration 0544). */
  zone: string;
  validUntil: Date | null;
  score: string | null;
  email: string;
  name: string;
  erasedAt: Date | null;
  locale: Locale | null;
  courseId: string | null;
  title: string;
  summary: string;
  createdBy: string | null;
  organisation: string;
  teamName: string;
  badgeId: string | null;
}

const round = async (tx: Tx, recordId: string): Promise<RoundRow | undefined> => {
  await tx`select id from tenants where id=nullif(current_setting('app.tenant_id',true),'')::uuid for update`;
  return (
    await tx<RoundRow[]>`
      select r.id, r.tenant_id, r.user_id, r.completed_at, r.customer_time_zone as zone, r.valid_until, r.score, r.evidence_kind, u.email, u.name, u.erased_at, u.locale,
        c.id as course_id, coalesce(c.title, q.course_title, '') as title, coalesce(c.summary, '') as summary, c.created_by, t.name as organisation, tm.name as team_name,
        (select b.id from badges b where b.training_record_id = r.id) as badge_id
      from training_records r join training_requirements q on q.id = r.requirement_id join teams tm on tm.id = q.team_id
      left join courses c on c.id = q.course_id join users u on u.id = r.user_id join tenants t on t.id = r.tenant_id
      where r.id = ${recordId} and r.status = 'completed'
    `
  )[0];
};

/** Issues a completed round's certificate (an Open Badge valid until the training is due again). */
async function issue(tx: Tx, issuer: BadgeIssuer, r: RoundRow): Promise<string | null> {
  // A deleted course's round keeps its certificate; a credential no longer gets issued for it (ADR 0566).
  if (r.erasedAt || !r.courseId) return null;
  const badge = await issuer.issueForRound(tx, {
    tenantId: r.tenantId,
    tenantName: r.organisation,
    userId: r.userId,
    email: r.email,
    course: { id: r.courseId, title: r.title, summary: r.summary },
    record: { id: r.id, completedAt: r.completedAt, validUntil: r.validUntil, evidenceKind: r.evidenceKind },
  });
  return badge.id;
}

const defaults: CertificateTemplateFields = {
  courseId: null,
  title: "",
  body: "",
  signerName: "",
  signerRole: "",
  accent: "#4f46e5",
  orientation: "landscape",
};
interface TemplateRow extends CertificateTemplateFields {
  id: string;
  courseTitle: string | null;
  updatedAt: Date;
}
const templateSelect = (
  tx: Tx,
) => tx`select t.id, t.course_id, c.title as course_title, t.title, t.body, t.signer_name, t.signer_role, t.accent, t.orientation, t.updated_at
  from certificate_templates t left join courses c on c.id = t.course_id`;
const templateView = ({ courseTitle, updatedAt, ...t }: TemplateRow): CertificateTemplateView => ({
  ...t,
  course: t.courseId ? { id: t.courseId, title: courseTitle ?? "" } : null,
  updatedAt: updatedAt.toISOString(),
});

/** The course's (or programme's) own template (ADR 0055), else the organisation's, else the standard one. */
async function templateFor(tx: Tx, courseId: string | null): Promise<CertificateTemplateFields> {
  const [t] = await tx<
    TemplateRow[]
  >`${templateSelect(tx)} where t.course_id = ${courseId} or t.course_id is null order by t.course_id is null limit 1`;
  if (!t) return defaults;
  const { id: _id, courseTitle: _title, updatedAt: _at, ...fields } = t;
  return fields;
}
const valuesOf = (r: RoundRow, verifyUrl: string | null): CertificateValues => ({
  name: r.name,
  course: r.title,
  organisation: r.organisation,
  team: r.teamName,
  completedAt: r.completedAt,
  validUntil: r.validUntil,
  score: r.score === null ? null : Number(r.score),
  certificateId: r.id,
  verifyUrl,
  zone: r.zone,
});
async function roundPdf(tx: Tx, issuer: BadgeIssuer, webUrl: string, r: RoundRow, locale: Locale): Promise<Uint8Array> {
  const badgeId = r.badgeId ?? (await issue(tx, issuer, r));
  return renderCertificatePdf(
    await templateFor(tx, r.courseId),
    valuesOf(r, badgeId ? `${webUrl}/badges/${badgeId}` : null),
    locale,
  );
}

/** A completed round's certificate as a PDF, for the HR system (ADR 0074); none for an erased person. */
export async function roundCertificatePdf(
  tx: Tx,
  issuer: BadgeIssuer,
  webUrl: string,
  recordId: string,
  locale: Locale,
): Promise<Uint8Array | null> {
  const r = await round(tx, recordId);
  if (!r || r.erasedAt) return null;
  return roundPdf(tx, issuer, webUrl, r, locale);
}

const mailWords = {
  en: [
    "Your certificate: {course}",
    "Congratulations, {name}! You completed {course}. Your certificate is attached.",
    "Open your certificate",
  ],
  de: [
    "Ihr Zertifikat: {course}",
    "Herzlichen Glückwunsch, {name}! Sie haben {course} abgeschlossen. Ihr Zertifikat ist angehängt.",
    "Zertifikat öffnen",
  ],
  fr: [
    "Votre certificat : {course}",
    "Félicitations, {name} ! Vous avez terminé {course}. Votre certificat est joint.",
    "Ouvrir le certificat",
  ],
  es: [
    "Su certificado: {course}",
    "¡Enhorabuena, {name}! Ha completado {course}. Su certificado va adjunto.",
    "Abrir el certificado",
  ],
  it: [
    "Il Suo attestato: {course}",
    "Congratulazioni, {name}! Ha completato {course}. L’attestato è allegato.",
    "Apri l’attestato",
  ],
  et: [
    "Teie sertifikaat: {course}",
    "Palju õnne, {name}! Olete läbinud kursuse {course}. Teie sertifikaat on lisatud.",
    "Ava sertifikaat",
  ],
} satisfies Record<TextLocale, string[]>;
const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** How completion mails go out: the mailer and the portal address their links point to. */
export interface CertificateMailing {
  mailer: Mailer;
  webUrl: string;
}

/** The completion mail with the PDF, once per round; a failed send is tried again by the next sweep. */
export async function mailCertificate(
  sql: Sql,
  issuer: BadgeIssuer,
  { mailer, webUrl }: CertificateMailing,
  tenantId: string,
  recordId: string,
): Promise<boolean> {
  const made = await withTenant(
    sql,
    { tenantId },
    async (tx): Promise<{ mail: Mail; userId: string; locale: string } | null> => {
      const [claimed] = await tx`update training_records set certificate_mailed_at = now()
      where id = ${recordId} and status = 'completed' and certificate_mailed_at is null returning id`;
      if (!claimed) return null;
      const r = await round(tx, recordId);
      if (!r || r.erasedAt) return null;
      const locale = r.locale ?? "en";
      const [subject, intro, open] = mailWords[textLocale(locale)].map((w) =>
        w.replace("{course}", r.title).replace("{name}", r.name),
      ) as [string, string, string];
      const pdf = await roundPdf(tx, issuer, webUrl, r, locale);
      const link = `${webUrl}/certificates/${r.id}`;
      const mail: Mail = {
        to: r.email,
        subject,
        text: `${intro}\n\n${open}: ${link}`,
        html: `${PORTRAIT_MARK}<p>${escape(intro)}</p><p><a href="${escape(link)}">${escape(open)}</a></p>`,
        attachments: [{ filename: "certificate.pdf", content: Buffer.from(pdf), contentType: "application/pdf" }],
        // The organisation's portal design: its name, logo, colour and footer.
        brandingTenantId: r.tenantId,
      };
      return { mail, userId: r.userId, locale };
    },
  );
  if (!made) return false;
  try {
    // The face the person sees in the portal, beside the congratulation; in the organisation's own
    // design only its own figure (ADR 0373). Looked up after the claim, so it never holds the row.
    const portrait = await mailPortrait(sql, { sub: made.userId, tid: tenantId }, made.locale, tenantId);
    await mailer.send(withPortrait("training_certificate", made.mail, portrait));
    return true;
  } catch (err) {
    await withTenant(
      sql,
      { tenantId },
      (tx) => tx`update training_records set certificate_mailed_at = null where id = ${recordId}`,
    );
    throw err;
  }
}

/** Completion mails not sent yet, from the last week only: older rounds are not mailed late. */
export async function mailRoundCertificates(
  sql: Sql,
  issuer: BadgeIssuer,
  mailer: Mailer,
  webUrl: string,
): Promise<number> {
  const due = await sql<{ id: string; tenantId: string }[]>`select id, tenant_id from training_records
    where status = 'completed' and certificate_mailed_at is null and completed_at > now() - interval '7 days' order by completed_at limit 200`;
  let sent = 0;
  for (const d of due) {
    try {
      if (await mailCertificate(sql, issuer, { mailer, webUrl }, d.tenantId, d.id)) sent++;
    } catch {
      // Tried again by the next sweep.
    }
  }
  return sent;
}

/** Stream handler for the `certificates` consumer group: a completed round gets its certificate, and its mail. */
export function certificateHandler(sql: Sql, issuer: BadgeIssuer, mail?: { mailer: Mailer; webUrl: string }) {
  return async (event: CloudEvent) => {
    if (!isEventType(event.type) || event.type !== "training.completed") return;
    const { recordId } = (event as DomainEvent<"training.completed">).data;
    await withTenant(sql, { tenantId: event.tenantid }, async (tx) => {
      const r = await round(tx, recordId);
      if (r) await issue(tx, issuer, r);
    });
    if (mail)
      await mailCertificate(sql, issuer, mail, event.tenantid, recordId).catch(
        warnIgnored(
          "teams.certificate-mail",
          "a certificate's mail couldn't be sent: the certificate is issued and shows in the portal",
        ),
      );
  };
}

/** The regular sweep's share: certificates of completed rounds that have none yet (for instance missed events). */
export async function issueRoundCertificates(sql: Sql, issuer: BadgeIssuer): Promise<number> {
  const missing = await sql<{ id: string; tenantId: string }[]>`
    select r.id, r.tenant_id from training_records r
    where r.status = 'completed' and not exists (select 1 from badges b where b.training_record_id = r.id)
      -- A deleted course's round, or one in the trash, gets no credential (ADR 0566): it must not block the others.
      and exists (select 1 from training_requirements q join courses c on c.id = q.course_id where q.id = r.requirement_id and c.trashed_at is null)
    order by r.completed_at limit 500
  `;
  let issued = 0;
  for (const m of missing) {
    await withTenant(sql, { tenantId: m.tenantId }, async (tx) => {
      const r = await round(tx, m.id);
      if (r && (await issue(tx, issuer, r))) issued++;
    });
  }
  return issued;
}

const IdParams = z.object({ id: z.uuid() });
const Lang = z.object({ locale: Locale.optional() });
type Reader = { sub: string; roles: Role[] };

/** What the route groups share: built once per registration. */
interface CertificateRouteContext {
  sql: Sql;
  issuer: BadgeIssuer;
  webUrl: string;
  teaching: { preHandler: FastifyInstance["authenticate"][] };
  /** A completed round's certificate if this reader may see it; else not found or forbidden. */
  visible: (tx: Tx, user: Reader, id: string) => Promise<RoundRow>;
}

/**
 * The certificate of one completed round, as data for the print page and as a PDF: for the person
 * themselves, the organisation's administrators, the trainer who made the course and the person's
 * managers. Templates (ADR 0055) belong to the organisation and to courses.
 */
export async function certificateRoutes(
  app: FastifyInstance,
  { sql, issuer, webUrl }: { sql: Sql; issuer: BadgeIssuer; webUrl: string },
) {
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };
  const visible = async (tx: Tx, user: Reader, id: string) => {
    const r = await round(tx, id);
    if (!r || r.erasedAt) throw notFound("certificate");
    if (
      r.userId !== user.sub &&
      !can(user, "manageOrg") &&
      !(can(user, "teach") && r.createdBy === user.sub) &&
      !(await managedUserIds(tx, user.sub)).includes(r.userId)
    )
      throw forbidden();
    return r;
  };
  const ctx: CertificateRouteContext = { sql, issuer, webUrl, teaching, visible };
  registerCertificateViews(app, ctx);
  registerTemplateRoutes(app, ctx);
  registerTemplatePreview(app, ctx);
}

/** The certificate as data for the print page and as a PDF. */
function registerCertificateViews(app: FastifyInstance, { sql, issuer, webUrl, visible }: CertificateRouteContext) {
  app.get(
    "/v1/certificates/:id",
    { preHandler: [app.authenticate] },
    async (req): Promise<{ certificate: TrainingCertificate }> => {
      const { id } = IdParams.parse(req.params);
      const user = req.user;
      return withTenant(sql, { tenantId: user.tid }, async (tx) => {
        const r = await visible(tx, user, id);
        const badgeId = r.badgeId ?? (await issue(tx, issuer, r));
        return {
          certificate: {
            id: r.id,
            evidenceKind: r.evidenceKind,
            person: r.name,
            organisation: r.organisation,
            team: r.teamName,
            course: { id: r.courseId, title: r.title },
            completedAt: r.completedAt.toISOString(),
            timeZone: r.zone,
            validUntil: r.validUntil?.toISOString() ?? null,
            score: r.score === null ? null : Number(r.score),
            badgeId,
            verifyUrl: badgeId ? `${webUrl}/badges/${badgeId}` : null,
          },
        };
      });
    },
  );

  /** The PDF from its template: in the language asked for, else the reader's, else the person's. */
  app.get("/v1/certificates/:id/pdf", { preHandler: [app.authenticate] }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { locale } = Lang.parse(req.query);
    const pdf = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const r = await visible(tx, req.user, id);
      const [me] = await tx<{ locale: Locale | null }[]>`select locale from users where id = ${req.user.sub}`;
      return roundPdf(tx, issuer, webUrl, r, locale ?? me?.locale ?? r.locale ?? "en");
    });
    return reply
      .header("cache-control", "private, no-store")
      .header("content-disposition", 'attachment; filename="certificate.pdf"')
      .type("application/pdf")
      .send(Buffer.from(pdf));
  });
}

/** Templates: the list a reader may edit, saving one and removing one. */
function registerTemplateRoutes(app: FastifyInstance, { sql, teaching }: CertificateRouteContext) {
  app.get("/v1/certificate-templates", teaching, async (req) => {
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<TemplateRow[]>`${templateSelect(tx)}
      ${can(user, "manageOrg") ? tx`` : tx`where t.course_id is null or c.created_by = ${user.sub}`} order by t.course_id is not null, c.title, t.id`,
    );
    return { templates: rows.map(templateView) };
  });

  /** The organisation's default is for administrators; a course's for them and the course's makers. */
  const mayEdit = async (tx: Tx, user: Reader, courseId: string | null) => {
    if (can(user, "manageOrg")) return;
    if (!courseId) throw forbidden();
    const [c] = await tx<{ createdBy: string | null }[]>`select created_by from courses where id = ${courseId}`;
    if (!c) throw notFound("course");
    if (c.createdBy !== user.sub) throw forbidden();
  };

  app.put("/v1/certificate-templates", teaching, async (req) => {
    const body = parseBody(SaveCertificateTemplateRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await mayEdit(tx, user, body.courseId);
      if (body.courseId && !(await tx`select 1 from courses where id = ${body.courseId}`)[0]) throw notFound("course");
      const [existing] = await tx<{ id: string }[]>`select id from certificate_templates
        where ${body.courseId ? tx`course_id = ${body.courseId}` : tx`course_id is null`} for update`;
      const [row] = existing
        ? await tx<
            { id: string }[]
          >`update certificate_templates set title = ${body.title}, body = ${body.body}, signer_name = ${body.signerName},
            signer_role = ${body.signerRole}, accent = ${body.accent}, orientation = ${body.orientation}, updated_by = ${user.sub}, updated_at = now()
            where id = ${existing.id} returning id`
        : await tx<
            { id: string }[]
          >`insert into certificate_templates (tenant_id, course_id, title, body, signer_name, signer_role, accent, orientation, updated_by)
            values (${user.tid}, ${body.courseId}, ${body.title}, ${body.body}, ${body.signerName}, ${body.signerRole}, ${body.accent}, ${body.orientation}, ${user.sub})
            returning id`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "certificate.template_saved",
        target: `certificate-template:${row!.id}`,
        details: { courseId: body.courseId },
      });
      const [t] = await tx<TemplateRow[]>`${templateSelect(tx)} where t.id = ${row!.id}`;
      return { template: templateView(t!) };
    });
  });

  app.delete("/v1/certificate-templates/:id", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [t] = await tx<{ courseId: string | null }[]>`select course_id from certificate_templates where id = ${id}`;
      if (!t) throw notFound("certificate template");
      await mayEdit(tx, user, t.courseId);
      await tx`delete from certificate_templates where id = ${id}`;
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "certificate.template_removed",
        target: `certificate-template:${id}`,
      });
    });
    return { ok: true };
  });
}

/** The template preview, rendered as a PDF. */
function registerTemplatePreview(app: FastifyInstance, { sql, webUrl, teaching }: CertificateRouteContext) {
  /** A preview with sample values, before saving. */
  app.post("/v1/certificate-templates/preview", teaching, async (req, reply) => {
    const body = parseBody(SaveCertificateTemplateRequest, req.body);
    const { locale } = Lang.parse(req.query);
    const sample = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const [org] = await tx<{ name: string }[]>`select name from tenants where id = ${req.user.tid}`;
      const [me] = await tx<
        { name: string; locale: Locale | null }[]
      >`select name, locale from users where id = ${req.user.sub}`;
      const [course] = body.courseId
        ? await tx<{ title: string }[]>`select title from courses where id = ${body.courseId}`
        : [];
      return { organisation: org?.name ?? "", me, course: course?.title ?? "—" };
    });
    const pdf = await renderCertificatePdf(
      body,
      {
        name: sample.me?.name ?? "—",
        course: sample.course,
        organisation: sample.organisation,
        team: "—",
        completedAt: new Date(),
        validUntil: new Date(Date.now() + 365 * 86_400_000),
        score: 0.92,
        certificateId: "00000000-0000-0000-0000-000000000000",
        verifyUrl: `${webUrl}/badges/…`,
        // The preview's days in the zone of whoever previews it.
        zone: (await zonesOfUsers(sql, [req.user.sub])).get(req.user.sub) ?? platformTimeZone(),
      },
      locale ?? sample.me?.locale ?? "en",
    );
    return reply.header("cache-control", "no-store").type("application/pdf").send(Buffer.from(pdf));
  });
}
