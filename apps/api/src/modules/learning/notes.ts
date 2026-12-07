import type { FastifyInstance } from "fastify";
import { trashInOrganisation } from "../../trash/trash.js";
import { z } from "zod";
import {
  CreateNoteRequest,
  UpdateNoteRequest,
  richDocFromText,
  type LearnerNote,
  type MyNote,
  type RichNode,
} from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { notFound, parseBody } from "../../errors.js";
import type { Keyring } from "../../crypto/keyring.js";
import { studyable } from "./routes.js";

const IdParams = z.object({ id: z.uuid() });
const F_DOC = "learner_notes.doc";
const EMPTY: RichNode = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "[encrypted; key unavailable]" }] }],
};

interface NoteRow {
  id: string;
  courseId: string;
  courseTitle: string;
  learningObjectId: string;
  learningObjectTitle: string;
  slide: number | null;
  positionMs: number | null;
  doc: unknown;
  createdAt: Date;
  updatedAt: Date;
}

/** Learners' own notes on lessons: only the author ever sees them. */
export async function noteRoutes(app: FastifyInstance, { sql, keyring }: { sql: Sql; keyring: Keyring }) {
  const authed = { preHandler: [app.authenticate] };

  const toNote = async (tx: Tx, tenantId: string, r: NoteRow): Promise<LearnerNote> => ({
    id: r.id,
    courseId: r.courseId,
    learningObjectId: r.learningObjectId,
    learningObjectTitle: r.learningObjectTitle,
    slide: r.slide,
    positionMs: r.positionMs,
    doc: await keyring.openJson<RichNode>(tx, tenantId, F_DOC, r.doc).catch(() => EMPTY),
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  });

  const rows = (tx: Tx, userId: string, where: { courseId?: string; id?: string }) => tx<NoteRow[]>`
    select n.id, n.course_id, c.title as course_title, n.learning_object_id, lo.title as learning_object_title, n.slide, n.position_ms, n.doc,
           n.created_at, n.updated_at
    from learner_notes n
    join courses c on c.id = n.course_id
    join learning_objects lo on lo.id = n.learning_object_id
    join course_modules m on m.id = lo.module_id
    where n.user_id = ${userId}
      ${where.courseId ? tx`and n.course_id = ${where.courseId}` : tx``}
      ${where.id ? tx`and n.id = ${where.id}` : tx``}
    order by ${where.courseId || where.id ? tx`` : tx`c.title, n.course_id,`} m.position, lo.position, n.slide nulls first, n.position_ms nulls first, n.created_at
  `;

  /** My notes in a course, in course order. */
  app.get("/v1/courses/:id/notes", authed, async (req): Promise<{ notes: LearnerNote[] }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => ({
      notes: await Promise.all((await rows(tx, user.sub, { courseId: id })).map((r) => toNote(tx, user.tid, r))),
    }));
  });

  /**
   * All my notes, course by course, also on courses I can no longer open: they stay mine. Notes are
   * sealed, so searching them happens in the browser.
   */
  app.get("/v1/me/notes", authed, async (req): Promise<{ notes: MyNote[] }> => {
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => ({
      notes: await Promise.all(
        (await rows(tx, user.sub, {})).map(async (r) => ({
          ...(await toNote(tx, user.tid, r)),
          courseTitle: r.courseTitle,
        })),
      ),
    }));
  });

  app.post("/v1/notes", authed, async (req, reply) => {
    const body = parseBody(CreateNoteRequest, req.body);
    const user = req.user;
    const note = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const ctx = await studyable(tx, user, body.learningObjectId);
      const [row] = await tx<{ id: string }[]>`
        insert into learner_notes (tenant_id, user_id, course_id, learning_object_id, slide, position_ms, doc)
        values (${user.tid}, ${user.sub}, ${ctx.courseId}, ${body.learningObjectId}, ${body.slide ?? null}, ${body.positionMs ?? null},
                ${tx.json(await keyring.sealJson(tx, user.tid, F_DOC, body.doc ?? richDocFromText(body.text!)))})
        returning id
      `;
      const [created] = await rows(tx, user.sub, { id: row!.id });
      return toNote(tx, user.tid, created!);
    });
    return reply.status(201).send({ note });
  });

  app.patch("/v1/notes/:id", authed, async (req): Promise<{ note: LearnerNote }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateNoteRequest, req.body);
    const user = req.user;
    return withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const updated = await tx`
        update learner_notes set doc = ${tx.json(await keyring.sealJson(tx, user.tid, F_DOC, body.doc ?? richDocFromText(body.text!)))}, updated_at = now()
        where id = ${id} and user_id = ${user.sub}
      `;
      if (!updated.count) throw notFound("note");
      const [row] = await rows(tx, user.sub, { id });
      return { note: await toNote(tx, user.tid, row!) };
    });
  });

  app.delete("/v1/notes/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    // To the person's trash (ADR 0325): only they restore it, for 30 days.
    const found = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const [n] = await tx<{ title: string }[]>`
        select coalesce(nullif(lo.title, ''), c.title, '') as title from learner_notes n
        left join learning_objects lo on lo.id = n.learning_object_id left join courses c on c.id = n.course_id
        where n.id = ${id} and n.user_id = ${user.sub}`;
      if (!n) return false;
      await trashInOrganisation(tx, {
        tenantId: user.tid,
        kind: "note",
        itemId: id,
        title: n.title,
        ownerUserId: user.sub,
        deletedBy: user.sub,
        scope: "personal",
      });
      return true;
    });
    if (!found) throw notFound("note");
    return { ok: true };
  });
}
