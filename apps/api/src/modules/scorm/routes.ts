/**
 * SCORM 1.2 routes: the package import for authors and the launch, commits and attempts for learners. The content
 * host's routes are in content-host.ts; all are registered in parts on one app, sharing one context.
 */
import { scanPackage } from "../../security/upload-scan.js";
import { declaredAi, packageHoldsAiMedia } from "../../media/uploads.js";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { ScormAttemptView, ScormLaunch, ScormPackageView } from "@academy/contracts";
import { requirePermission } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { ManifestError, readManifest } from "../../interop/scorm.js";
import { unzip, ZipError } from "../../interop/zip.js";
import { signMediaToken } from "../../media/tokens.js";
import { contentSessionUrl, contentTicket } from "../../auth/media-session.js";
import type { Redis } from "ioredis";
import type { ObjectStore } from "../../storage/store.js";
import * as repo from "../catalog/repo.js";
import { complete, studyable } from "../learning/routes.js";
import { prefix, registerContentHost } from "./content-host.js";

export { LAB_PREVIEW_PAGE } from "./content-host.js";

const IdParams = z.object({ id: z.uuid() });
const LIMITS = { maxEntries: 5000, maxBytes: 500 * 1024 * 1024, maxEntryBytes: 200 * 1024 * 1024 };
const UPLOAD_BYTES = 300 * 1024 * 1024;

