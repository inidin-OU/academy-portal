/** The lab session routes: a project's session, its buttons, the preview, and a shell over a WebSocket. */
import type { FastifyInstance } from "fastify";
import type { WebSocket } from "ws";
import { z } from "zod";
import {
  LabSessionShellAuthFrame,
  RunLabActionParams,
  type EnvResolution,
  type LabActionResult,
  type LabSessionView,
  type LabTimeView,
} from "@academy/contracts";
import type { Sql, Tx } from "../../db/client.js";
import { HttpError, notFound } from "../../errors.js";
import type { Claims } from "../../auth/plugin.js";
import { socketClaims, type SocketAuthDeps } from "../../auth/socket-auth.js";
import type { Config } from "../../config.js";
import { personalAcademy } from "../../commons/academy.js";
import { moveProjectIfDue } from "../../labs/environments/moves.js";
import { sessionView, type LabSessions, type SessionProject } from "../../labs/sessions.js";
import { previewUrl, type PreviewConfig } from "../../labs/preview.js";
import { certificateFor } from "../../labs/preview-certs.js";
import { labTimeOf } from "../../labs/lab-time.js";
import { externalLearnersNow } from "../../labs/nodes.js";
import { labActor, labCourseTeam, loadProject, view, withActor, type LabActor } from "./projects.js";

const IdParams = z.object({ id: z.uuid() });
const AUTH_TIMEOUT_MS = 5_000;
const SHELL_OUTPUT_LIMIT = 8 * 2 ** 20;

/** A project moved when due (ADR 0517); a platform account is told in the personal academy (ADR 0536). */
const moveIfDue = (sql: Sql, config: Config, tx: Tx, id: string) =>
  moveProjectIfDue(tx, id, () => personalAcademy(sql, config.cell));

/** The route options. */
function sessionOptions(app: FastifyInstance) {
  // Platform accounts too: the course team has sessions; free learners in their courses once code runs apart from the platform (project()).
  return { authed: { preHandler: [app.authenticateAccount] } };
}

/** The session routes' helpers on the project, built once per registration. */
function sessionHelpers(sql: Sql, config: Config, sessions: LabSessions) {
  /**
   * The project with its environment, for someone who may change it. The extended lab belongs to
   * courses and classes (ADR 0215): free and Pro learners have sessions only in a course's project,
   * and only once code runs on a node apart from the platform's server.
   */
  async function project(actor: LabActor, id: string): Promise<SessionProject & { free: boolean }> {
    const team = await labCourseTeam(sql, actor);
    const free = !team && (actor.kind === "account" || actor.external);
    if (free && !(await externalLearnersNow(sql, config.labs.externalLearners)))
      throw new HttpError(403, "lab_external_learners", "running code isn't available for free learners yet");
    return withActor(sql, actor, async (tx) => {
      const loaded = await moveIfDue(sql, config, tx, id).then(() => loadProject(tx, actor, id, true)); // ADR 0517
      const { row } = loaded;
      if (!row.environmentVersionId || !row.environmentResolution)
        throw new HttpError(400, "lab_no_environment", "this project runs without a session");
      if (row.environmentImageStatus !== "ready")
        throw new HttpError(409, "lab_environment_not_ready", "the environment's image is not built yet");
      if (free) {
        const [p] = await tx<
          { courseId: string | null; taskId: string | null }[]
        >`select course_id, task_id from lab_projects where id = ${row.id}`;
        if (!p?.courseId && !p?.taskId)
          throw new HttpError(403, "lab_sessions_course_only", "the extended lab is part of courses and classes");
      }
      return {
        id: row.id,
        tenantId: row.tenantId,
        files: row.files,
        resolution: row.environmentResolution as EnvResolution,
        free,
      };
    });
  }
  // Free learners' sessions only on remote nodes, while the setting waits for one (ADR 0215).
  const remoteOnly = (p: { free: boolean }) => p.free && config.labs.externalLearners === "auto";
  const who = (actor: LabActor) =>
    actor.kind === "account" ? { accountId: actor.accountId } : { userId: actor.claims.sub };

  /** The project's session, for whoever may read the project. */
  async function readable(actor: LabActor, id: string) {
    await withActor(sql, actor, (tx) => loadProject(tx, actor, id, false));
    return sessions.current(id);
  }
  return { project, remoteOnly, who, readable };
}

