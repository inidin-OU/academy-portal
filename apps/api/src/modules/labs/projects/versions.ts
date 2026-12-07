/**
 * A project's saved versions: listing them, reading one's files, keeping the current files and
 * putting them back. A shared project is put back in the editor instead.
 */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { CreateLabVersionRequest, type LabFiles, type LabProjectVersion } from "@academy/contracts";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { withActor } from "./actor.js";
import type { LabProjectContext } from "./context.js";
import { IdParams, loadProject, saveVersion, view } from "./shared.js";

const VersionParams = z.object({ id: z.uuid(), versionId: z.uuid() });

/** The version routes of a project, for who may see it; keeping and restoring need write access. */
export function registerVersions(app: FastifyInstance, ctx: LabProjectContext): void {
  const { sql, authed, actorOf } = ctx;
  app.get("/v1/lab-projects/:id/versions", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = await actorOf(req.user);
    const versions = await withActor(sql, actor, async (tx) => {
      await loadProject(tx, actor, id, false);
      return tx<{ id: string; label: string; createdAt: Date; createdByName: string | null }[]>`
        select v.id, v.label, v.created_at, u.name as created_by_name
        from lab_project_versions v left join users u on u.id = v.created_by
        where v.project_id = ${id} order by v.created_at desc
      `;
    });
    return {
      versions: versions.map((v): LabProjectVersion => ({
        id: v.id,
        label: v.label,
        createdAt: v.createdAt.toISOString(),
        createdByName: v.createdByName ?? "",
      })),
    };
  });

  /** A version's files; a shared project is put back to them in the editor, through its document. */
  app.get("/v1/lab-projects/:id/versions/:versionId", authed, async (req) => {
    const { id, versionId } = VersionParams.parse(req.params);
    const actor = await actorOf(req.user);
    const files = await withActor(sql, actor, async (tx) => {
      await loadProject(tx, actor, id, false);
      const [version] = await tx<
        { files: LabFiles }[]
      >`select files from lab_project_versions where id = ${versionId} and project_id = ${id}`;
      if (!version) throw notFound("version");
      return version.files;
    });
    return { files };
  });

  app.post("/v1/lab-projects/:id/versions", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreateLabVersionRequest, req.body);
    const actor = await actorOf(req.user);
    const version = await withActor(sql, actor, async (tx) =>
      saveVersion(tx, actor, (await loadProject(tx, actor, id, true)).row, body.label),
    );
    return reply.status(201).send({ version });
  });

  app.post("/v1/lab-projects/:id/versions/:versionId/restore", authed, async (req) => {
    const { id, versionId } = VersionParams.parse(req.params);
    const actor = await actorOf(req.user);
    const project = await withActor(sql, actor, async (tx) => {
      const current = await loadProject(tx, actor, id, true);
      if (current.row.collabDocId)
        throw new HttpError(409, "lab_project_shared", "this project is edited together; restore it in the editor");
      const [version] = await tx<
        { files: LabFiles }[]
      >`select files from lab_project_versions where id = ${versionId} and project_id = ${id}`;
      if (!version) throw notFound("version");
      await tx`update lab_projects set files = ${tx.json(version.files)}, revision = revision + 1, updated_at = now() where id = ${id}`;
      return view(tx, await loadProject(tx, actor, id, true));
    });
    return { project };
  });
}
