/** Routes for presenting in a live session: the stage and the session's list of materials. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  AddLiveMaterialRequest,
  HandRequest,
  PresentingUpdateRequest,
  PresentRequest,
  SetLiveMaterialsRequest,
  StageRequest,
  type LiveMaterial,
  type PresentedMaterial,
} from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, forbidden, notFound, parseBody } from "../../errors.js";
import { can } from "../../auth/plugin.js";
import { diagramFile, sendDiagramFile } from "../diagrams/files.js";
import { isModerator, isPresenter, led, moderated, requireLive, visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { movePresenting, present, presentedMaterial, stopPresenting } from "./presenting.js";
import { pushParticipants, pushStage } from "./push.js";
import * as repo from "./repo.js";
import { IdParams } from "./schemas.js";

/** Who is on stage, raised hands, and what a presenter puts on the stage. */
export function stageRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, config, authed } = c;

  app.post("/v1/live-sessions/:id/stage", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(StageRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await led(tx, user, id);
      requireLive(s);
      const people = await repo.participants(tx, id);
      const target = people.find((p) => p.userId === body.userId);
      if (!target) throw notFound("participant");
      if (body.onStage && !target.onStage && people.filter((p) => p.onStage).length >= config.liveMaxPublishers) {
        throw new HttpError(409, "stage_full", `at most ${config.liveMaxPublishers} people can be on stage`);
      }
      await tx`
        update live_participants set on_stage = ${body.onStage},
          role = case when role = 'host' then role when ${body.onStage} then 'presenter' else 'attendee' end,
          hand_raised = case when ${body.onStage} then false else hand_raised end,
          may_speak = false
        where session_id = ${id} and user_id = ${body.userId}
      `;
    });
    // Rights first, so the browser's publish attempt after the broadcast is already allowed.
    await c.syncGrants(user.tid, id, [body.userId]);
    await pushParticipants(c, user.tid, id);
    if (!body.onStage) await stopPresenting(c, user.tid, id, body.userId);
    return { ok: true };
  });

  app.post("/v1/live-sessions/:id/hand", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { raised } = parseBody(HandRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      requireLive(await visible(tx, user, id));
      const res =
        await tx`update live_participants set hand_raised = ${raised} where session_id = ${id} and user_id = ${user.sub}`;
      if (res.count === 0) throw new HttpError(409, "not_joined", "join the session first");
    });
    await pushParticipants(c, user.tid, id);
    return { ok: true };
  });

  /**
   * A presenter puts something on the stage: their screen, a presentation, a video or a course
   * item. It replaces whatever another presenter showed. Library and course content is for
   * trainers (people who may manage content); everyone presenting may share their screen,
   * and only presenters may do so at all on the media server.
   */
  app.put("/v1/live-sessions/:id/presenting", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(PresentRequest, req.body);
    const user = req.user;
    const presenting = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      present(tx, user, id, body),
    );
    await pushStage(c, user.tid, id, presenting);
    return { presenting };
  });
}

/** What was prepared for the session, to put on its stage. */
export function materialRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, authed } = c;

  /** What was prepared for the session, for the trainers who plan and present it. */
  app.get("/v1/live-sessions/:id/materials", authed, async (req): Promise<{ materials: LiveMaterial[] }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    if (!can(user, "teach")) throw forbidden();
    const materials = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await visible(tx, user, id);
      return repo.materials(tx, id);
    });
    return { materials };
  });

  /** The host and admins set the whole list while planning (in this order). */
  app.put("/v1/live-sessions/:id/materials", authed, async (req): Promise<{ materials: LiveMaterial[] }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(SetLiveMaterialsRequest, req.body);
    const user = req.user;
    if (!can(user, "teach")) throw forbidden();
    const materials = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await led(tx, user, id);
      if (s.status === "ended") throw new HttpError(409, "ended", "this session has ended");
      const items = [...new Map(body.items.map((i) => [`${i.kind}:${i.id}`, i])).values()];
      for (const i of items) if (!(await repo.materialExists(tx, i.kind, i.id))) throw notFound(i.kind);
      await tx`delete from live_session_materials where session_id = ${id}`;
      for (const i of items)
        await repo.addMaterial(tx, { tenantId: user.tid, sessionId: id, kind: i.kind, id: i.id, userId: user.sub });
      return repo.materials(tx, id);
    });
    return { materials };
  });

  /** Adds one, also in the room: by the host, admins and trainers presenting (e.g. a PDF just uploaded). */
  app.post("/v1/live-sessions/:id/materials", authed, async (req): Promise<{ materials: LiveMaterial[] }> => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(AddLiveMaterialRequest, req.body);
    const user = req.user;
    if (!can(user, "teach")) throw forbidden();
    const materials = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      if (!isModerator(s, user) && !(await isPresenter(tx, id, user.sub))) throw forbidden();
      if (s.status === "ended") throw new HttpError(409, "ended", "this session has ended");
      if (!(await repo.materialExists(tx, body.kind, body.id))) throw notFound(body.kind);
      await repo.addMaterial(tx, { tenantId: user.tid, sessionId: id, kind: body.kind, id: body.id, userId: user.sub });
      return repo.materials(tx, id);
    });
    return { materials };
  });
}

/** What is on the stage: moving on in it, showing it to everyone, and clearing it. */
export function presentingRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, store, config, authed } = c;

  /** The one presenting moves on: another slide, play, pause and jump in the video, or a diagram's next step. */
  app.patch("/v1/live-sessions/:id/presenting", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(PresentingUpdateRequest, req.body);
    const user = req.user;
    const presenting = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      movePresenting(tx, user, id, body),
    );
    await pushStage(c, user.tid, id, presenting);
    return { presenting };
  });

  /** What it takes to show the presented content, for everyone in the session (and only while it is shown). */
  app.get("/v1/live-sessions/:id/presenting/content", authed, async (req): Promise<{ material: PresentedMaterial }> => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const material = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx): Promise<PresentedMaterial> =>
      presentedMaterial(tx, config, user, id),
    );
    return { material };
  });

  /** A file of the diagram on the stage, for everyone in the session (and only while it is shown). */
  app.get("/v1/live-sessions/:id/presenting/files/:fileId", authed, async (req, reply) => {
    const { id, fileId } = z.object({ id: z.uuid(), fileId: z.uuid() }).parse(req.params);
    const user = req.user;
    const file = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      requireLive(s);
      return s.presenting?.kind === "diagram" ? diagramFile(tx, s.presenting.diagramId, fileId) : undefined;
    });
    return sendDiagramFile(store, reply, file);
  });

  /** Clears the stage: the one presenting, or a moderator who takes the stage back. */
  app.delete("/v1/live-sessions/:id/presenting", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const user = req.user;
    const mine = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      const s = await visible(tx, user, id);
      if (s.presenting?.userId === user.sub) return true;
      await moderated(tx, user, id);
      return false;
    });
    await stopPresenting(c, user.tid, id, mine ? user.sub : undefined);
    return { ok: true };
  });
}
