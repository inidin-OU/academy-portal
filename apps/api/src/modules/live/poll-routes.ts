import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { CreatePollRequest, VoteRequest } from "@academy/contracts";
import { withTenant } from "../../db/client.js";
import { HttpError, notFound, parseBody } from "../../errors.js";
import { appendEvent } from "../../events/outbox.js";
import { moderated, requireLive, visible } from "./access.js";
import type { LiveContext } from "./context.js";
import { pushPoll } from "./push.js";
import * as repo from "./repo.js";
import { IdParams, PollParams } from "./schemas.js";

/** Polls in the room: moderators ask and close them, everyone votes. */
export function pollRoutes(app: FastifyInstance, c: LiveContext) {
  const { sql, authed } = c;

  app.post("/v1/live-sessions/:id/polls", authed, async (req, reply) => {
    const { id } = IdParams.parse(req.params);
    const body = parseBody(CreatePollRequest, req.body);
    if (body.correctOptionIndex !== undefined && body.correctOptionIndex >= body.options.length) {
      throw new HttpError(400, "validation_failed", "correctOptionIndex must point at an option");
    }
    const user = req.user;
    const options = body.options.map((text) => ({ id: randomUUID().slice(0, 8), text }));
    const pollId = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      requireLive(await moderated(tx, user, id));
      const [row] = await tx<{ id: string }[]>`
        insert into live_polls (tenant_id, session_id, question, options, correct_option_id)
        values (${user.tid}, ${id}, ${body.question}, ${tx.json(options)},
                ${body.correctOptionIndex !== undefined ? options[body.correctOptionIndex]!.id : null})
        returning id
      `;
      return row!.id;
    });
    await pushPoll(c, user.tid, id, pollId, user);
    const [poll] = await withTenant(sql, { tenantId: user.tid, userId: user.sub }, (tx) =>
      repo.polls(tx, id, user.sub, true, pollId),
    );
    return reply.status(201).send({ poll });
  });

  app.post("/v1/live-sessions/:id/polls/:pollId/vote", authed, async (req) => {
    const { id, pollId } = PollParams.parse(req.params);
    const { optionId } = parseBody(VoteRequest, req.body);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      requireLive(await visible(tx, user, id));
      const [poll] = await tx<{ status: string; options: { id: string }[] }[]>`
        select status, options from live_polls where id = ${pollId} and session_id = ${id}
      `;
      if (!poll) throw notFound("poll");
      if (poll.status !== "open") throw new HttpError(409, "poll_closed", "this poll is closed");
      if (!poll.options.some((o) => o.id === optionId)) throw new HttpError(400, "bad_option", "unknown option");
      await tx`
        insert into live_poll_votes (tenant_id, poll_id, user_id, option_id) values (${user.tid}, ${pollId}, ${user.sub}, ${optionId})
        on conflict (poll_id, user_id) do update set option_id = excluded.option_id, voted_at = now()
      `;
    });
    await pushPoll(c, user.tid, id, pollId, user);
    return { ok: true };
  });

  app.post("/v1/live-sessions/:id/polls/:pollId/close", authed, async (req) => {
    const { id, pollId } = PollParams.parse(req.params);
    const user = req.user;
    await withTenant(sql, { tenantId: user.tid, userId: user.sub }, async (tx) => {
      await moderated(tx, user, id);
      const res =
        await tx`update live_polls set status = 'closed', closed_at = now() where id = ${pollId} and session_id = ${id} and status = 'open'`;
      if (res.count === 0) throw new HttpError(409, "poll_closed", "poll not found or already closed");
      const [poll] = await repo.polls(tx, id, user.sub, true, pollId);
      await appendEvent(
        tx,
        user.tid,
        "poll.closed",
        {
          sessionId: id,
          pollId,
          question: poll!.question,
          results: poll!.options.map((o) => ({ optionId: o.id, text: o.text, votes: o.votes })),
          correctOptionId: poll!.correctOptionId,
        },
        `live-sessions/${id}/polls/${pollId}`,
      );
    });
    await pushPoll(c, user.tid, id, pollId, user);
    return { ok: true };
  });
}
