import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import type { Sql } from "../db/client.js";
import { accountIdOf } from "../auth/accounts.js";
import { isIanaZone } from "./platform-zone.js";

/** How long a session's reported zone is remembered: about a session's life (JWT_TTL is 8 h by default). */
const REMEMBER_SECONDS = 24 * 60 * 60;

/**
 * The zone a person's device reports (ADR 0535, point 5): any client may send it in the header `X-Time-Zone`
 * (the web app does on every request). It is stored as the account's detected zone when it changes, at most once
 * per session: Redis remembers the last one per session (`tz:<sid>`, else `tz:acc:<account>`) for a day. Only an
 * IANA name counts; a request without the header or with another value changes nothing. Only the last zone is
 * kept, never a history.
 */
export function trackZone(app: FastifyInstance, sql: Sql, redis: Redis): void {
  app.addHook("onRoute", (route) => {
    const before = route.preHandler ? (Array.isArray(route.preHandler) ? route.preHandler : [route.preHandler]) : [];
    route.preHandler = [
      ...before,
      async (req) => {
        const user = (req as { user?: { sub: string; acc?: string; sid?: string } }).user;
        const header = req.headers["x-time-zone"];
        if (!user || typeof header !== "string") return;
        const zone = header.trim();
        if (!isIanaZone(zone)) return;
        await noteZone(sql, redis, user, zone).catch((err: unknown) =>
          req.log.warn({ err }, "the device's time zone could not be noted"),
        );
      },
    ];
  });
}

/** Stores `zone` as the account's detected zone unless this session reported it already. */
export async function noteZone(
  sql: Sql,
  redis: Redis,
  user: { sub: string; acc?: string; sid?: string },
  zone: string,
): Promise<void> {
  const key = user.sid ? `tz:${user.sid}` : user.acc ? `tz:acc:${user.acc}` : `tz:user:${user.sub}`;
  if ((await redis.get(key)) === zone) return;
  const accountId = await accountIdOf(sql, user);
  if (accountId)
    await sql`update accounts set detected_time_zone = ${zone} where id = ${accountId} and detected_time_zone is distinct from ${zone}`;
  await redis.set(key, zone, "EX", REMEMBER_SECONDS);
}
