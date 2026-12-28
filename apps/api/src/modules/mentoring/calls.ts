// Mentoring calls: the running call of a workspace and its routes, with live events to both people.
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { StartMentoringCallRequest, topics, type MentoringCall, type MentoringCallEvent } from "@academy/contracts";
import { withTenant, type Sql, type Tx } from "../../db/client.js";
import { parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import type { RealtimeHub } from "../../realtime/hub.js";
import { activeOnly, member, type Member } from "./access.js";
import { ignorePublishFailure } from "../../logging/ignored.js";

const IdParams = z.object({ id: z.uuid() });
const DeclineBody = z.object({ sessionId: z.uuid() });

/** The workspace's call that is running now, if any. */
export async function runningCall(tx: Tx, workspaceId: string): Promise<MentoringCall | null> {
  const [c] = await tx<{ id: string; startedAt: Date }[]>`
    select s.id, s.started_at from mentoring_workspaces w join live_sessions s on s.id = w.call_session_id
    where w.id = ${workspaceId} and s.status = 'live'
  `;
  return c ? { sessionId: c.id, startedAt: c.startedAt.toISOString() } : null;
}

/**
 * Calls inside a mentoring workspace, at any time: video or voice, in the usual live room (for the
 * two only, never recorded). The other person's open tabs ring; declining tells the caller.
 */
export async function mentoringCallRoutes(app: FastifyInstance, { sql, hub }: { sql: Sql; hub: RealtimeHub }) {
  const authed = { preHandler: [app.authenticate] };
  const scoped = (user: { tid: string; sub: string }) => ({ tenantId: user.tid, userId: user.sub });
  const push = (tenantId: string, userId: string, event: MentoringCallEvent) =>
    hub.publish(topics.user(tenantId, userId), event).catch(ignorePublishFailure);

  /** Opens the call room: the mentor hosts (as at appointments), the mentee is invited; live at once. */
  async function openRoom(tx: Tx, tenantId: string, w: Member) {
    const [names] = await tx<{ mentor: string; mentee: string }[]>`
      select (select name from users where id = ${w.mentorId}) as mentor, (select name from users where id = ${w.menteeId}) as mentee
    `;
    const [s] = await tx<{ id: string }[]>`
      insert into live_sessions (tenant_id, title, description, scheduled_start, host_id, invitees, mentoring_workspace_id, recording_mode,
                                 status, started_at, duration_minutes)
      values (${tenantId}, ${`Mentoring: ${names!.mentee} with ${names!.mentor}`}, '', now(), ${w.mentorId}, ${tx.array([w.menteeId])}::uuid[], ${w.id}, 'off',
              'live', now(), 60)
      returning id
    `;
    await tx`update mentoring_workspaces set call_session_id = ${s!.id}, updated_at = now() where id = ${w.id}`;
    await appendEvent(
      tx,
      tenantId,
      "session.started",
      { sessionId: s!.id, title: "Mentoring", courseId: null, private: true },
      `live-sessions/${s!.id}`,
    );
    return s!.id;
  }

  app.post("/v1/mentoring/workspaces/:id/call", authed, async (req) => {
    const { id } = IdParams.parse(req.params);
    const { mode } = parseBody(StartMentoringCallRequest, req.body ?? {});
    const user = req.user;
    const { sessionId, w } = await withTenant(sql, scoped(user), async (tx) => {
      const w = await member(tx, user.sub, id);
      activeOnly(w);
      // One call at a time: calling while one runs rings the other person into it.
      const running = await runningCall(tx, id);
      return { sessionId: running?.sessionId ?? (await openRoom(tx, user.tid, w)), w };
    });
    await push(user.tid, w.other, {
      kind: "mentoring.call",
      workspaceId: id,
      sessionId,
      mode,
      from: { id: user.sub, name: user.name },
    });
    return { sessionId, mode };
  });

  app.post("/v1/mentoring/workspaces/:id/call/decline", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const { sessionId } = parseBody(DeclineBody, req.body);
    const user = req.user;
    const w = await withTenant(sql, scoped(user), (tx) => member(tx, user.sub, id));
    await push(user.tid, w.other, { kind: "mentoring.call.declined", workspaceId: id, sessionId, by: user.sub });
    return reply.status(204).send();
  });
}
