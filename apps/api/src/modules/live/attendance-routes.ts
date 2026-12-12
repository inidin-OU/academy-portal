/** Attendance routes of live sessions, and the separate webhook scope that receives LiveKit's room events. */
import { createHash } from "node:crypto";
import { decodeJwt, jwtVerify } from "jose";
import { z } from "zod";
import type { FastifyInstance } from "fastify";
import { sessionScope } from "../../auth/plugin.js";
import type { Mailer } from "../../mail/mailer.js";
import { sendRegistrationMail } from "./mail.js";
import {
  AttendanceMarkRequest,
  can,
  textLocale,
  type AttendanceRow,
  type Locale,
  type TextLocale,
} from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { memberZoneSql } from "../../time/deadlines.js";
import { isoInZone } from "../../time/calendar.js";
import { platformTimeZone } from "../../time/platform-zone.js";
import type { Config } from "../../config.js";
import type { RtcTargets } from "../../realtime/rtc-targets.js";
import { forbidden, HttpError, notFound, parseBody } from "../../errors.js";
import { attendanceActor, attendanceSheet, bookSessionLesson, confirmAttendance, sessionLesson } from "./attendance.js";
import { canSee } from "./access.js";
import * as repo from "./repo.js";
import { LIVEKIT_WEBHOOK_ALGORITHMS } from "../../auth/jwt-algorithms.js";

/** The CSV's headings and labels per language; IDs, numbers and times stay as they are. */
const csvWords: Record<
  TextLocale,
  {
    head: string[];
    source: Record<AttendanceRow["source"], string>;
    status: Record<"present" | "absent" | "excused", string>;
  }
> = {
  en: {
    head: [
      "User ID",
      "Name",
      "Observed minutes",
      "Source",
      "Suggested",
      "Confirmed status",
      "Confirmed minutes",
      "Confirmed by",
      "Confirmed at",
      "Note",
      "Revision",
    ],
    source: { livekit: "Video room", heartbeat: "Browser signal", manual: "Entered by hand" },
    status: { present: "Present", absent: "Absent", excused: "Excused" },
  },
  de: {
    head: [
      "Benutzer-ID",
      "Name",
      "Beobachtete Minuten",
      "Quelle",
      "Vorschlag",
      "Bestätigter Status",
      "Bestätigte Minuten",
      "Bestätigt von",
      "Bestätigt am",
      "Notiz",
      "Revision",
    ],
    source: { livekit: "Videoraum", heartbeat: "Browsersignal", manual: "Von Hand eingetragen" },
    status: { present: "Anwesend", absent: "Abwesend", excused: "Entschuldigt" },
  },
  fr: {
    head: [
      "ID utilisateur",
      "Nom",
      "Minutes observées",
      "Source",
      "Suggestion",
      "Statut confirmé",
      "Minutes confirmées",
      "Confirmé par",
      "Confirmé le",
      "Note",
      "Révision",
    ],
    source: { livekit: "Salle vidéo", heartbeat: "Signal du navigateur", manual: "Saisi à la main" },
    status: { present: "Présent", absent: "Absent", excused: "Excusé" },
  },
  es: {
    head: [
      "ID de usuario",
      "Nombre",
      "Minutos observados",
      "Fuente",
      "Sugerencia",
      "Estado confirmado",
      "Minutos confirmados",
      "Confirmado por",
      "Confirmado el",
      "Nota",
      "Revisión",
    ],
    source: { livekit: "Sala de vídeo", heartbeat: "Señal del navegador", manual: "Introducido a mano" },
    status: { present: "Presente", absent: "Ausente", excused: "Justificado" },
  },
  it: {
    head: [
      "ID utente",
      "Nome",
      "Minuti osservati",
      "Fonte",
      "Suggerimento",
      "Stato confermato",
      "Minuti confermati",
      "Confermato da",
      "Confermato il",
      "Nota",
      "Revisione",
    ],
    source: { livekit: "Stanza video", heartbeat: "Segnale del browser", manual: "Inserito a mano" },
    status: { present: "Presente", absent: "Assente", excused: "Giustificato" },
  },
  et: {
    head: [
      "Kasutaja ID",
      "Nimi",
      "Täheldatud minutid",
      "Allikas",
      "Soovitus",
      "Kinnitatud staatus",
      "Kinnitatud minutid",
      "Kinnitaja",
      "Kinnitamise aeg",
      "Märkus",
      "Redaktsioon",
    ],
    source: { livekit: "Videoruum", heartbeat: "Brauseri signaal", manual: "Käsitsi sisestatud" },
    status: { present: "Kohal", absent: "Puudub", excused: "Põhjusega puudunud" },
  },
};

