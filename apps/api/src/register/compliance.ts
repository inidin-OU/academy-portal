/** Compliance and account deletions, and mentoring. */
import type { FastifyInstance } from "fastify";
import { type AccountDeletions, complianceRoutes } from "../modules/compliance/routes.js";
import { mentoringCallRoutes } from "../modules/mentoring/calls.js";
import { mentoringChatRoutes } from "../modules/mentoring/chat.js";
import { mentoringCourseRoutes } from "../modules/mentoring/courses.js";
import { mentoringLibraryRoutes } from "../modules/mentoring/library.js";
import { mentoringPackageRoutes } from "../modules/mentoring/packages.js";
import { mentoringPlanRoutes } from "../modules/mentoring/plan.js";
import { mentoringRoutes } from "../modules/mentoring/routes.js";
import type { AppContext } from "./context.js";

export async function registerCompliance(app: FastifyInstance, c: AppContext) {
  const { config, services, twoStep } = c;
  const deletions: AccountDeletions = {};
  await app.register(complianceRoutes, {
    sql: services.sql,
    redis: services.redis,
    collab: services.collab,
    keyring: services.keyring,
    personKeys: services.personKeys,
    identities: services.identities,
    store: services.store,
    twoStep,
    mailer: services.mailer,
    config,
    deletions,
  });
  // The accounts whose 48 hours are over: the plugin's hourly sweep, and tests.
  app.decorate("finishAccountDeletions", (now?: Date) => deletions.finish?.(now) ?? Promise.resolve(0));
  await app.register(mentoringRoutes, {
    sql: services.sql,
    hub: services.hub,
    keyring: services.keyring,
    webOrigin: config.corsOrigins[0] ?? "http://localhost:3000",
    mailer: services.mailer,
    config,
  });
  await app.register(mentoringChatRoutes, {
    sql: services.sql,
    hub: services.hub,
    keyring: services.keyring,
    mailer: services.mailer,
    store: services.store,
    webUrl: config.webUrl,
    config,
  });
  await app.register(mentoringPlanRoutes, { sql: services.sql, hub: services.hub });
  await app.register(mentoringCourseRoutes, { sql: services.sql, hub: services.hub });
  await app.register(mentoringLibraryRoutes, { sql: services.sql, hub: services.hub, collab: services.collab, config });
  await app.register(mentoringPackageRoutes, { sql: services.sql, hub: services.hub });
  await app.register(mentoringCallRoutes, { sql: services.sql, hub: services.hub });
}
