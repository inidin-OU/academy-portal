import type { FastifyReply, FastifyRequest } from "fastify";

/**
 * The caching a signed-in answer gets when its route sets none (ADR 0292): it holds personal data,
 * so neither the browser nor a shared cache keeps it, and it isn't left on a shared device after
 * sign-out. Routes that set their own caching keep it (signed pictures, covers, calendar feeds);
 * answers without a session are left as they are.
 */
export const PRIVATE_NO_STORE = "private, no-store";

export function privateByDefault(req: FastifyRequest, reply: FastifyReply): void {
  if (req.headers.authorization && !reply.hasHeader("cache-control")) reply.header("cache-control", PRIVATE_NO_STORE);
}
