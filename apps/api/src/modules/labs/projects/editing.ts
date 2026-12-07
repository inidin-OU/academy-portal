/**
 * A person's lab projects: listing, creating, opening, saving and deleting them. Who may do what is
 * decided by `loadProject`; creating also checks the organisation's rules, Pro and the project limit.
 */
import type { FastifyInstance } from "fastify";
import {
  CreateLabProjectRequest,
  LabFiles as LabFilesSchema,
  LabSessionFiles,
  UpdateLabProjectRequest,
  labStarterFiles,
  type LabProjectLanguage,
} from "@academy/contracts";
import { HttpError, notFound, parseBody } from "../../../errors.js";
import { can } from "../../../auth/plugin.js";
import { trashForAccount, trashInOrganisation } from "../../../trash/trash.js";
import { labCourseTeam, withActor } from "./actor.js";
import type { LabProjectContext } from "./context.js";
import { IdParams, MAX_PROJECTS, loadProject, projectSelect, summary, view, type ProjectRow } from "./shared.js";

/** The actor's projects, and a new one: in an organisation only for its teaching staff. */
export function registerProjectList(app: FastifyInstance, ctx: LabProjectContext): void {
  const { sql, authed, actorOf, requirePro } = ctx;
  app.get("/v1/lab-projects", authed, async (req) => {
    const actor = await actorOf(req.user);
    const rows = await withActor(sql, actor, (tx) =>
      actor.kind === "account"
        ? tx<
            ProjectRow[]
          >`${projectSelect(tx)} where p.account_id = ${actor.accountId} and p.trashed_at is null order by p.updated_at desc limit 200`
        : tx<ProjectRow[]>`
            ${projectSelect(tx)} where p.owner_id = ${actor.claims.sub}
              or p.id in (select project_id from lab_project_members where user_id = ${actor.claims.sub})
            order by p.updated_at desc limit 200
          `,
    );
    return { projects: rows.map(summary) };
  });

  app.post("/v1/lab-projects", authed, async (req, reply) => {
    const body = parseBody(CreateLabProjectRequest, req.body);
    const actor = await actorOf(req.user);
    // In an organisation the lab is for its courses, classes and tasks (ADR 0201): its teaching staff
    // keep own projects to prepare them; learners' own projects are their platform account's, with Pro.
    if (actor.kind === "user" && (actor.external || !can(actor.claims, "teach")))
      throw new HttpError(
        403,
        "lab_own_projects_platform_only",
        "in an organisation the lab is for courses, classes and tasks; own projects belong to your platform account",
      );
    // The extended lab is part of courses and classes (ADR 0215): an own project in an environment is
    // for those who prepare them, the platform's course team and an organisation's teaching staff.
    if (body.environmentId && actor.kind === "account" && !(await labCourseTeam(sql, actor)))
      throw new HttpError(403, "lab_environment_course_only", "projects in a lab environment come with courses");
    await requirePro(actor);
    const project = await withActor(sql, actor, async (tx) => {
      // A project in a lab environment pins its latest version; its language is the environment's (ADR 0184).
      let environmentVersionId: string | null = null;
      let language = body.language;
      if (body.environmentId) {
        const [env] = await tx<{ id: string; language: LabProjectLanguage }[]>`
          select v.id, v.resolution->'devcontainer'->'customizations'->'academy'->>'language' as language
          from lab_environment_versions v join lab_environments e on e.id = v.environment_id
          where e.id = ${body.environmentId} and e.tenant_id is null
          order by v.version desc limit 1
        `;
        if (!env) throw notFound("lab environment");
        environmentVersionId = env.id;
        language = env.language;
      }
      const files = body.files ?? labStarterFiles(language);
      const [count] =
        actor.kind === "account"
          ? await tx<
              { n: number }[]
            >`select count(*)::int as n from lab_projects where account_id = ${actor.accountId} and trashed_at is null`
          : await tx<
              { n: number }[]
            >`select count(*)::int as n from lab_projects where owner_id = ${actor.claims.sub} and task_id is null`;
      if (count!.n >= MAX_PROJECTS)
        throw new HttpError(409, "lab_project_limit", `at most ${MAX_PROJECTS} projects; delete one first`);
      const [row] =
        actor.kind === "account"
          ? await tx<{ id: string }[]>`
              insert into lab_projects (account_id, title, language, files, environment_version_id)
              values (${actor.accountId}, ${body.title}, ${language}, ${tx.json(files)}, ${environmentVersionId}) returning id
            `
          : await tx<{ id: string }[]>`
              insert into lab_projects (tenant_id, owner_id, title, language, files, environment_version_id)
              values (${actor.claims.tid}, ${actor.claims.sub}, ${body.title}, ${language}, ${tx.json(files)}, ${environmentVersionId}) returning id
            `;
      return view(tx, await loadProject(tx, actor, row!.id, true));
    });
    return reply.status(201).send({ project });
  });
}

