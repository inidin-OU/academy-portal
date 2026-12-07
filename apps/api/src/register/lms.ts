/** Foreign LMSs (ADR 0429): LTI, guests, launch tickets, account links and cmi5. */
import type { FastifyInstance } from "fastify";
import { launchTicketRoutes } from "../auth/launch-ticket.js";
import { cmi5Routes } from "../modules/cmi5/routes.js";
import { lmsLinkRoutes } from "../modules/lms-guests/links.js";
import { lmsGuestRoutes } from "../modules/lms-guests/routes.js";
import { ltiRoutes } from "../modules/lti/routes.js";
import type { AppContext } from "./context.js";

export async function registerLms(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  // Linking one's own account to a foreign LMS (ADR 0429, point 8): used by the cmi5 and LTI launches.
  const lmsLinks = {
    sql: services.sql,
    redis: services.redis,
    mailer: services.mailer,
    config,
    issue: (claims: Parameters<typeof app.jwt.sign>[0]) => app.jwt.sign({ ...claims, cid: config.cell.id }),
  };
  await app.register(ltiRoutes, {
    sql: services.sql,
    redis: services.redis,
    links: lmsLinks,
    config,
    toolKeys: services.toolKeys,
    issue: (claims) => app.jwt.sign({ ...claims, cid: config.cell.id }),
  });
  await app.register(lmsGuestRoutes, { sql: services.sql });
  await app.register(launchTicketRoutes, { redis: services.redis });
  await app.register(lmsLinkRoutes, lmsLinks);
  await app.register(cmi5Routes, {
    sql: services.sql,
    redis: services.redis,
    links: lmsLinks,
    config,
    kms: services.kms,
    issue: (claims) => app.jwt.sign({ ...claims, cid: config.cell.id }),
  });
}