const Id = z.object({ id: z.uuid() });
const Person = Id.extend({ userId: z.uuid() });
const Heartbeat = z.object({ connectionId: z.uuid() });
const Webhook = z.object({
  id: z.string().min(1).max(200),
  event: z.string().max(80),
  createdAt: z.coerce.number().int().min(1),
  room: z.object({ name: z.string().max(200), sid: z.string().min(1).max(200) }).optional(),
  participant: z.object({ identity: z.string().max(200), sid: z.string().min(1).max(200) }).optional(),
});

/** The exporting person's language and zone: the CSV's words and the offset of its times (ADR 0535 addendum Z6). */
async function exporter(
  sql: Sql,
  user: { tid: string; sub: string },
): Promise<{ locale: Locale | null; zone: string }> {
  const [me] = await withTenant(
    sql,
    { tenantId: user.tid, userId: user.sub },
    (tx) =>
      tx<{ locale: Locale | null; zone: string }[]>`
      select locale, ${memberZoneSql(tx, tx`id`)} as zone from users where id = ${user.sub}`,
  );
  return { locale: me?.locale ?? null, zone: me?.zone ?? platformTimeZone() };
}

/** What the attendance routes share: built once per registration, `authed` the same options object for all. */
interface AttendanceContext {
  sql: Sql;
  config: Config;
  mailer: Mailer;
  authed: { preHandler: FastifyInstance["authenticate"][] };
}

/** Attendance routes: the sheet and its CSV, confirmations, heartbeats and session lessons; never cached. */
export async function attendanceRoutes(
  app: FastifyInstance,
  { sql, config, mailer }: { sql: Sql; config: Config; mailer: Mailer },
) {
  const authed = { preHandler: [app.authenticate] };
  app.addHook("onSend", async (_req, reply) => {
    reply.header("Cache-Control", "no-store");
  });
  const c: AttendanceContext = { sql, config, mailer, authed };
  registerSheetRoutes(app, c);
  registerPresenceRoutes(app, c);
}

