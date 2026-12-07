/** Creative Space, the community, legal and operator texts, the mascot, the learning app, pricing, Pro, the trash, content notices, own courses and course kits. */
import type { FastifyInstance } from "fastify";
import { courseAudioRoutes } from "../audio/routes.js";
import { companionModelRoutes } from "../companion/model-routes.js";
import { companionPolicyRoutes } from "../companion/policy-profiles.js";
import { appPushRoutes } from "../companion/push.js";
import { appSyncRoutes } from "../companion/sync-relay.js";
import { organisationMascotRoutes } from "../mascot/org-routes.js";
import { organisationMascotTextRoutes } from "../mascot/org-texts.js";
import { mascotRoutes } from "../mascot/routes.js";
import { billingRoutes } from "../modules/billing/routes.js";
import { commonsCourseRoutes } from "../modules/commons/register.js";
import { communityRoutes } from "../modules/community/routes.js";
import { contentNoticeRoutes } from "../modules/content-notices/routes.js";
import { creativeArtifactRoutes } from "../modules/creative/artifacts.js";
import { creativeAssetRoutes } from "../modules/creative/assets.js";
import { creativeAssistantRoutes } from "../modules/creative/assistant.js";
import { creativeBoardRoutes } from "../modules/creative/board.js";
import { creativeClassRoutes } from "../modules/creative/classes.js";
import { creativeClassroomRoutes } from "../modules/creative/classroom.js";
import { courseKitRoutes } from "../modules/creative/course-kits.js";
import { materialCatalogRoutes } from "../modules/creative/material-catalog.js";
import { materialPictureRoutes } from "../modules/creative/material-pictures.js";
import { creativePerceptionRoutes } from "../modules/creative/perception.js";
import { creativeProjectRoutes } from "../modules/creative/projects.js";
import { creativeReviewRoutes } from "../modules/creative/reviews.js";
import { creativeRoutes } from "../modules/creative/routes.js";
import { creativeTextRoutes } from "../modules/creative/text.js";
import { creativeVariantRoutes } from "../modules/creative/variants.js";
import { contractAcceptanceRoutes } from "../modules/legal/acceptance-routes.js";
import { legalRoutes } from "../modules/legal/routes.js";
import { premiumRoutes } from "../modules/premium/routes.js";
import { pricingRoutes } from "../modules/pricing/routes.js";
import { proRoutes } from "../modules/pro/routes.js";
import { securityContactRoutes } from "../modules/security-contact/routes.js";
import { terminationRoutes } from "../modules/terminations/routes.js";
import { trashRoutes } from "../modules/trash/routes.js";
import { operatorRoutes } from "../operator/routes.js";
import type { AppContext } from "./context.js";

export async function registerContent(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  await app.register(securityContactRoutes, {
    sql: services.sql,
    contact: () => config.securityContact,
    webUrl: config.webUrl,
  });
  await app.register(creativeRoutes, { sql: services.sql, config });
  await app.register(creativeArtifactRoutes, { sql: services.sql });
  await app.register(creativeBoardRoutes, { sql: services.sql, redis: services.redis });
  await app.register(creativeAssistantRoutes, { sql: services.sql, redis: services.redis, gateway: services.ai });
  await app.register(communityRoutes, {
    sql: services.sql,
    redis: services.redis,
    config,
    store: services.store,
    keyring: services.keyring,
    kms: services.kms,
    proxies: services.proxies,
    mailer: services.mailer,
  });
  await app.register(legalRoutes, { sql: services.sql, config });
  await app.register(operatorRoutes, { sql: services.sql, config });
  await app.register(mascotRoutes, { sql: services.sql });
  await app.register(appPushRoutes, { sql: services.sql, kms: services.kms });
  await app.register(appSyncRoutes, { sql: services.sql, redis: services.redis, store: services.store });
  await app.register(companionPolicyRoutes, { sql: services.sql, kms: services.kms, apiUrl: config.cell.apiUrl });
  await app.register(companionModelRoutes, {
    sql: services.sql,
    redis: services.redis,
    kms: services.kms,
    store: services.store,
    apiUrl: config.cell.apiUrl,
  });
  await app.register(organisationMascotRoutes, { sql: services.sql, redis: services.redis });
  await app.register(organisationMascotTextRoutes, {
    sql: services.sql,
    redis: services.redis,
    keyring: services.keyring,
    config,
  });
  await app.register(pricingRoutes, { sql: services.sql, config });
  await app.register(billingRoutes, { sql: services.sql, config, mailer: services.mailer });
  await app.register(proRoutes, { sql: services.sql, redis: services.redis, config, gateway: services.ai });
  await app.register(trashRoutes, { sql: services.sql, store: services.store });
  await app.register(contentNoticeRoutes, {
    sql: services.sql,
    redis: services.redis,
    mailer: services.mailer,
    config,
    keyring: services.keyring,
  });
  // A person's own course runs (ADR 0147) and an organisation's courses on request.
  await app.register(commonsCourseRoutes, { services, config });
  // Listening to a course (ADR 0438).
  await app.register(courseAudioRoutes, { sql: services.sql, store: services.store });
  await app.register(premiumRoutes, { sql: services.sql, config, kms: services.kms, mailer: services.mailer });
  await app.register(terminationRoutes, { sql: services.sql, config, redis: services.redis, mailer: services.mailer });
  await app.register(contractAcceptanceRoutes, { sql: services.sql, redis: services.redis });
  await app.register(creativeClassRoutes, { sql: services.sql });
  await app.register(creativeAssetRoutes, { sql: services.sql, store: services.store, config });
  await app.register(creativeReviewRoutes, { sql: services.sql, store: services.store });
  await app.register(creativeProjectRoutes, { sql: services.sql });
  await app.register(creativeClassroomRoutes, { sql: services.sql, kms: services.kms });
  await app.register(courseKitRoutes, { sql: services.sql, kms: services.kms });
  await app.register(materialCatalogRoutes, { sql: services.sql });
  await app.register(materialPictureRoutes, {
    store: services.store,
    allowPrivate: config.env === "test",
    proxy: services.proxies.area("materials"),
    config,
  });
  await app.register(creativePerceptionRoutes, { sql: services.sql });
  await app.register(creativeVariantRoutes, { sql: services.sql });
  await app.register(creativeTextRoutes, {
    sql: services.sql,
    redis: services.redis,
    apiUrl: config.cell.apiUrl,
    isLocal: (id?: string) => services.directory.isLocal(id),
  });
}
