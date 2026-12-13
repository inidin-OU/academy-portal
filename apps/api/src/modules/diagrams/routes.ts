/**
 * The diagram routes: the organisation's diagrams, listed, made, opened, saved and moved to the trash, the files
 * attached to their nodes, and the check for course items that show one.
 */
import { checkStoredUpload, declaredAi } from "../../media/uploads.js";
import { trashInOrganisation } from "../../trash/trash.js";
import type { ContentCredentialsConfig } from "../../media/provenance.js";
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from "fastify";
import type { Readable } from "node:stream";
import { z } from "zod";
import { CreateDiagramRequest, UpdateDiagramRequest, type DiagramUse } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { can, requirePermission, type Claims } from "../../auth/plugin.js";
import { TooLargeError, type ObjectStore } from "../../storage/store.js";
import { inCourseVersion } from "../catalog/repo.js";
import { diagramFile, sendDiagramFile } from "./files.js";
import {
  content,
  diagramJson,
  diagramSums,
  EMPTY_DIAGRAM,
  load,
  SELECT,
  toFile,
  toSummary,
  view,
  type DiagramRow as Row,
  type FileRow,
} from "./load.js";

const IdParams = z.object({ id: z.uuid() });
const FileParams = z.object({ id: z.uuid(), fileId: z.uuid() });
/** 2000 nodes with long labels stay well below this. */
const MAX_DOC_BYTES = 5 * 1024 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;

/** Course items that show a diagram. */
async function usesOf(tx: Tx, ids: string[]): Promise<Map<string, DiagramUse[]>> {
  const out = new Map<string, DiagramUse[]>();
  if (!ids.length) return out;
  const rows = await tx<(DiagramUse & { diagramId: string })[]>`
    select lo.content ->> 'diagramId' as diagram_id, lo.id as learning_object_id, lo.title, c.id as course_id, c.title as course_title
    from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
    where lo.type = 'diagram' and lo.content ->> 'diagramId' in ${tx(ids)}
    order by c.title, lo.title
  `;
  for (const { diagramId, ...use } of rows) out.set(diagramId, [...(out.get(diagramId) ?? []), use]);
  return out;
}

/**
 * Trainers see every diagram; learners only one that a diagram lesson or a quiz question (ADR 0594) of a published course
 * they may take shows.
 */
async function maySee(tx: Tx, user: Claims, id: string): Promise<boolean> {
  if (can(user, "teach")) return true;
  const [ok] = await tx`
    select 1 from learning_objects lo join course_modules m on m.id = lo.module_id join courses c on c.id = m.course_id
    where (lo.type = 'diagram' and lo.content ->> 'diagramId' = ${id}
           -- A quiz question showing it (ADR 0594).
           or lo.type = 'quiz'
              and jsonb_path_exists(lo.content, '$.questions[*].media.diagramId ? (@ == $id)', jsonb_build_object('id', ${id}::text)))
      and c.status = 'published' and course_access(c.id, ${user.sub})
    limit 1
  `;
  return Boolean(ok);
}

const folder = (tenantId: string, diagramId: string) => `diagrams/${tenantId}/${diagramId}`;

/** A file name as given by the browser, without folders or control characters. */
const cleanName = (raw: string | undefined) => {
  let name = "";
  try {
    name = decodeURIComponent(raw ?? "");
  } catch {
    /* not valid percent-encoding: no name */
  }
  name = name
    .split(/[\\/]/)
    .pop()!
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 255);
  return name || "file";
};

/**
 * Diagrams for trainers: the organisation's mind maps, flowcharts, Kanban boards and the rest, each a
 * document the editor saves as it changes, with files attached to its nodes.
 */
export async function diagramRoutes(
  app: FastifyInstance,
  { sql, store, config }: { sql: Sql; store: ObjectStore; config: ContentCredentialsConfig },
) {
  const authed = { preHandler: [app.authenticate] };
  const authoring = { preHandler: [app.authenticate, requirePermission("teach")] };
  // Files arrive as they are (any type); JSON keeps its own parser.
  app.addContentTypeParser("*", (_req: FastifyRequest, payload: Readable, done: (err: null, body: Readable) => void) =>
    done(null, payload),
  );
  const ctx: DiagramContext = { sql, store, config, authed, authoring };
  registerDiagramLibrary(app, ctx);
  registerDiagramEditing(app, ctx);
  registerDiagramFiles(app, ctx);
}

