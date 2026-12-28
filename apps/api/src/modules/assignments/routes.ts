/** Assessed submissions (ADR 0051): learners hand in work, trainers grade it in a queue. */
import { mayViewMedia } from "../../media/viewer.js";
import { checkStoredUpload, declaredAi } from "../../media/uploads.js";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import {
  AssignmentContent,
  COURSE_FILE_MAX_BYTES,
  COURSE_FILE_TYPES,
  GradeSubmissionRequest,
  SubmitAssignmentRequest,
  type Role,
  type SubmissionView,
} from "@academy/contracts";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { audit } from "../../compliance/audit.js";
import type { Config } from "../../config.js";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { personRestrictedError, requireUnrestricted, restricts } from "../../policy/person-rights.js";
import { signMediaToken, verifyMediaToken } from "../../media/tokens.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { complete, studyable } from "../learning/routes.js";
import type { Mailer } from "../../mail/mailer.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { deliverNotification, recordNotification } from "../notifications/notify.js";
import { warnIgnored } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const LINK_SECONDS = 12 * 3600;
const extOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? "";
/** Where a learner's file for an item lives; a token for it proves the upload was theirs. */
// Per person first, so erasing a person removes their files with one prefix.
const fileKey = (tenantId: string, loId: string, userId: string, fileId: string) =>
  `assignments/${tenantId}/${userId}/${loId}/${fileId}`;

interface Row {
  id: string;
  learningObjectId: string;
  userId: string;
  attempt: number;
  body: string;
  fileName: string | null;
  fileKey: string | null;
  fileSize: string | null;
  fileAiGenerated: boolean;
  submittedAt: Date;
  status: SubmissionView["status"];
  rubricScores: Record<string, number> | null;
  points: string | null;
  maxPoints: string | null;
  feedback: string;
  gradedAt: Date | null;
  learnerName?: string;
  learnerEmail?: string;
  itemTitle?: string;
  courseId?: string;
  courseTitle?: string;
}

const SELECT = (tx: Tx) => tx`
  select s.*, u.name as learner_name, u.email as learner_email, lo.title as item_title, c.id as course_id, c.title as course_title
  from assignment_submissions s
  join users u on u.id = s.user_id
  join learning_objects lo on lo.id = s.learning_object_id
  join course_modules m on m.id = lo.module_id
  -- The course it was handed in for: a lesson of another course belongs to the course that links it (ADR 0559).
  join courses c on c.id = coalesce(s.course_id, m.course_id)
`;

/**
 * The learner as claims, and the assignment as they saw it: through a course that links it, its frozen version
 * (ADR 0559); the current one when they can't open it any more.
 */
async function asTheLearnerSawIt(tx: Tx, tenantId: string, userId: string, learningObjectId: string) {
  const [learner] = await tx<
    { name: string; email: string; roles: Role[] }[]
  >`select name, email, roles from users where id = ${userId}`;
  const learnerClaims = { sub: userId, tid: tenantId, ...learner! } as Claims;
  const seen = await studyable(tx, learnerClaims, learningObjectId).catch(
    warnIgnored(
      "assignments.studyable",
      "whether the learner can study the item couldn't be read: it counts as not studyable",
      null,
    ),
  );
  const [own] = seen
    ? [seen.learningObject]
    : await tx<{ content: unknown }[]>`select content from learning_objects where id = ${learningObjectId}`;
  return { learnerClaims, content: AssignmentContent.parse(own!.content) };
}

/** The services the assignment routes use. */
interface AssignmentDeps {
  sql: Sql;
  store: ObjectStore;
  config: Config;
  hub: RealtimeHub;
  mailer: Mailer;
}

