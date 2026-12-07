import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import { HttpError, parseBody } from "../errors.js";

/*
 * A launch from a foreign LMS (cmi5, LTI) hands the browser a one-time ticket, not a session: the
 * address keeps no token in the history, and a ticket works
 * once, for two minutes. The launch page redeems it for the session and puts that in a cookie.
 */
const TTL_SECONDS = 120;
const keyOf = (ticket: string) => `launch-ticket:${createHash("sha256").update(ticket).digest("hex")}`;

/** A ticket for a session token, stored by its hash. */
export async function launchTicket(redis: Redis, token: string): Promise<string> {
  const ticket = randomBytes(32).toString("base64url");
  await redis.set(keyOf(ticket), token, "EX", TTL_SECONDS);
  return ticket;
}

const RedeemRequest = z.object({ ticket: z.string().min(20).max(200) });

export async function launchTicketRoutes(app: FastifyInstance, { redis }: { redis: Redis }) {
  /** The session of a launch, once: a second try, or one after two minutes, finds nothing. */
  app.post("/v1/launch/redeem", async (req) => {
    const { ticket } = parseBody(RedeemRequest, req.body);
    const token = await redis.getdel(keyOf(ticket));
    if (!token)
      throw new HttpError(
        404,
        "launch_ticket",
        "this launch expired or was already used; open it again from your learning platform",
      );
    return { token };
  });
}