/** Opening, saving and deleting a project; a shared project's files are saved through its document. */
export function registerProjectEdits(app: FastifyInstance, ctx: LabProjectContext): void {
  const { sql, collab, authed, actorOf, onFilesSaved } = ctx;
  app.get("/v1/lab-projects/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = await actorOf(req.user);
    const project = await withActor(sql, actor, async (tx) => view(tx, await loadProject(tx, actor, id, false)));
    return { project };
  });

  app.put("/v1/lab-projects/:id", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(UpdateLabProjectRequest, req.body);
    const actor = await actorOf(req.user);
    const project = await withActor(sql, actor, async (tx) => {
      const current = await loadProject(tx, actor, id, true);
      if (body.title !== undefined && current.role !== "owner") throw notFound("lab project");
      // A shared project is written through its collaborative document (the server saves its files).
      if (body.files !== undefined && current.row.collabDocId)
        throw new HttpError(409, "lab_project_shared", "this project is edited together; reload it");
      // An exercise holds 30 files and 512 KB, a project in an environment 500 and 10 MB (ADR 0184).
      if (body.files !== undefined)
        (current.row.environmentVersionId ? LabSessionFiles : LabFilesSchema).parse(body.files);
      // Saving from two devices at once: the second one learns about the first instead of overwriting it.
      const [saved] = await tx<{ id: string }[]>`
        update lab_projects set title = ${body.title ?? current.row.title}, files = ${tx.json(body.files ?? current.row.files)},
          revision = revision + 1, updated_at = now()
        where id = ${id} and revision = ${body.revision}
        returning id
      `;
      if (!saved)
        throw new HttpError(409, "lab_project_changed", "the project was saved elsewhere meanwhile; reload it");
      return view(tx, await loadProject(tx, actor, id, true));
    });
    // A running session gets the editor's files at once (ADR 0184).
    if (body.files !== undefined && project.environment)
      await onFilesSaved?.(id, body.files).catch((err: unknown) =>
        app.log.error({ err }, "pushing files to the lab session failed"),
      );
    return { project };
  });

  app.delete("/v1/lab-projects/:id", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const actor = await actorOf(req.user);
    const docId = await withActor(sql, actor, async (tx) => {
      const project = await loadProject(tx, actor, id, true);
      if (project.role !== "owner") throw notFound("lab project");
      if (project.row.taskId)
        throw new HttpError(409, "lab_task_project", "the copy of a class task stays with the task");
      // A running lab works on the project: it is stopped first, so nothing writes into the trash.
      const [running] =
        await tx`select 1 from lab_sessions where project_id = ${id} and status in ('starting', 'running', 'stopping')`;
      if (running) throw new HttpError(409, "lab_running", "stop the lab first");
      // The course team's play-through of a reference project (an account's) neither.
      if (actor.kind === "account") {
        const [checking] =
          await tx`select 1 from lab_playthroughs where (project_id = ${id} or run_project_id = ${id}) and status in ('queued', 'running', 'waiting')`;
        if (checking)
          throw new HttpError(409, "lab_playthrough_running", "a play-through of this project is not finished yet");
      }
      // To the trash (ADR 0326): the person's own, for 30 days; its saved states stay in the store until it is deleted for good.
      if (actor.kind === "account")
        await trashForAccount(tx, {
          accountId: actor.accountId,
          kind: "lab_project",
          itemId: id,
          title: project.row.title,
        });
      else
        await trashInOrganisation(tx, {
          tenantId: actor.claims.tid,
          kind: "lab_project",
          itemId: id,
          title: project.row.title,
          ownerUserId: actor.claims.sub,
          deletedBy: actor.claims.sub,
          scope: "personal",
        });
      return project.row.collabDocId;
    });
    if (docId) collab.revoke([docId], 4404);
    return reply.status(204).send();
  });
}
