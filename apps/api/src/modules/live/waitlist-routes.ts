import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { RegisterSelfRequest, can, type LiveWaitlistManagement } from "@academy/contracts";
import { withTenant, type Sql } from "../../db/client.js";
import { forbidden, notFound, parseBody } from "../../errors.js";
import { lockLive, liveActor } from "./logistics-common.js";
import { canSee } from "./access.js";
import * as repo from "./repo.js";
import { joinWaitlist, leaveWaitlist, waitlistView, type QueueRow } from "./waitlist.js";
export async function waitlistRoutes(app: FastifyInstance, { sql }: { sql: Sql }) {
  const auth = { preHandler: [app.authenticate] };
  app.addHook("onSend", async (_req, reply) => {
    reply.header("cache-control", "no-store");
  });
  app.get("/v1/me/live-waitlist", auth, (req) =>
    withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await liveActor(tx, req.user);
      const rows = await tx<
        QueueRow[]
      >`select * from live_waitlist where user_id=${req.user.sub} order by queued_at desc limit 100`;
      const entries = [];
      for (const w of rows) {
        const s = await repo.getSession(tx, w.sessionId, req.user.sub);
        if (s)
          entries.push({
            sessionId: s.id,
            title: s.title,
            start: s.scheduledStart.toISOString(),
            priceCents: s.priceCents,
            currency: s.currency,
            ...(await waitlistView(tx, s, req.user.sub)),
          });
      }
      return { entries };
    }),
  );
  app.get("/v1/live-sessions/:id/waitlist", auth, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    const { invite } = z.object({ invite: z.string().max(64).optional() }).parse(req.query);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      const user = await liveActor(tx, req.user),
        s = await repo.getSession(tx, id, user.sub);
      if (!s || s.invitees) throw notFound("session");
      const v = await waitlistView(tx, s, user.sub);
      if (!v.entry && !canSee(s, user) && s.visibility !== "public" && invite !== s.inviteCode)
        throw notFound("session");
      return v;
    });
  });
  app.post("/v1/live-sessions/:id/waitlist", auth, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params),
      b = parseBody(RegisterSelfRequest, req.body ?? {});
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await lockLive(tx, req.user.tid);
      const user = await liveActor(tx, req.user),
        s = await repo.getSession(tx, id, user.sub);
      const viaInvite = !!s && b.invite === s.inviteCode;
      if (!s || s.invitees || s.viewerRemoved || !(viaInvite || s.visibility === "public" || canSee(s, user)))
        throw notFound("session");
      return joinWaitlist(tx, s, user.sub, viaInvite ? "invite" : "catalog", b.timeZone);
    });
  });
  app.delete("/v1/live-sessions/:id/waitlist", auth, async (req) => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await lockLive(tx, req.user.tid);
      await liveActor(tx, req.user);
      const s = await repo.getSession(tx, id, req.user.sub);
      if (!s) throw notFound("session");
      await leaveWaitlist(tx, s, req.user.sub);
      return waitlistView(tx, s, req.user.sub);
    });
  });
  app.delete("/v1/live-sessions/:id/waitlist/users/:userId", auth, async (req) => {
    const { id, userId } = z.object({ id: z.uuid(), userId: z.uuid() }).parse(req.params);
    await withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      await lockLive(tx, req.user.tid);
      const u = await liveActor(tx, req.user, "teach"),
        s = await repo.getSession(tx, id, u.sub);
      if (!s || s.invitees) throw notFound("session");
      if (s.hostId !== u.sub && !can(u, "manageOrg")) throw forbidden();
      await leaveWaitlist(tx, s, userId, false, u.sub);
    });
    return { removed: true };
  });
  app.get("/v1/live-sessions/:id/waitlist/manage", auth, async (req): Promise<LiveWaitlistManagement> => {
    const { id } = z.object({ id: z.uuid() }).parse(req.params);
    return withTenant(sql, { tenantId: req.user.tid, userId: req.user.sub }, async (tx) => {
      const u = await liveActor(tx, req.user, "teach"),
        s = await repo.getSession(tx, id, u.sub);
      if (!s || s.invitees) throw notFound("session");
      if (s.hostId !== u.sub && !can(u, "manageOrg")) throw forbidden();
      const rows = await tx<
        (QueueRow & { name: string; email: string })[]
      >`select w.*,u.name,u.email from live_waitlist w join users u on u.id=w.user_id where w.group_id=${s.seriesId ?? s.id} and w.state in ('waiting','offered') order by w.queued_at,w.id`;
      const entries = [];
      for (const w of rows)
        entries.push({
          ...(await waitlistView(tx, s, w.userId)).entry!,
          userId: w.userId,
          name: w.name,
          email: w.email,
        });
      return { entries };
    });
  });
}