/** The sessions one may see attendance of, the sheet, its CSV export, confirmations and their history. */
function registerSheetRoutes(app: FastifyInstance, { sql, authed }: AttendanceContext): void {
  app.get("/v1/me/attendance-sessions", authed, async (req) =>
    withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      const user = await attendanceActor(tx, req.user, await sessionScope(req));
      const { offset } = z.object({ offset: z.coerce.number().int().min(0).max(1000000).default(0) }).parse(req.query);
      const sessions = await tx`select s.id,s.title,s.scheduled_start from live_sessions s
      where s.mentoring_workspace_id is null and s.invitees is null and (
        ${can(user, "manageOrg") ? tx`true` : tx`false`}
        or (${can(user, "teach") ? tx`true` : tx`false`} and (s.host_id=${user.sub} or exists(select 1 from live_session_presenters p where p.session_id=s.id and p.user_id=${user.sub})))
        or exists(select 1 from live_registrations r where r.session_id=s.id and r.status='active'
          and (r.user_id=${user.sub} or r.user_id in (select user_id from managed_training_users(${user.sub}))))
        or exists(select 1 from live_participants p where p.session_id=s.id and p.removed_at is null
          and (p.user_id=${user.sub} or p.user_id in (select user_id from managed_training_users(${user.sub})))))
      order by s.scheduled_start desc,s.id limit 100 offset ${offset}`;
      return { sessions };
    }),
  );
  app.get("/v1/live-sessions/:id/attendance", authed, async (req) =>
    withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) =>
      attendanceSheet(tx, await attendanceActor(tx, req.user, await sessionScope(req)), Id.parse(req.params).id),
    ),
  );
  app.get("/v1/live-sessions/:id/attendance.csv", authed, async (req, reply) => {
    const me = await exporter(sql, req.user);
    const w = csvWords[textLocale(me.locale ?? "en")] ?? csvWords.en;
    const sheet = await withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) =>
      attendanceSheet(tx, await attendanceActor(tx, req.user, await sessionScope(req)), Id.parse(req.params).id),
    );
    const cell = (v: unknown) =>
      '"' +
      String(v ?? "")
        .replace(/^[=+@\-\t\r]/, "' $&")
        .replaceAll('"', '""') +
      '"';
    const rows = [
      w.head,
      ...sheet.rows.map((r) => [
        r.userId,
        r.name,
        r.observedMinutes,
        w.source[r.source],
        w.status[r.suggested],
        r.status ? w.status[r.status] : "",
        r.minutes,
        r.confirmedBy,
        // ISO 8601 with the exporting person's offset (ADR 0535 addendum Z6).
        r.confirmedAt ? isoInZone(new Date(r.confirmedAt), me.zone) : "",
        r.note,
        r.revision,
      ]),
    ];
    return reply
      .header("Content-Disposition", 'attachment; filename="attendance.csv"')
      .type("text/csv; charset=utf-8")
      .send("\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\r\n"));
  });
  app.put("/v1/live-sessions/:id/attendance/:userId", authed, async (req) => {
    const { id, userId } = Person.parse(req.params),
      body = parseBody(AttendanceMarkRequest, req.body);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) =>
      confirmAttendance(tx, req.user, id, userId, body),
    );
  });
  app.get("/v1/live-sessions/:id/attendance/:userId/history", authed, async (req) => {
    const { id, userId } = Person.parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      const sheet = await attendanceSheet(tx, await attendanceActor(tx, req.user, await sessionScope(req)), id);
      if (!sheet.rows.some((r) => r.userId === userId)) throw notFound("attendee");
      const events = await tx`select h.status,h.minutes,h.note,h.revision,h.created_at,u.name as actor
        from live_attendance_history h join users u on u.id=h.actor_id
        where h.session_id=${id} and h.user_id=${userId} order by h.revision`;
      return { events };
    });
  });
}

/** Heartbeats from the room, and the dates of session lessons with booking one. */
function registerPresenceRoutes(app: FastifyInstance, { sql, config, mailer, authed }: AttendanceContext): void {
  app.post("/v1/live-sessions/:id/attendance/heartbeat", authed, async (req) => {
    const { id } = Id.parse(req.params),
      { connectionId } = parseBody(Heartbeat, req.body);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      const user = await attendanceActor(tx, req.user, await sessionScope(req)),
        s = await repo.getSession(tx, id, user.sub);
      if (!s || !canSee(s, user)) throw notFound("session");
      if (s.kind !== "online" || s.mentoringWorkspaceId || s.invitees || s.status !== "live")
        throw new HttpError(409, "attendance_unavailable", "no active online session");
      const [joined] =
        await tx`select 1 from live_participants where session_id=${id} and user_id=${user.sub} and removed_at is null`;
      if (!joined) throw forbidden();
      // One observation per person/connection/server minute; clients cannot supply timestamps.
      await tx`insert into live_attendance_events(id,tenant_id,session_id,user_id,room_sid,participant_sid,kind,occurred_at)
        values(${`heartbeat:${id}:${user.sub}:${connectionId}:${Math.floor(Date.now() / 60_000)}`},${user.tid},${id},${user.sub},'',${connectionId},'heartbeat',now())
        on conflict do nothing`;
      return { ok: true };
    });
  });
  app.get("/v1/learning-objects/:id/sessions", authed, async (req) =>
    withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) =>
      sessionLesson(tx, await attendanceActor(tx, req.user, await sessionScope(req)), Id.parse(req.params).id),
    ),
  );
  app.post("/v1/learning-objects/:id/sessions", authed, async (req) => {
    const { sessionId } = parseBody(z.object({ sessionId: z.uuid() }), req.body);
    const result = await withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      const booking = await bookSessionLesson(
        tx,
        await attendanceActor(tx, req.user, await sessionScope(req)),
        Id.parse(req.params).id,
        sessionId,
      );
      const s = (await repo.getSession(tx, sessionId, req.user.sub))!;
      const [person] = await tx<
        { id: string; email: string; name: string; locale: Locale | null; zone: string }[]
      >`select u.id, u.email, u.name, u.locale, ${memberZoneSql(tx, tx`u.id`)} as zone from users u where u.id = ${req.user.sub}`;
      const [org] = await tx<{ name: string }[]>`select name from tenants where id=${req.user.tid}`;
      return { booking, s, person: person!, org: org!.name };
    });
    if (result.booking.isNew)
      void sendRegistrationMail(mailer, config.webUrl, {
        person: result.person,
        session: result.s,
        organisation: result.org,
      }).catch((err) => app.log.error({ err }, "registration mail failed"));
    return { ok: true };
  });
}

