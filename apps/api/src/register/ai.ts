/** The AI learning companion, AI access, age, privacy choices and notices, dictation, reading aloud, realtime voice, languages, adaptive learning and analytics. */
import type { FastifyInstance } from "fastify";
import { liveNamesOf } from "../knowledge/live-names.js";
import { adaptiveRoutes } from "../modules/adaptive/routes.js";
import { ageRoutes } from "../modules/age/routes.js";
import { analyticsRoutes } from "../modules/analytics/routes.js";
import { languageRoutes } from "../modules/language/routes.js";
import { aiAccessRoutes } from "../modules/mentor/access.js";
import { mentorRoutes } from "../modules/mentor/routes.js";
import { privacyChoicesRoutes } from "../modules/privacy-choices/routes.js";
import { privacyNoticeRoutes } from "../modules/privacy-notices/routes.js";
import { dictationRoutes } from "../modules/voice/dictation.js";
import { currentNoticeVersions } from "../modules/voice/notice.js";
import { readAloudRoutes } from "../modules/voice/read-aloud.js";
import { voiceRealtimeRoutes } from "../modules/voice/realtime.js";
import type { AppContext } from "./context.js";

export async function registerAi(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  await app.register(mentorRoutes, {
    live: liveNamesOf(services),
    sql: services.sql,
    redis: services.redis,
    gateway: services.ai,
    hub: services.hub,
    keyring: services.keyring,
    personKeys: services.personKeys,
    commons: services.commons.store,
    kms: services.kms,
    config,
    vectors: services.vectors,
    embeddings: services.embeddings,
    router: services.aiRouter,
  });
  await app.register(aiAccessRoutes, {
    sql: services.sql,
    llm: services.ai.llm,
    platform: services.ai.platform,
    router: services.aiRouter,
  });
  await app.register(ageRoutes, { sql: services.sql });
  await app.register(privacyChoicesRoutes, {
    sql: services.sql,
    noticeVersions: (user, vendors, lang) =>
      currentNoticeVersions(
        { sql: services.sql, redis: services.redis, router: services.aiRouter },
        user,
        vendors,
        lang,
      ),
  });
  await app.register(privacyNoticeRoutes, { sql: services.sql });
  await app.register(dictationRoutes, {
    sql: services.sql,
    redis: services.redis,
    gateway: services.ai,
    router: services.aiRouter,
    speech: services.speech,
    keyring: services.keyring,
    kms: services.kms,
    config,
  });
  await app.register(readAloudRoutes, {
    sql: services.sql,
    redis: services.redis,
    gateway: services.ai,
    router: services.aiRouter,
    config,
  });
  await app.register(voiceRealtimeRoutes, {
    sql: services.sql,
    redis: services.redis,
    gateway: services.ai,
    router: services.aiRouter,
    region: config.cell.region,
  });
  await app.register(languageRoutes, {
    config,
    sql: services.sql,
    redis: services.redis,
    gateway: services.ai,
    router: services.aiRouter,
    store: services.store,
    personKeys: services.personKeys,
  });
  await app.register(adaptiveRoutes, { sql: services.sql, hub: services.hub });
  await app.register(analyticsRoutes, { sql: services.sql, prices: config.ai.prices });
}