/** What the parts of the diagram routes share: the dependencies and the guards, built once per registration. */
type DiagramContext = {
  sql: Sql;
  store: ObjectStore;
  config: ContentCredentialsConfig;
  authed: { preHandler: preHandlerHookHandler[] };
  authoring: { preHandler: preHandlerHookHandler[] };
};

/** The list of diagrams, what nodes can point to, a new diagram, and one diagram for those who may see it. */
function registerDiagramLibrary(app: FastifyInstance, ctx: DiagramContext) {
  const { sql, authed, authoring } = ctx;
  app.get("/v1/diagrams", authoring, async (req) => {
    const diagrams = await withTenant(sql, { tenantId: req.user.tid }, async (tx) => {
      const rows = await tx<Row[]>`${SELECT(tx, false)} order by d.updated_at desc limit 500`;
      const uses = await usesOf(
        tx,
        rows.map((r) => r.id),
      );
      return rows.map((r) => toSummary(r, uses.get(r.id) ?? []));
    });
    return { diagrams };
  });

  /** What nodes can point to: the organisation's courses, ready recordings, whiteboards and presentations. */
  app.get("/v1/diagrams/content", authoring, async (req) => ({
    content: await withTenant(sql, { tenantId: req.user.tid }, (tx) => content(tx)),
  }));

  app.post("/v1/diagrams", { ...authoring, bodyLimit: MAX_DOC_BYTES }, async (req, reply) => {
    const body = parseBody(CreateDiagramRequest, req.body);
    const { tid: tenantId, sub: userId } = req.user;
    const doc = body.doc ?? EMPTY_DIAGRAM;
    const { cost, budget } = diagramSums(doc);
    const diagram = await withTenant(sql, { tenantId }, async (tx) => {
      const [{ id }] = (await tx`
        insert into diagrams (tenant_id, title, type, doc, total_cost, total_budget, created_by)
        values (${tenantId}, ${body.title}, ${body.type}, ${diagramJson(tx, doc)}, ${cost}, ${budget}, ${userId})
        returning id
      `) as unknown as [{ id: string }];
      return view(tx, (await load(tx, id))!, []);
    });
    return reply.status(201).send({ diagram });
  });

  app.get("/v1/diagrams/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const diagram = await withTenant(sql, { tenantId: user.tid }, async (tx) => {
      const r = await load(tx, id);
      if (!r || !(await maySee(tx, user, id))) return null;
      return view(tx, r, can(user, "teach") ? ((await usesOf(tx, [id])).get(id) ?? []) : []);
    });
    if (!diagram) throw notFound("diagram");
    return { diagram };
  });
}

/** Saving a diagram and moving it to the trash. */
function registerDiagramEditing(app: FastifyInstance, ctx: DiagramContext) {
  const { sql, authoring } = ctx;
  /** Answers with the summary: the editor saves often, and it has the document already. */
  app.patch("/v1/diagrams/:id", { ...authoring, bodyLimit: MAX_DOC_BYTES }, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateDiagramRequest, req.body);
    const sums = body.doc ? diagramSums(body.doc) : null;
    const tenantId = req.user.tid;
    const diagram = await withTenant(sql, { tenantId }, async (tx) => {
      const [hit] = await tx`
        update diagrams set
          title = coalesce(${body.title ?? null}, title),
          doc = coalesce(${body.doc ? diagramJson(tx, body.doc) : null}::jsonb, doc),
          total_cost = ${sums ? tx`${sums.cost}` : tx`total_cost`},
          total_budget = ${sums ? tx`${sums.budget}` : tx`total_budget`},
          updated_at = now()
        where id = ${id}
        returning id
      `;
      if (!hit) throw notFound("diagram");
      const usedIn = (await usesOf(tx, [id])).get(id) ?? [];
      // Courses that show the diagram get their search index rebuilt (its texts are searchable).
      if (body.doc) {
        for (const courseId of new Set(usedIn.map((u) => u.courseId)))
          await appendEvent(tx, tenantId, "course.updated", { courseId }, `courses/${courseId}`);
      }
      return toSummary((await load(tx, id, false))!, usedIn);
    });
    return { diagram };
  });

  /** Moves the diagram to the trash, unless a course shows it (ADR 0325); its files go when it is deleted for good. */
  app.delete("/v1/diagrams/:id", authoring, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const tenantId = req.user.tid;
    await withTenant(sql, { tenantId }, async (tx) => {
      if (!(await load(tx, id, false))) throw notFound("diagram");
      if ((await usesOf(tx, [id])).get(id)?.length)
        throw new HttpError(409, "in_use", "this diagram is used in a course; remove it there first");
      if (await inCourseVersion(tx, id))
        throw new HttpError(
          409,
          "in_course_version",
          "a recorded course version holds this; it is kept as evidence of what was learned",
        );
      const [d] = await tx<
        { title: string; createdBy: string | null }[]
      >`select title, created_by from diagrams where id = ${id}`;
      await trashInOrganisation(tx, {
        tenantId,
        kind: "diagram",
        itemId: id,
        title: d!.title,
        ownerUserId: d!.createdBy,
        deletedBy: req.user.sub,
        scope: "organisation",
      });
    });
    return reply.status(204).send();
  });
}