/** What the parts of the session routes share: the services, the route options and the helpers, built once. */
type SessionContext = {
  sql: Sql;
  sessions: LabSessions;
  preview: PreviewConfig | null;
  deps: SocketAuthDeps;
} & ReturnType<typeof sessionOptions> &
  ReturnType<typeof sessionHelpers>;

/**
 * Sessions of projects in a lab environment (ADR 0184), from the lab page: start, stop, the
 * environment's buttons, saving the session's files into the project, and a shell. Whoever may
 * change the project may use its session.
 */
export async function labSessionRoutes(
  app: FastifyInstance,
  {
    sql,
    config,
    sessions,
    preview,
    redis,
    apiUrl,
    cellId,
  }: { sql: Sql; config: Config; sessions: LabSessions; preview: PreviewConfig | null } & Omit<SocketAuthDeps, "sql">,
) {
  const deps: SocketAuthDeps = { sql, redis, apiUrl, cellId };

  const ctx: SessionContext = {
    sql,
    sessions,
    preview,
    deps,
    ...sessionOptions(app),
    ...sessionHelpers(sql, config, sessions),
  };
  registerSessionLife(app, ctx);
  registerSessionPreview(app, ctx);
}

/** The session's lifecycle: reading, starting, stopping, saving its files, and the environment's buttons. */
function registerSessionLife(
  app: FastifyInstance,
  { sql, sessions, authed, project, remoteOnly, who, readable }: SessionContext,
) {
  // With the learner's lab time (ADR 0215): what the course or class gives, and what is used.
  app.get(
    "/v1/lab-projects/:id/session",
    authed,
    async (req): Promise<{ session: LabSessionView | null; labTime: LabTimeView }> => {
      const { id } = IdParams.parse(req.params);
      const s = await readable(await labActor(sql, req.user), id);
      return { session: s ? sessionView(s) : null, labTime: await labTimeOf(sql, id) };
    },
  );

  app.post(
    "/v1/lab-projects/:id/session",
    authed,
    async (req): Promise<{ session: LabSessionView; labTime: LabTimeView }> => {
      // Not in the last half hour before a maintenance lock (ADR 0284).
      await app.maintenance?.assertNoNewWork();
      const { id } = IdParams.parse(req.params);
      const actor = await labActor(sql, req.user);
      const p = await project(actor, id);
      const session = sessionView(await sessions.start(p, who(actor), { remoteOnly: remoteOnly(p) }));
      return { session, labTime: await labTimeOf(sql, id) };
    },
  );

  app.delete("/v1/lab-projects/:id/session", authed, async (req): Promise<{ session: LabSessionView | null }> => {
    const { id } = IdParams.parse(req.params);
    const actor = await labActor(sql, req.user);
    await withActor(sql, actor, (tx) => loadProject(tx, actor, id, true));
    const s = await sessions.active(id);
    return { session: s ? sessionView(await sessions.stop(s, "stopped")) : null };
  });

  // What the session made (an install, a generated file) goes into the project now, not only at the end.
  app.post("/v1/lab-projects/:id/session/sync", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const actor = await labActor(sql, req.user);
    await project(actor, id);
    const s = await sessions.active(id);
    if (s?.status !== "running") throw new HttpError(409, "lab_session_not_running", "start the session first");
    const { left } = await sessions.pull(s);
    const fresh = await withActor(sql, actor, async (tx) => view(tx, await loadProject(tx, actor, id, true)));
    return { project: fresh, left };
  });

  app.post(
    "/v1/lab-projects/:id/session/actions/:action",
    authed,
    async (req): Promise<{ result: LabActionResult }> => {
      const { id, action } = RunLabActionParams.parse(req.params);
      const actor = await labActor(sql, req.user);
      await project(actor, id);
      const s = await sessions.active(id);
      if (!s) throw notFound("lab session");
      return { result: await sessions.action(s, action) };
    },
  );
}

