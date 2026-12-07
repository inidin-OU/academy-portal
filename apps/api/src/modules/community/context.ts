/** What every community route uses: the services, the sign-in guard, the actor, the moderator's side, the post throttle. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Redis } from "ioredis";
import type { Mailer } from "../../mail/mailer.js";
import { limit } from "../../auth/ratelimit.js";
import { communityActor, type AreaRow, type CommunityActor } from "../../community/access.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { PlatformKms } from "../../crypto/kms.js";
import { type ObjectStore } from "../../storage/store.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";
import type { PlatformProxies } from "../../proxies/platform-proxies.js";

/** The community routes' services. */
export interface CommunityDeps {
  sql: Sql;
  redis: Redis;
  config: Config;
  store: ObjectStore;
  keyring: Keyring;
  kms: PlatformKms;
  proxies?: PlatformProxies;
  mailer: Mailer;
}

/** The services and the helpers that close over them. */
export function openCommunity(app: FastifyInstance, deps: CommunityDeps) {
  const { sql, redis, config, store, keyring, kms, proxies, mailer } = deps;
  const authed = {
    preHandler: [
      app.authenticateAccount,
      async (_req: FastifyRequest, reply: FastifyReply) => {
        reply.header("Cache-Control", "private, no-store");
      },
    ],
  };
  // Access tokens act as the person (ADR 0175); communityActor keeps the platform team's side from them.
  const actorOf = (req: FastifyRequest) => communityActor(sql, req.user);
  const noticeDeps = { sql, redis, mailer, config, log: app.log };
  /**
   * Which side a moderator decides for (ADR 0332): the public areas and a platform space's rooms are
   * the platform's; an organisation's, a class's and an organisation's rooms the organisation's.
   */
  const moderatorSide = async (
    a: CommunityActor,
    area: AreaRow,
  ): Promise<{ by: "platform" | "organisation"; tenantId: string | null }> => {
    if (area.kind === "general") return { by: "platform", tenantId: null };
    let tenantId = area.tenantId;
    if (!tenantId && area.spaceId)
      tenantId =
        (await sql<{ tenantId: string | null }[]>`select tenant_id from creative_spaces where id = ${area.spaceId}`)[0]
          ?.tenantId ?? null;
    return tenantId && a.userId ? { by: "organisation", tenantId } : { by: "platform", tenantId };
  };

  const throttle = (a: CommunityActor) => limit(redis, `community:post:${a.accountId}`, 30, 10 * 60);

  return {
    app,
    sql,
    redis,
    config,
    store,
    keyring,
    kms,
    proxies,
    mailer,
    authed,
    actorOf,
    noticeDeps,
    moderatorSide,
    throttle,
  };
}

export type CommunityContext = ReturnType<typeof openCommunity>;