/** Accepts raw file bodies and builds what the assignment route groups share, once per registration. */
function assignmentContext(app: FastifyInstance, { sql, store, config, hub, mailer }: AssignmentDeps) {
  app.addContentTypeParser(
    "application/octet-stream",
    (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) => done(null, payload),
  );
  const authed = { preHandler: [app.authenticate] };
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };
  const fileLink = (key: string, tenantId: string) =>
    `/v1/submission-files/${signMediaToken(config.keys.media, key, tenantId, LINK_SECONDS, "submission_file")}`;

  const view = (r: Row, forStaff: boolean, tenantId: string): SubmissionView => ({
    id: r.id,
    learningObjectId: r.learningObjectId,
    attempt: r.attempt,
    text: r.body,
    file:
      r.fileKey && r.fileName
        ? {
            name: r.fileName,
            sizeBytes: Number(r.fileSize ?? 0),
            url: fileLink(r.fileKey, tenantId),
            ...(r.fileAiGenerated ? { aiGenerated: true } : {}),
          }
        : null,
    submittedAt: r.submittedAt.toISOString(),
    status: r.status,
    rubricScores: r.rubricScores,
    points: r.points === null ? null : Number(r.points),
    maxPoints: r.maxPoints === null ? null : Number(r.maxPoints),
    feedback: r.feedback,
    gradedAt: r.gradedAt?.toISOString() ?? null,
    ...(forStaff
      ? {
          learner: { id: r.userId, name: r.learnerName ?? "", email: r.learnerEmail ?? "" },
          item: {
            id: r.learningObjectId,
            title: r.itemTitle ?? "",
            courseId: r.courseId ?? "",
            courseTitle: r.courseTitle ?? "",
          },
        }
      : {}),
  });

  /** Trainers see the submissions of courses they made; administrators all of the organisation's. */
  const staffScope = (tx: Tx, user: Claims) => (can(user, "manageOrg") ? tx`` : tx`and c.created_by = ${user.sub}`);

  async function assignmentOf(tx: Tx, user: Claims, id: string) {
    const ctx = await studyable(tx, user, id);
    if (ctx.learningObject.type !== "assignment")
      throw new HttpError(400, "not_assignment", "this learning object is not an assignment");
    return { ctx, content: AssignmentContent.parse(ctx.learningObject.content) };
  }
  return { sql, store, config, hub, mailer, authed, teaching, view, staffScope, assignmentOf };
}

type AssignmentContext = ReturnType<typeof assignmentContext>;

/** A learner uploads the file for their next submission. */
function registerSubmissionFileRoutes(app: FastifyInstance, shared: AssignmentContext): void {
  const { sql, store, config, authed, assignmentOf } = shared;
  /** A file for the next submission: the raw bytes, its name in X-File-Name. Answers a token to submit with. */
  app.post(
    "/v1/learning-objects/:id/submissions/file",
    { ...authed, bodyLimit: COURSE_FILE_MAX_BYTES + 1024 },
    async (req, reply) => {
      const { id } = IdParams.parse(req.params);
      // Course work is processing of the person's data: not while they restrict it (ADR 0297).
      await requireUnrestricted(sql, req.user, "coursework");
      const user = req.user;
      let name: string;
      try {
        name = decodeURIComponent(String(req.headers["x-file-name"] ?? ""))
          .trim()
          .slice(0, 200);
      } catch {
        name = "";
      }
      if (!name || !COURSE_FILE_TYPES[extOf(name)])
        throw new HttpError(415, "unsupported_file", "this kind of file can't be added");
      if (!(req.body instanceof Readable))
        throw new HttpError(415, "unsupported_media_type", "send the file as application/octet-stream");
      const { content } = await withTenant(sql, { tenantId: user.tid }, (tx) => assignmentOf(tx, user, id));
      if (!content.allowFile) throw new HttpError(400, "assignment_no_file", "this assignment takes no file");
      const key = fileKey(user.tid, id, user.sub, randomUUID());
      let bytes: number;
      try {
        ({ bytes } = await store.put(key, req.body, { maxBytes: COURSE_FILE_MAX_BYTES }));
      } catch (err) {
        if (err instanceof TooLargeError) throw new HttpError(413, "file_too_large", "files may be at most 100 MB");
        throw err;
      }
      // Made by a model? What the learner says, and what the file itself carries (ADR 0317).
      const checked = await checkStoredUpload({ config, store }, key, bytes, declaredAi(req.headers));
      bytes = checked.bytes;
      const token = signMediaToken(
        config.keys.media,
        `${key}|${encodeURIComponent(name)}|${bytes}|${checked.ai ? "ai" : ""}`,
        user.tid,
        24 * 3600,
        "submission_file",
      );
      return reply.code(201).send({ fileToken: token, name, sizeBytes: bytes });
    },
  );
}

