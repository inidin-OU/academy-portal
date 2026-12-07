/** Programs, question banks, assignments, notifications, policies, SCORM, LTI tools, packages, HR, Teams, calendar and Slack. */
import type { FastifyInstance } from "fastify";
import { assignmentRoutes } from "../modules/assignments/routes.js";
import { calendarRoutes } from "../modules/calendar/routes.js";
import { hrEvidenceRoutes } from "../modules/hr/evidence-routes.js";
import { hrRoutes, hrWebhookRoutes } from "../modules/hr/routes.js";
import { learningToolRoutes } from "../modules/learning-standards/lti.js";
import { learningPackageRoutes } from "../modules/learning-standards/runtime.js";
import { questionBankRoutes } from "../modules/learning/banks.js";
import { msTeamsRoutes } from "../modules/msteams/routes.js";
import { notificationRoutes } from "../modules/notifications/routes.js";
import { policyRoutes } from "../modules/policies/routes.js";
import { programRoutes } from "../modules/programs/routes.js";
import { scormRoutes } from "../modules/scorm/routes.js";
import { slackEventRoutes, slackRoutes } from "../modules/slack/routes.js";
import type { AppContext } from "./context.js";

export async function registerTeaching(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  await app.register(programRoutes, { sql: services.sql });
  await app.register(questionBankRoutes, { sql: services.sql });
  await app.register(assignmentRoutes, {
    sql: services.sql,
    store: services.store,
    config,
    hub: services.hub,
    mailer: services.mailer,
  });
  await app.register(notificationRoutes, { sql: services.sql });
  await app.register(policyRoutes, { sql: services.sql });
  await app.register(scormRoutes, { sql: services.sql, store: services.store, config, redis: services.redis });
  await app.register(learningToolRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    toolKeys: services.toolKeys,
  });
  await app.register(learningPackageRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    store: services.store,
  });
  await app.register(hrRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    identities: services.identities,
    redis: services.redis,
    mailer: services.mailer,
    log: app.log,
    config,
    connectors: services.connectors,
  });
  await app.register(hrEvidenceRoutes, { sql: services.sql, keyring: services.keyring, config });
  await app.register(msTeamsRoutes, { sql: services.sql, keyring: services.keyring, config });
  await app.register(calendarRoutes, { sql: services.sql, keyring: services.keyring, config });
  await app.register(hrWebhookRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    identities: services.identities,
    redis: services.redis,
    mailer: services.mailer,
    log: app.log,
    config,
    connectors: services.connectors,
  });
  await app.register(slackRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    kms: services.kms,
    config,
    redis: services.redis,
  });
  await app.register(slackEventRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    kms: services.kms,
    config,
    redis: services.redis,
  });
}
