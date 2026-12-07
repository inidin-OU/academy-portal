import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { LinkLabGitRequest, type LabGitSync, type LabProject } from "@academy/contracts";
import type { Sql } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import type { LabSessions } from "../../labs/sessions.js";
import type { SessionGit } from "../../labs/session-git.js";
import { labActor, loadProject, view, withActor } from "./projects.js";

/**
 * Git in lab sessions (ADR 0195): link a project to one of its owner's repositories, take what was
 * pushed in the session into it now, and bring what was pushed from elsewhere into the session.
 */
export async function labGitRoutes(
  app: FastifyInstance,
  { sql, sessions, sessionGit }: { sql: Sql; sessions: LabSessions; sessionGit: SessionGit },
) {
  const authed = { preHandler: [app.authenticateAccount] };
  const IdParams = z.object({ id: z.uuid() });

  app.put("/v1/lab-projects/:id/git", authed, async (req): Promise<{ project: LabProject }> => {
    const { id } = IdParams.parse(req.params);
    const { repoId } = parseBody(LinkLabGitRequest, req.body);
    const actor = await labActor(sql, req.user);
    const project = await withActor(sql, actor, async (tx) => {
      const loaded = await loadProject(tx, actor, id, true);
      if (loaded.role !== "owner") throw notFound("lab project");
      if (repoId) {
        if (!loaded.row.environmentGit)
          throw new HttpError(409, "lab_environment_without_git", "the project's environment has no Git");
        // Only the owner's own repository, of the same kind of account as the project.
        const [repo] =
          actor.kind === "account"
            ? await tx`select 1 from git_repos where id = ${repoId} and account_id = ${actor.accountId} and trashed_at is null`
            : await tx`select 1 from git_repos where id = ${repoId} and owner_id = ${actor.claims.sub}`;
        if (!repo) throw notFound("repository");
      }
      await tx`update lab_projects set git_repo_id = ${repoId}, updated_at = now() where id = ${id}`;
      return view(tx, await loadProject(tx, actor, id, true));
    });
    // A running session gets its origin at once.
    const running = await sessions.active(id);
    if (running?.status === "running" && repoId) await sessionGit.setUp(running);
    return { project };
  });

  const runningOf = async (claims: Parameters<typeof labActor>[1], id: string) => {
    const actor = await labActor(sql, claims);
    const project = await withActor(sql, actor, (tx) => loadProject(tx, actor, id, true));
    if (!project.row.gitRepoId)
      throw new HttpError(409, "lab_project_without_git", "the project is linked to no repository");
    const session = await sessions.active(id);
    if (session?.status !== "running") throw new HttpError(409, "lab_session_not_running", "start the session first");
    return session;
  };

  /** What was pushed to origin in the session goes into the repository now (it does at the stop anyway). */
  app.post("/v1/lab-projects/:id/session/git/sync", authed, async (req): Promise<{ sync: LabGitSync }> => {
    const session = await runningOf(req.user, IdParams.parse(req.params).id);
    await sessions.touch(session.id);
    return { sync: (await sessionGit.sync(session)) ?? { updated: [], rejected: [], message: "" } };
  });

  /** What was pushed to the repository from elsewhere comes into the session's origin; the working folder stays (git pull takes it). */
  app.post("/v1/lab-projects/:id/session/git/fetch", authed, async (req) => {
    const session = await runningOf(req.user, IdParams.parse(req.params).id);
    await sessions.touch(session.id);
    await sessionGit.setUp(session);
    return { ok: true };
  });
}