/** SCORM 1.2 time (HHHH:MM:SS.SS) in seconds; null when it isn't one. */
export function scormSeconds(v: string): number | null {
  const m = /^(\d{2,4}):([0-5]\d):([0-5]\d)(\.\d{1,2})?$/.exec(v.trim());
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

const Commit = z
  .object({
    capability: z.string().min(10).max(200),
    values: z.record(z.string().max(100), z.string().max(4096)).default({}),
    finish: z.boolean().default(false),
    sessionSeconds: z
      .number()
      .int()
      .min(0)
      .max(7 * 24 * 3600)
      .default(0),
  })
  .strict();

interface AttemptRow {
  id: string;
  userId: string;
  learningObjectId: string;
  packageId: string;
  sco: string;
  lessonStatus: ScormAttemptView["lessonStatus"];
  scoreRaw: string | null;
  scoreMin: string | null;
  scoreMax: string | null;
  lessonLocation: string;
  suspendData: string;
  totalSeconds: number;
  commits: number;
  updatedAt: Date;
  completedAt: Date | null;
}

const num = (v: string | null) => (v === null ? null : Number(v));
const toAttempt = (a: AttemptRow): ScormAttemptView => ({
  id: a.id,
  sco: a.sco,
  lessonStatus: a.lessonStatus,
  score: a.scoreRaw === null ? null : { raw: num(a.scoreRaw)!, min: num(a.scoreMin), max: num(a.scoreMax) },
  totalSeconds: a.totalSeconds,
  updatedAt: a.updatedAt.toISOString(),
  completedAt: a.completedAt?.toISOString() ?? null,
});

const hhmmss = (s: number) =>
  `${String(Math.floor(s / 3600)).padStart(4, "0")}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

/**
 * The lesson status a commit leaves: what the package reported when it is a SCORM 1.2 status, else the attempt's; with
 * a mastery score, the score decides between passed and failed. `raw` is the reported score: undefined when none was
 * reported, null when it was cleared.
 */
function commitStatus(
  a: AttemptRow,
  v: Record<string, string>,
  mastery: number | null,
  raw: number | null | undefined,
) {
  let status = (v["cmi.core.lesson_status"] as AttemptRow["lessonStatus"] | undefined) ?? a.lessonStatus;
  if (!["passed", "completed", "failed", "incomplete", "browsed", "not attempted"].includes(status))
    status = a.lessonStatus;
  // With a mastery score, the score decides between passed and failed (SCORM 1.2 RTE 3.4.4).
  const effectiveRaw = raw === undefined ? num(a.scoreRaw) : raw;
  if (
    mastery !== null &&
    effectiveRaw !== null &&
    (status === "completed" || status === "passed" || status === "failed")
  )
    status = effectiveRaw >= mastery ? "passed" : "failed";
  return status;
}

/** What the SCORM route parts share: the services, the preHandler sets and the content host, built once. */
type ScormContext = {
  sql: Sql;
  store: ObjectStore;
  config: Config;
  redis: Redis;
  authoring: { preHandler: FastifyInstance["authenticate"][] };
  authed: { preHandler: FastifyInstance["authenticate"][] };
  content: URL | null;
  appOrigin: string;
  onContentHost: (req: FastifyRequest) => boolean;
  capabilityOf: (attemptId: string) => string;
  /** Whether a capability is the attempt's: the current key's, or the old one's during the switch's overlap (ADR 0619). */
  capabilityHolds: (attemptId: string, given: string) => boolean;
  available: () => void;
};

/**
 * SCORM 1.2 (ADR 0041): authors import a package into a SCORM item; learners launch it through the
 * learning player, which frames the content host and saves what the package reports. Package
 * files are served only on the content host, never on the API's or the app's origin.
 */
export async function scormRoutes(
  app: FastifyInstance,
  { sql, store, config, redis }: { sql: Sql; store: ObjectStore; config: Config; redis: Redis },
) {
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  const authed = { preHandler: [app.authenticate] };
  const content = config.scorm.contentUrl ? new URL(config.scorm.contentUrl) : null;
  const appOrigin = new URL(config.webUrl).origin;
  const onContentHost = (req: FastifyRequest) =>
    !!content && (req.headers.host ?? "").toLowerCase() === content.host.toLowerCase();
  const capabilityUnder = (key: string, attemptId: string) =>
    createHmac("sha256", key).update(`scorm-attempt:${attemptId}`).digest("base64url");
  const capabilityOf = (attemptId: string) => capabilityUnder(config.keys.scormAttempt.key, attemptId);
  const capabilityHolds = (attemptId: string, capability: string) => {
    const given = Buffer.from(capability);
    return config.keys.scormAttempt.accepted().some((key) => {
      const expected = Buffer.from(capabilityUnder(key, attemptId));
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
  };
  const available = () => {
    if (!content) throw new HttpError(409, "scorm_unavailable", "SCORM packages are not set up on this platform yet");
  };
  const ctx: ScormContext = {
    sql,
    store,
    config,
    redis,
    authoring,
    authed,
    content,
    appOrigin,
    onContentHost,
    capabilityOf,
    capabilityHolds,
    available,
  };

  await registerImport(app, ctx);
  registerLaunch(app, ctx);
  registerCommits(app, ctx);
  registerContentHost(app, ctx);
}

// ── Import ─────────────────────────────────────────────────────────────────

/** An author imports a package into a SCORM item: checked, scanned, stored, then recorded. */
async function registerImport(app: FastifyInstance, { sql, store, config, authoring, available }: ScormContext) {
  await app.register(async (scope) => {
    scope.addContentTypeParser(
      ["application/zip", "application/x-zip-compressed", "application/octet-stream"],
      { parseAs: "buffer", bodyLimit: UPLOAD_BYTES },
      (_req, body, done) => done(null, body),
    );

    scope.post("/v1/learning-objects/:id/scorm", { ...authoring, bodyLimit: UPLOAD_BYTES }, async (req, reply) => {
      available();
      const { id } = IdParams.parse(req.params);
      const user = req.user;
      if (!Buffer.isBuffer(req.body))
        throw new HttpError(400, "validation_failed", "send the package as a ZIP file (application/zip)");
      let manifest;
      let files;
      try {
        files = unzip(req.body, LIMITS);
        const xml = files.find((f) => f.name.toLowerCase() === "imsmanifest.xml");
        if (!xml) throw new ManifestError("the package has no imsmanifest.xml at its top level");
        manifest = readManifest(xml.data.toString("utf8"));
        const names = new Set(files.map((f) => f.name));
        const missing = manifest.scos.find((s) => !names.has(decodeURIComponent(s.href.split("?")[0]!)));
        if (missing) throw new ManifestError(`the package has no ${missing.href}`);
      } catch (err) {
        if (err instanceof ZipError || err instanceof ManifestError)
          throw new HttpError(400, "scorm_invalid", err.message);
        throw err;
      }
      const lo = await withTenant(sql, { tenantId: user.tid }, (tx) => repo.getLearningObject(tx, id));
      if (!lo) throw notFound("learning object");
      if (lo.type !== "scorm")
        throw new HttpError(400, "validation_failed", "this learning object is not a SCORM item");
      // Every file in it scanned before any is kept (ADR 0407).
      await scanPackage(req.body as Buffer, files, "SCORM package");
      const packageId = randomUUID();
      // Made with AI? What the importer says, and what the media inside carry (ADR 0320).
      const check = declaredAi(req.headers)
        ? { ai: true, complete: true }
        : await packageHoldsAiMedia(config, files, req.log);
      const ai = check.ai;
      const unchecked = !check.complete;
      let bytes = 0;
      let awaitingCommit = false;
      let pkg: ScormPackageView;
      try {
        for (const f of files) {
          await store.put(`${prefix(user.tid, packageId)}/${f.name}`, f.data);
          bytes += f.data.length;
        }
        pkg = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
          await tx`
          insert into scorm_packages (id, tenant_id, learning_object_id, title, scos, file_count, bytes, created_by, ai_generated)
          values (${packageId}, ${user.tid}, ${id}, ${manifest.title}, ${tx.json(manifest.scos)}, ${files.length}, ${bytes}, ${user.sub}, ${ai})
        `;
          await tx`update learning_objects set content = ${tx.json({ packageId, title: manifest.title, scos: manifest.scos.length, ...(ai ? { aiGenerated: true } : {}), ...(unchecked ? { aiCheckIncomplete: true } : {}) })} where id = ${id}`;
          const courseId = (await repo.courseIdForModule(tx, lo.moduleId))!;
          await appendEvent(tx, user.tid, "course.updated", { courseId }, `courses/${courseId}`);
          await audit(tx, {
            tenantId: user.tid,
            actorId: user.sub,
            action: "scorm.imported",
            target: `learning_object:${id}`,
            details: { packageId, files: files.length, bytes },
          });
          awaitingCommit = true;
          return {
            id: packageId,
            title: manifest.title,
            scos: manifest.scos.map((s) => ({ identifier: s.identifier, title: s.title })),
            fileCount: files.length,
            bytes,
            ...(unchecked ? { aiCheckIncomplete: true as const } : {}),
          } satisfies ScormPackageView;
        });
      } catch (err) {
        // A lost COMMIT reply can still mean the package exists. Keep its files if the database accepted it.
        try {
          const committed =
            awaitingCommit &&
            (await withTenant(
              sql,
              { tenantId: user.tid },
              async (tx) => (await tx`select id from scorm_packages where id = ${packageId}`).length > 0,
            ));
          if (!committed) await store.deletePrefix(prefix(user.tid, packageId));
        } catch (cleanupError) {
          req.log.error({ err: cleanupError, packageId }, "could not finish cleanup of a failed SCORM import");
        }
        throw err;
      }
      return reply.code(201).send({ package: pkg });
    });
  });
}

// ── Launch and runtime ─────────────────────────────────────────────────────

/** The learner's launch of a unit, through the content host's session page. */
function registerLaunch(
  app: FastifyInstance,
  { sql, config, redis, authed, content, capabilityOf, available }: ScormContext,
) {
  /** Starts or continues the learner's attempt at one unit of the item's current package. */
  app.post("/v1/learning-objects/:id/scorm/launch", authed, async (req): Promise<ScormLaunch> => {
    available();
    const { id } = IdParams.parse(req.params);
    const { sco: wanted } = z.object({ sco: z.string().max(200).optional() }).parse(req.body ?? {});
    const user = req.user;
    // The frame opens the content host's session page with this first (ADR 0337).
    const ticket = await contentTicket(redis, user);
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, id);
      if (ctx.learningObject.type !== "scorm")
        throw new HttpError(400, "validation_failed", "this learning object is not a SCORM item");
      const [pkg] = await tx<
        {
          id: string;
          title: string;
          scos: { identifier: string; title: string; href: string; masteryScore: number | null }[];
        }[]
      >`
        select id, title, scos from scorm_packages where learning_object_id = ${id} order by created_at desc limit 1
      `;
      if (!pkg) throw new HttpError(409, "scorm_missing", "no package has been imported for this item yet");
      const sco = pkg.scos.find((s) => s.identifier === wanted) ?? pkg.scos[0]!;
      const [attempt] = await tx<AttemptRow[]>`
        insert into scorm_attempts (tenant_id, user_id, learning_object_id, package_id, sco)
        values (${user.tid}, ${user.sub}, ${id}, ${pkg.id}, ${sco.identifier})
        on conflict (user_id, package_id, sco) do update set updated_at = scorm_attempts.updated_at
        returning *
      `;
      const a = attempt!;
      const token = signMediaToken(config.keys.media, pkg.id, user.tid, 4 * 3600, "scorm");
      const cmi: Record<string, string> = {
        "cmi._version": "3.4",
        "cmi.core.student_id": user.sub,
        "cmi.core.student_name": user.name,
        "cmi.core.lesson_status": a.lessonStatus,
        "cmi.core.lesson_location": a.lessonLocation,
        "cmi.core.entry": a.commits > 0 ? "resume" : "ab-initio",
        "cmi.core.credit": "credit",
        "cmi.core.lesson_mode": "normal",
        "cmi.core.total_time": hhmmss(a.totalSeconds),
        "cmi.suspend_data": a.suspendData,
        "cmi.launch_data": "",
        ...(a.scoreRaw !== null ? { "cmi.core.score.raw": String(num(a.scoreRaw)) } : {}),
        ...(a.scoreMin !== null ? { "cmi.core.score.min": String(num(a.scoreMin)) } : {}),
        ...(a.scoreMax !== null ? { "cmi.core.score.max": String(num(a.scoreMax)) } : {}),
        ...(sco.masteryScore !== null ? { "cmi.student_data.mastery_score": String(sco.masteryScore) } : {}),
      };
      return {
        attemptId: a.id,
        capability: capabilityOf(a.id),
        contentOrigin: content!.origin,
        // Through the content host's session page, which sets its media cookie first (ADR 0337).
        launchUrl: contentSessionUrl(
          content!.origin,
          ticket,
          `/scorm/${token}/__launch?sco=${encodeURIComponent(sco.identifier)}`,
        ),
        cmi,
        scos: pkg.scos.map((s) => ({ identifier: s.identifier, title: s.title })),
        sco: sco.identifier,
      };
    });
  });
}

/** What the package reports, and the attempts the player shows. */
function registerCommits(app: FastifyInstance, { sql, authed, capabilityHolds }: ScormContext) {
  /** What the package reported (LMSCommit / LMSFinish), relayed by the learning player. */
  app.put("/v1/scorm/attempts/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(Commit, req.body);
    if (!capabilityHolds(id, body.capability))
      throw new HttpError(403, "forbidden", "this attempt belongs to another launch");
    const user = req.user;
    const attempt = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [a] = await tx<
        AttemptRow[]
      >`select * from scorm_attempts where id = ${id} and user_id = ${user.sub} for update`;
      if (!a) throw notFound("attempt");
      const ctx = await studyable(tx, user, a.learningObjectId);
      const v = body.values;
      const [pkg] = await tx<
        { scos: { identifier: string; masteryScore: number | null }[] }[]
      >`select scos from scorm_packages where id = ${a.packageId}`;
      const mastery = pkg?.scos.find((s) => s.identifier === a.sco)?.masteryScore ?? null;
      const score = (k: string) => {
        if (v[k] === undefined) return undefined;
        const n = Number(v[k]);
        return v[k] === "" || Number.isNaN(n) ? null : Math.max(-99999, Math.min(99999, n));
      };
      const raw = score("cmi.core.score.raw");
      const status = commitStatus(a, v, mastery, raw);
      const session = body.finish
        ? Math.max(body.sessionSeconds, scormSeconds(v["cmi.core.session_time"] ?? "") ?? 0)
        : 0;
      const done = status === "completed" || status === "passed";
      const [updated] = await tx<AttemptRow[]>`
        update scorm_attempts set
          lesson_status = ${status},
          score_raw = ${raw === undefined ? tx`score_raw` : raw},
          score_min = ${score("cmi.core.score.min") === undefined ? tx`score_min` : score("cmi.core.score.min")!},
          score_max = ${score("cmi.core.score.max") === undefined ? tx`score_max` : score("cmi.core.score.max")!},
          lesson_location = ${v["cmi.core.lesson_location"] === undefined ? tx`lesson_location` : v["cmi.core.lesson_location"].slice(0, 255)},
          suspend_data = ${v["cmi.suspend_data"] === undefined ? tx`suspend_data` : v["cmi.suspend_data"].slice(0, 4096)},
          total_seconds = total_seconds + ${session},
          commits = commits + 1,
          updated_at = now(),
          completed_at = case when ${done} then coalesce(completed_at, now()) else completed_at end
        where id = ${id}
        returning *
      `;
      await tx`
        insert into scorm_commits (tenant_id, attempt_id, lesson_status, score_raw, session_seconds)
        values (${user.tid}, ${id}, ${status}, ${updated!.scoreRaw}, ${session})
      `;
      // The item is done when every unit of its current package is completed or passed.
      if (done) {
        const [open] = await tx`
          select 1 from scorm_packages p, jsonb_array_elements(p.scos) s
          where p.id = ${a.packageId} and not exists (
            select 1 from scorm_attempts t where t.package_id = p.id and t.user_id = ${user.sub} and t.sco = s->>'identifier'
              and t.lesson_status in ('completed', 'passed'))
          limit 1
        `;
        if (!open) await complete(tx, user, ctx);
      }
      return updated!;
    });
    return { attempt: toAttempt(attempt) };
  });

  /** The learner's attempts at an item (for the player), or a trainer's view of one person. */
  app.get("/v1/learning-objects/:id/scorm/attempts", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const rows = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await studyable(tx, user, id);
      return tx<
        AttemptRow[]
      >`select * from scorm_attempts where learning_object_id = ${id} and user_id = ${user.sub} order by started_at`;
    });
    return { attempts: rows.map(toAttempt) };
  });
}
