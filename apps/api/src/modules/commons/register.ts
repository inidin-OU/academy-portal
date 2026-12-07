import type { FastifyInstance } from "fastify";
import type { Config } from "../../config.js";
import type { Services } from "../../services.js";
import { commonsMeRoutes } from "./me.js";
import { orgCourseRoutes } from "./org.js";

/** A person's own course runs (ADR 0147) and an organisation's courses on request: the commons' routes. */
export async function commonsCourseRoutes(
  app: FastifyInstance,
  { services, config }: { services: Services; config: Config },
) {
  await app.register(commonsMeRoutes, {
    sql: services.sql,
    store: services.commons.store,
    // The lesson pictures a course's PDF shows (ADR 0562).
    files: services.store,
    router: services.aiRouter,
    kms: services.kms,
    config,
  });
  await app.register(orgCourseRoutes, {
    sql: services.sql,
    store: services.commons.store,
    router: services.aiRouter,
    kms: services.kms,
    keyring: services.keyring,
    files: services.store,
    wikimediaUrl: config.commons.wikimediaUrl,
    providers: services.commons.providers,
    config,
  });
}
