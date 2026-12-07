/** Company sign-in admin, teams, training compliance, management, job profiles, reports, rules, evidence, SCIM, certificates and SAML/SSO sign-in. */
import type { FastifyInstance } from "fastify";
import { BadgeIssuer } from "../interop/badges.js";
import { jobProfileRoutes } from "../modules/job-profiles/routes.js";
import { ruleRoutes } from "../modules/rules/routes.js";
import { scimRoutes } from "../modules/scim/routes.js";
import { ssoAdminRoutes } from "../modules/sso/routes.js";
import { samlSignInRoutes } from "../modules/sso/saml-signin.js";
import { ssoSignInRoutes } from "../modules/sso/signin.js";
import { certificateRoutes } from "../modules/teams/certificates.js";
import { trainingComplianceRoutes } from "../modules/teams/compliance.js";
import { externalEvidenceRoutes } from "../modules/teams/external-evidence-routes.js";
import { managementRoutes } from "../modules/teams/management-routes.js";
import { reportDefinitionRoutes } from "../modules/teams/report-definition-routes.js";
import { trainingReportRoutes } from "../modules/teams/report-routes.js";
import { teamRoutes } from "../modules/teams/routes.js";
import type { AppContext } from "./context.js";

export async function registerWorkforce(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  await app.register(ssoAdminRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    keyring: services.keyring,
    directory: services.directory,
    domains: services.domains,
    dns: services.dns,
  });
  await app.register(teamRoutes, {
    sql: services.sql,
    redis: services.redis,
    keyring: services.keyring,
    identities: services.identities,
    cellId: services.directory.self.id,
    graph: config.msGraph,
    google: config.googleApis,
  });
  await app.register(trainingComplianceRoutes, { sql: services.sql });
  await app.register(managementRoutes, { sql: services.sql, mailer: services.mailer, webUrl: config.webUrl });
  await app.register(jobProfileRoutes, { sql: services.sql });
  await app.register(trainingReportRoutes, { sql: services.sql });
  await app.register(reportDefinitionRoutes, { sql: services.sql });
  await app.register(ruleRoutes, {
    sql: services.sql,
    redis: services.redis,
    mailer: services.mailer,
    webUrl: config.webUrl,
  });
  await app.register(externalEvidenceRoutes, { sql: services.sql, keyring: services.keyring, store: services.store });
  await app.register(scimRoutes, {
    sql: services.sql,
    redis: services.redis,
    identities: services.identities,
    cellId: services.directory.self.id,
    apiUrl: config.cell.apiUrl,
  });
  await app.register(certificateRoutes, {
    sql: services.sql,
    issuer: new BadgeIssuer(services.kms, config.cell.apiUrl),
    webUrl: config.webUrl,
  });
  await app.register(samlSignInRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    keyring: services.keyring,
    directory: services.directory,
    identities: services.identities,
  });
  await app.register(ssoSignInRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    keyring: services.keyring,
    directory: services.directory,
    domains: services.domains,
    identities: services.identities,
  });
}