/** The files attached to a diagram's nodes: uploaded, served and deleted. */
function registerDiagramFiles(app: FastifyInstance, ctx: DiagramContext) {
  const { sql, store, config, authed, authoring } = ctx;
  /** Takes one file as the raw body (sent as octet-stream); its name and type come in `x-filename` (URL-encoded) and `x-file-type`. */
  app.post("/v1/diagrams/:id/files", { ...authoring, bodyLimit: MAX_FILE_BYTES + 1024 }, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { tid: tenantId, sub: userId } = req.user;
    if (!(await withTenant(sql, { tenantId }, (tx) => load(tx, id, false)))) throw notFound("diagram");
    const fileId = crypto.randomUUID();
    const key = `${folder(tenantId, id)}/${fileId}`;
    const filename = cleanName(req.headers["x-filename"] as string | undefined);
    const contentType =
      String(req.headers["x-file-type"] || "application/octet-stream")
        .split(";")[0]!
        .trim()
        .slice(0, 100) || "application/octet-stream";
    let bytes: number;
    try {
      ({ bytes } = await store.put(key, req.body as Readable, { maxBytes: MAX_FILE_BYTES }));
    } catch (err) {
      if (err instanceof TooLargeError) throw new HttpError(413, "too_large", "files can be at most 50 MB");
      throw err;
    }
    // Made by a model? What the uploader says, and what the file itself carries (ADR 0317).
    const checked = await checkStoredUpload({ config, store }, key, bytes, declaredAi(req.headers));
    bytes = checked.bytes;
    try {
      const [row] = await withTenant(
        sql,
        { tenantId },
        (tx) => tx<FileRow[]>`
        insert into diagram_files (id, tenant_id, diagram_id, filename, content_type, size_bytes, storage_key, created_by, ai_generated)
        values (${fileId}, ${tenantId}, ${id}, ${filename}, ${contentType}, ${bytes}, ${key}, ${userId}, ${checked.ai})
        returning *
      `,
      );
      return reply.status(201).send({ file: toFile(row!) });
    } catch (err) {
      await store.deletePrefix(key);
      throw err;
    }
  });

  /** Learners get the files of diagrams their courses show. */
  app.get("/v1/diagrams/:id/files/:fileId", authed, async (req, reply) => {
    const { id, fileId } = FileParams.parse(req.params);
    const user = req.user;
    const file = await withTenant(sql, { tenantId: user.tid }, async (tx) =>
      (await maySee(tx, user, id)) ? diagramFile(tx, id, fileId) : undefined,
    );
    return sendDiagramFile(store, reply, file);
  });

  app.delete("/v1/diagrams/:id/files/:fileId", authoring, async (req, reply) => {
    const { id, fileId } = FileParams.parse(req.params);
    const [file] = await withTenant(
      sql,
      { tenantId: req.user.tid },
      (tx) =>
        tx<
          FileRow[]
        >`delete from diagram_files where id = ${fileId} and diagram_id = ${id} and diagram_id in (select d.id from diagrams d) returning *`,
    );
    if (!file) throw notFound("file");
    await store.deletePrefix(file.storageKey);
    return reply.status(204).send();
  });
}

/** For course items: the diagram must be one of the organisation's. */
export async function requireDiagram(tx: Tx, id: unknown) {
  const parsed = z.uuid().safeParse(id);
  const [d] = parsed.success ? await tx`select id from diagrams where id = ${parsed.data}` : [];
  if (!d) throw new HttpError(400, "unknown_diagram", "choose one of your diagrams");
}

/** Every diagram a quiz's questions show (ADR 0594) must be one of the organisation's, as a diagram lesson's must. */
export async function requireQuestionDiagrams(tx: Tx, content: Record<string, unknown>) {
  const questions = Array.isArray(content.questions)
    ? (content.questions as { media?: { diagramId?: unknown } }[])
    : [];
  for (const q of questions) if (q.media?.diagramId !== undefined) await requireDiagram(tx, q.media.diagramId);
}