/** Separate Fastify scope: preserve the exact bytes before signature/hash verification. */
export async function attendanceWebhookRoutes(app: FastifyInstance, { sql, rtc }: { sql: Sql; rtc: RtcTargets }) {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser(
    ["application/json", "application/webhook+json"],
    { parseAs: "buffer", bodyLimit: 256 * 1024 },
    (_req, body, done) => done(null, body),
  );
  app.post("/v1/livekit/webhook", async (req, reply) => {
    if (!rtc.all().length) throw new HttpError(503, "livekit_unavailable", "LiveKit is not configured");
    const raw = req.body;
    if (!Buffer.isBuffer(raw)) throw new HttpError(400, "invalid_webhook", "raw body required");
    try {
      const token = (req.headers.authorization ?? "").replace(/^Bearer /i, "");
      // Checked with the target whose key signed it (its iss), active or draining (ADR 0477).
      const lk = rtc.byApiKey(String(decodeJwt(token).iss ?? ""));
      if (!lk) throw new Error("issuer");
      const { payload } = await jwtVerify(token, new TextEncoder().encode(lk.apiSecret), {
        algorithms: LIVEKIT_WEBHOOK_ALGORITHMS,
        issuer: lk.apiKey,
      });
      if (typeof payload.exp !== "number" || payload.sha256 !== createHash("sha256").update(raw).digest("base64"))
        throw new Error("payload hash");
    } catch {
      throw new HttpError(401, "invalid_webhook", "invalid signature");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw.toString("utf8"));
    } catch {
      throw new HttpError(400, "invalid_webhook", "invalid JSON");
    }
    const e = parseBody(Webhook, parsed);
    if (!["participant_joined", "participant_left", "room_finished"].includes(e.event)) return { ok: true };
    const match = e.room?.name.match(/^([0-9a-f-]{36})_([0-9a-f-]{36})(?:_b\d+)?$/i);
    if (!match || !z.uuid().safeParse(match[1]).success || !z.uuid().safeParse(match[2]).success) return { ok: true };
    if (e.createdAt * 1000 > Date.now() + 300_000) throw new HttpError(400, "invalid_webhook", "future event");
    const tenantId = match[1]!,
      sessionId = match[2]!;
    const userId = e.event === "room_finished" ? null : z.uuid().safeParse(e.participant?.identity).data;
    if (userId === undefined) return { ok: true };
    await withTenant(sql, { tenantId, system: true }, async (tx) => {
      const s = await repo.getSession(tx, sessionId);
      if (!s || s.kind !== "online" || s.mentoringWorkspaceId || s.invitees) return;
      if (userId) {
        const [p] = await tx`select 1 from live_participants p join users u on u.id=p.user_id
          where p.session_id=${sessionId} and p.user_id=${userId} and u.erased_at is null and u.suspended_at is null`;
        if (!p) return;
      }
      await tx`insert into live_attendance_events(id,tenant_id,session_id,user_id,room_sid,participant_sid,kind,occurred_at)
        values(${"livekit:" + e.id},${tenantId},${sessionId},${userId},${e.room!.sid},${e.participant?.sid ?? ""},
          ${e.event},${new Date(e.createdAt * 1000)}) on conflict do nothing`;
    });
    return reply.send({ ok: true });
  });
}
