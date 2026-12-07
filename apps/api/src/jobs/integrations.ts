import { AvatarJobRunner } from "../integrations/jobs.js";
import { ProviderDeletionRunner } from "../integrations/provider-deletions.js";
import { CourseTranslationRunner } from "../integrations/course-translation.js";
import type { JobContext } from "./context.js";

/** Runners for outside providers: AI videos, deletions at the providers, course translations. */
export function startIntegrationRunners({ services, log, config }: JobContext) {
  const aiVideo = new AvatarJobRunner({
    sql: services.sql,
    store: services.store,
    keyring: services.keyring,
    config,
    log,
  });
  aiVideo.start(config.aiVideo.workers);
  // Deletions at HeyGen, Synthesia, LiveAvatar and Mistral with the organisation's key, retried (ADR 0315).
  const providerDeletions = new ProviderDeletionRunner({ sql: services.sql, keyring: services.keyring, config, log });
  if (config.aiVideo.workers > 0) providerDeletions.start();
  const courseTranslations = new CourseTranslationRunner({
    sql: services.sql,
    store: services.store,
    keyring: services.keyring,
    config,
    log,
  });
  courseTranslations.start(1);
  return { aiVideo, providerDeletions, courseTranslations };
}
