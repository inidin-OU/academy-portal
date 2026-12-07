/** The AI studio, presentation videos, live tutor and presenter, translation and covers. */
import type { FastifyInstance } from "fastify";
import { coverRoutes } from "../modules/catalog/covers.js";
import { liveTutorRoutes } from "../modules/integrations/live-tutor.js";
import { aiStudioRoutes } from "../modules/integrations/studio.js";
import { presenterRoutes } from "../modules/presentations/presenter.js";
import { presentationVideoRoutes } from "../modules/presentations/video.js";
import { translationDocumentRoutes } from "../modules/translation/documents.js";
import { translationRoutes } from "../modules/translation/routes.js";
import type { AppContext } from "./context.js";

export async function registerStudio(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  await app.register(aiStudioRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    config,
    gateway: services.ai,
    proxy: services.mediaProxy,
  });
  await app.register(presentationVideoRoutes, { sql: services.sql, gateway: services.ai });
  await app.register(liveTutorRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    config,
    router: services.aiRouter,
    gateway: services.ai,
    redis: services.redis,
    proxy: services.mediaProxy,
  });
  await app.register(presenterRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    config,
    router: services.aiRouter,
    gateway: services.ai,
    redis: services.redis,
  });
  await app.register(translationRoutes, { sql: services.sql, keyring: services.keyring, config });
  await app.register(translationDocumentRoutes, {
    sql: services.sql,
    keyring: services.keyring,
    config,
    store: services.store,
  });
  await app.register(coverRoutes, {
    sql: services.sql,
    store: services.store,
    keyring: services.keyring,
    config,
    gateway: services.ai,
    proxy: services.mediaProxy,
  });
}