/** A learner hands in a submission and lists their own. */
function registerSubmissionRoutes(app: FastifyInstance, shared: AssignmentContext): void {
  const { sql, config, authed, view, assignmentOf } = shared;
  app.post("/v1/learning-objects/:id/submissions", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    // Course work is processing of the person's data: not while they restrict it (ADR 0297).
    await requireUnrestricted(sql, req.user, "coursework");
    const body = parseBody(SubmitAssignmentRequest, req.body);
    const user = req.user;
    let file: { key: string; name: string; size: number; ai: boolean } | null = null;
    if (body.fileToken) {
      const claims = verifyMediaToken(config.keys.media, body.fileToken, "submission_file");
      const [key, name, size, ai] = (claims?.a ?? "").split("|");
      // Only a file the caller uploaded for this item.
      if (!claims || claims.t !== user.tid || !key?.startsWith(fileKey(user.tid, id, user.sub, "")))
        throw new HttpError(400, "assignment_file_invalid", "upload the file again");
      file = { key, name: decodeURIComponent(name ?? ""), size: Number(size ?? 0), ai: ai === "ai" };
    }
    const submission = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const { ctx, content } = await assignmentOf(tx, user, id);
      const text = body.text.trim();
      if (text && !content.allowText)
        throw new HttpError(400, "assignment_no_text", "this assignment takes a file only");
      if (!text && !file) throw new HttpError(400, "assignment_empty", "hand in text or a file");
      await tx`select id from learning_objects where id = ${id} for update`;
      const [prev] = await tx<{ attempt: number; status: string }[]>`
        select attempt, status from assignment_submissions where learning_object_id = ${id} and user_id = ${user.sub} order by attempt desc limit 1
      `;
      if (prev?.status === "submitted")
        throw new HttpError(409, "assignment_waiting", "your submission is waiting to be graded");
      if (prev?.status === "passed") throw new HttpError(409, "assignment_passed", "this assignment is already passed");
      const [row] = await tx<{ id: string }[]>`
        insert into assignment_submissions (tenant_id, learning_object_id, user_id, attempt, body, file_name, file_key, file_size, file_ai_generated, course_id)
        values (${user.tid}, ${id}, ${user.sub}, ${(prev?.attempt ?? 0) + 1}, ${text}, ${file?.name ?? null}, ${file?.key ?? null}, ${file?.size ?? null}, ${file?.ai ?? false}, ${ctx.courseId})
        returning id
      `;
      const [r] = await tx<Row[]>`${SELECT(tx)} where s.id = ${row!.id}`;
      return view(r!, false, user.tid);
    });
    return reply.code(201).send({ submission });
  });

  app.get("/v1/learning-objects/:id/submissions", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const rows = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      await assignmentOf(tx, user, id);
      return tx<
        Row[]
      >`${SELECT(tx)} where s.learning_object_id = ${id} and s.user_id = ${user.sub} order by s.attempt desc`;
    });
    return { submissions: rows.map((r) => view(r, false, user.tid)) };
  });
}