/** The preview of the session's server, and a shell in the session. */
function registerSessionPreview(
  app: FastifyInstance,
  { sql, sessions, preview, deps, authed, project }: SessionContext,
) {
  // The preview of the session's server (ADR 0186): its own host, with a ticket for a minute.
  app.post("/v1/lab-projects/:id/session/preview", authed, async (req): Promise<{ url: string }> => {
    const { id } = IdParams.parse(req.params);
    const actor = await labActor(sql, req.user);
    const loaded = await project(actor, id);
    if (!preview) throw new HttpError(503, "lab_preview_unavailable", "this server has no preview for sessions");
    const academy = loaded.resolution.devcontainer.customizations as {
      academy: { preview: { kind: string; port?: number } };
    };
    if (!academy.academy.preview.port) throw new HttpError(400, "lab_no_preview", "this environment has no preview");
    const s = await sessions.active(id);
    if (s?.status !== "running" || !s.previewHost)
      throw new HttpError(409, "lab_session_not_running", "start the session first");
    await sessions.touch(s.id);
    // Single certificates: the project's host needs its own first (ADR 0186 addendum). Until it is there the session runs on.
    if (preview.certificates === "single" && s.previewHost.startsWith("p-")) {
      const cert = await certificateFor(preview.certSocket, s.previewHost);
      if (cert.state === "pending")
        throw new HttpError(
          409,
          "lab_preview_certificate_pending",
          "the preview's certificate is being made; try again in a minute",
        );
      if (cert.state === "failed") {
        throw new HttpError(
          503,
          "lab_preview_certificate_unavailable",
          "the preview has no certificate for this project yet",
          { reason: cert.reason, retryAfter: cert.retryAfter },
        );
      }
    }
    return { url: previewUrl(preview, s.previewHost, s.id) };
  });

  // A shell in the session: the first frame authenticates and names the project.
  app.get("/v1/lab-session-shell", { websocket: true }, (socket: WebSocket, req) => {
    const fail = (code: string, message: string) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ op: "error", code, message }));
      socket.close(4400, code);
    };
    const timer = setTimeout(() => socket.close(4401, "authentication timeout"), AUTH_TIMEOUT_MS);
    socket.once("message", async (data: Buffer, isBinary: boolean) => {
      clearTimeout(timer);
      try {
        const frame = isBinary ? undefined : LabSessionShellAuthFrame.safeParse(safeJson(data.toString())).data;
        if (!frame) return socket.close(4401, "send an auth frame first");
        // The web app's session, or the learning app's token for the organisation with a proof of its key (ADR 0388).
        const auth = await socketClaims(app, req, frame, deps, { path: "/v1/lab-session-shell", scope: "learn:write" });
        if (!auth.ok) return socket.close(4401, auth.reason);
        const claims: Claims = auth.claims;
        const actor = await labActor(sql, claims);
        await project(actor, frame.projectId);
        const s = await sessions.active(frame.projectId);
        if (s?.status !== "running") return fail("lab_session_not_running", "start the session first");
        const shell = await sessions.shell(s, { cols: frame.cols, rows: frame.rows });
        let sent = 0;
        shell.onData((chunk) => {
          sent += chunk.length;
          if (sent > SHELL_OUTPUT_LIMIT) return shell.kill();
          if (socket.readyState === socket.OPEN) socket.send(chunk, { binary: true });
        });
        socket.on("message", (msg: Buffer, binary: boolean) => {
          const input = binary ? undefined : (safeJson(msg.toString()) as { op?: string; data?: unknown } | null);
          if (input?.op === "input" && typeof input.data === "string") shell.input(input.data.slice(0, 65_536));
        });
        socket.on("close", () => shell.kill());
        const stopWatching = auth.watch(() => shell.kill());
        socket.once("close", stopWatching);
        socket.send(JSON.stringify({ op: "ready" }));
        const code = await shell.done;
        if (socket.readyState === socket.OPEN) {
          socket.send(JSON.stringify({ op: "exit", code }));
          socket.close(1000, "done");
        }
      } catch (err) {
        if (err instanceof HttpError) return fail(err.code, err.message);
        app.log.error({ err }, "lab session shell failed");
        fail("lab_shell_failed", "the shell could not be started");
      }
    });
  });
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
