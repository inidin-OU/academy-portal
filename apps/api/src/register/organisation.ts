/** Profiles, the organisation, its audience, contracts, branding and directory, learning, notes, files, own courses, ratings, retention, boards, diagrams, tickets, messages and the inbox. */
import type { FastifyInstance } from "fastify";
import { diagramRoutes } from "../modules/diagrams/routes.js";
import { evaluationRoutes } from "../modules/evaluations/routes.js";
import { inboxRoutes } from "../modules/inbox/routes.js";
import { myCourseRoutes } from "../modules/learning/courses.js";
import { fileRoutes } from "../modules/learning/files.js";
import { noteRoutes } from "../modules/learning/notes.js";
import { coursePackageRoutes } from "../modules/learning/package.js";
import { ratingRoutes } from "../modules/learning/ratings.js";
import { learningRoutes } from "../modules/learning/routes.js";
import { onboardingRoutes } from "../modules/onboarding/routes.js";
import { organisationAudienceRoutes } from "../modules/organisation/audience-routes.js";
import { brandingRoutes } from "../modules/organisation/branding-routes.js";
import { contractRoutes } from "../modules/organisation/contracts.js";
import { directoryRoutes } from "../modules/organisation/directory.js";
import { organisationRoutes } from "../modules/organisation/routes.js";
import { platformMessageRoutes } from "../modules/platform-messages/routes.js";
import { profileRoutes } from "../modules/profile/routes.js";
import { retentionRoutes } from "../modules/retention/routes.js";
import { ticketRoutes } from "../modules/tickets/routes.js";
import { whiteboardRoutes } from "../modules/whiteboards/routes.js";
import type { AppContext } from "./context.js";

export async function registerOrganisation(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  await app.register(profileRoutes, { sql: services.sql, store: services.store });
  await app.register(organisationRoutes, { sql: services.sql, store: services.store });
  await app.register(organisationAudienceRoutes, { sql: services.sql });
  await app.register(contractRoutes, { sql: services.sql, config, mailer: services.mailer, store: services.store });
  await app.register(brandingRoutes, { services, config });
  await app.register(directoryRoutes, { sql: services.sql, config, directory: services.directory });
  await app.register(onboardingRoutes, { sql: services.sql });
  await app.register(learningRoutes, { sql: services.sql });
  await app.register(noteRoutes, { sql: services.sql, keyring: services.keyring });
  await app.register(fileRoutes, { sql: services.sql, store: services.store, config });
  await app.register(coursePackageRoutes, { config });
  await app.register(myCourseRoutes, { sql: services.sql, store: services.store });
  await app.register(ratingRoutes, { sql: services.sql });
  await app.register(evaluationRoutes, { sql: services.sql });
  await app.register(retentionRoutes, { sql: services.sql, store: services.store });
  await app.register(whiteboardRoutes, { sql: services.sql, config });
  await app.register(diagramRoutes, { sql: services.sql, store: services.store, config });
  await app.register(ticketRoutes, { sql: services.sql, store: services.store, mailer: services.mailer, config });
  await app.register(platformMessageRoutes, {
    sql: services.sql,
    kms: services.kms,
    mailer: services.mailer,
    config,
    hub: services.hub,
  });
  await app.register(inboxRoutes, {
    sql: services.sql,
    hub: services.hub,
    keyring: services.keyring,
    mailer: services.mailer,
    config,
  });
}