/** Trainers' queue of submissions to grade, and grading one. */
function registerGradingRoutes(app: FastifyInstance, shared: AssignmentContext): void {
  const { sql, config, hub, mailer, teaching, view, staffScope } = shared;
  /** Submissions waiting to be graded, oldest first. */
  app.get("/v1/assignments/queue", teaching, async (req) => {
    const user = req.user;
    const rows = await withTenant(
      sql,
      { tenantId: user.tid },
      (tx) => tx<Row[]>`
      ${SELECT(tx)} where s.status = 'submitted' ${staffScope(tx, user)} order by s.submitted_at limit 200
    `,
    );
    return { submissions: rows.map((r) => view(r, true, user.tid)) };
  });

  app.post("/v1/submissions/:id/grade", teaching, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(GradeSubmissionRequest, req.body);
    const user = req.user;
    const { submission, notice } = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [r] = await tx<Row[]>`${SELECT(tx)} where s.id = ${id} ${staffScope(tx, user)} for update of s`;
      if (!r) throw notFound("submission");
      // Grading is processing of the learner's course work: not while they restrict it (ADR 0297).
      if (await restricts(tx, r.userId, "coursework")) throw personRestrictedError("coursework");
      if (r.status !== "submitted") throw new HttpError(409, "submission_graded", "this submission was already graded");
      const { learnerClaims, content } = await asTheLearnerSawIt(tx, user.tid, r.userId, r.learningObjectId);
      const max = content.rubric.reduce((n, c) => n + c.maxPoints, 0);
      const scores: Record<string, number> = {};
      for (const c of content.rubric) {
        const p = body.rubricScores[c.id] ?? 0;
        if (p > c.maxPoints)
          throw new HttpError(400, "validation_failed", `rubricScores.${c.id}: at most ${c.maxPoints}`);
        scores[c.id] = p;
      }
      const points = content.rubric.length ? Object.values(scores).reduce((n, p) => n + p, 0) : null;
      // With a pass mark, the points decide; returning it asks for changes without a verdict.
      let status: Row["status"] =
        body.decision === "return" ? "returned" : body.decision === "pass" ? "passed" : "failed";
      if (body.decision !== "return" && content.passPoints !== null && points !== null)
        status = points >= content.passPoints ? "passed" : "failed";
      await tx`
        update assignment_submissions set status = ${status}, rubric_scores = ${content.rubric.length ? tx.json(scores) : null},
          points = ${points}, max_points = ${content.rubric.length ? max : null}, feedback = ${body.feedback.trim()},
          graded_by = ${user.sub}, graded_at = now()
        where id = ${id}
      `;
      if (status === "passed")
        await complete(tx, learnerClaims, await studyable(tx, learnerClaims, r.learningObjectId));
      await audit(tx, {
        tenantId: user.tid,
        actorId: user.sub,
        action: "submission.graded",
        target: `submission:${id}`,
        details: { status, points },
      });
      // The learner hears of it in their own notifications and, unless switched off, by email (ADR 0425).
      const notice = await recordNotification(tx, {
        tenantId: user.tid,
        userId: r.userId,
        kind: "submission_graded",
        data: {
          verdict: status as "passed" | "failed" | "returned",
          title: r.itemTitle ?? "",
          courseTitle: r.courseTitle ?? null,
          path: `/learn/${r.courseId}/${r.learningObjectId}`,
        },
      });
      const [after] = await tx<Row[]>`${SELECT(tx)} where s.id = ${id}`;
      return { submission: view(after!, true, user.tid), notice };
    });
    void deliverNotification({ sql, hub, mailer, config, log: app.log }, notice).catch((err: unknown) =>
      app.log.error({ err }, "grading notification failed"),
    );
    return { submission };
  });
}

/** A submitted file through its signed link. */
function registerSubmittedFileRoutes(app: FastifyInstance, shared: AssignmentContext): void {
  const { sql, store, config } = shared;
  /** A submitted file through its link, signed in (ADR 0337: the link and the session; it expires). */
  app.get("/v1/submission-files/:token", { preHandler: [app.signedInMedia] }, async (req, reply) => {
    const { token } = req.params as { token: string };
    const claims = verifyMediaToken(config.keys.media, token, "submission_file");
    if (!claims || !claims.a.startsWith(`assignments/${claims.t}/`))
      return reply.code(403).send({ error: "forbidden", message: "invalid or expired link" });
    if (!(await mayViewMedia(sql, req.mediaViewer, claims, "submission_file")))
      return reply.code(403).send({ error: "forbidden", message: "this link is for people of its organisation" });
    const [r] = await withTenant(
      sql,
      { tenantId: claims.t },
      (tx) => tx<{ fileName: string }[]>`select file_name from assignment_submissions where file_key = ${claims.a}`,
    );
    if (!r) return reply.code(404).send({ error: "not_found", message: "not found" });
    const stream = await store.get(claims.a);
    if (!stream) return reply.code(404).send({ error: "not_found", message: "not found" });
    return reply
      .header("content-type", COURSE_FILE_TYPES[extOf(r.fileName)] ?? "application/octet-stream")
      .header("content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(r.fileName)}`)
      .header("x-content-type-options", "nosniff")
      .send(stream);
  });
}

/**
 * Assessed submissions (ADR 0051): learners hand in text and/or a file; the course's trainers
 * (and administrators) grade them in a queue, against the item's rubric, with feedback; passed
 * completes the item, a returned or failed one can be handed in again.
 */
export async function assignmentRoutes(app: FastifyInstance, deps: AssignmentDeps) {
  const shared = assignmentContext(app, deps);
  registerSubmissionFileRoutes(app, shared);
  registerSubmissionRoutes(app, shared);
  registerGradingRoutes(app, shared);
  registerSubmittedFileRoutes(app, shared);
}
