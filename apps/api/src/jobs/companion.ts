// The learning companion's background jobs: the app's models, push wake-ups, the vault migration and the radar.
import { fetchNextModel, sweepModelFiles } from "../companion/models.js";
import { startWaker } from "../companion/push.js";
import { migrateVault } from "../companion/vault.js";
import { mergeIntoPlatformMemory } from "../companion/merge.js";
import { CompanionJobs } from "../companion/memory.js";
import { CompanionRadar, mailNews } from "../companion/radar.js";
import { personalAcademy } from "../commons/academy.js";
import type { JobContext } from "./context.js";

/** The learning app's models: first after 30 seconds, then every minute. */
export function startModels({ services, log, config }: JobContext) {
  // The learning app's models (ADR 0378): files of deleted or changed rows leave the store, then the next pending file is fetched.
  let modelWork: Promise<unknown> | undefined;
  const tendModels = () => {
    if (!modelWork)
      modelWork = sweepModelFiles(services.sql, services.store)
        .then(() => fetchNextModel({ sql: services.sql, store: services.store, storageDir: config.storageDir, log }))
        .catch((err) => log.error({ err }, "model catalog maintenance failed"))
        .finally(() => {
          modelWork = undefined;
        });
  };
  const modelsFirst = setTimeout(tendModels, 30_000);
  const modelsTimer = setInterval(tendModels, 60_000);
  modelsFirst.unref();
  modelsTimer.unref();
  return { modelsFirst, modelsTimer };
}

/** Push wake-ups for paired devices, on a Redis connection of their own. */
export async function startPushWaker({ services, log, config }: JobContext) {
  // Push wake-ups for paired devices without Google (ADR 0386): every person's realtime topics, on a connection of their own.
  const pushConn = services.redis.duplicate();
  const stopWaker = await startWaker({
    sql: services.sql,
    kms: services.kms,
    sub: pushConn,
    subject: config.webUrl,
    log,
  });
  return { pushConn, stopWaker };
}

/** The companion's vault migration once, its work for later and its radar. */
export function startCompanion({ services, log, config }: JobContext) {
  // Conversations from before ADR 0138 move under their people's own keys, once; then free learners'
  // companion data at organisations goes into their one memory, the platform's (ADR 0352, migration 0399).
  void migrateVault(services.sql, services.personKeys, log)
    .catch((err: unknown) => log.error({ err }, "companion vault migration failed"))
    .then(() =>
      mergeIntoPlatformMemory(services.sql, services.personKeys, () => personalAcademy(services.sql, config.cell), log),
    )
    .catch((err: unknown) => log.error({ err }, "merging free learners' companion memories failed"));
  // The companion's work for later (ADR 0139): summaries of resting conversations, the people's own retention.
  const companionJobs = new CompanionJobs({
    sql: services.sql,
    keys: services.personKeys,
    gateway: services.ai,
    log,
    mail: (p) =>
      mailNews(
        services.sql,
        services.mailer,
        { webUrl: config.webUrl, apiUrl: config.cell.apiUrl, unsubscribe: config.keys.unsubscribe },
        p,
      ),
  });
  companionJobs.start();
  // The companion speaks up (ADR 0145): new courses for the people's wishes, resting learning paths.
  const companionRadar = new CompanionRadar({
    sql: services.sql,
    keys: services.personKeys,
    store: services.commons.store,
    log,
  });
  companionRadar.start();
  return { companionJobs, companionRadar };
}
