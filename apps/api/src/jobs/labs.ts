import { knownRepoIds } from "../modules/git/repo-ids.js";
import { rollUpLabStats } from "../labs/stats.js";
import { PlaythroughRunner } from "../labs/playthrough.js";
import { platformKitPicker } from "../kits/models.js";
import type { JobContext } from "./context.js";

/** The lab runner, the sweeps of lab sessions and Git repositories, the lab statistics and the sandbox check. */
export function startLabs({ services, log, config }: JobContext) {
  services.labs.start(config.labs.workers);
  // Idle and overlong lab sessions stop with their files saved (ADR 0184).
  const sessionSweep = services.labsOnNodes
    ? setInterval(
        () => void services.labSessions.sweep().catch((err: unknown) => log.error({ err }, "lab session sweep failed")),
        60_000,
      )
    : undefined;
  sessionSweep?.unref();
  // Repositories whose row went (with a person, an account or an organisation) leave the disk too (ADR 0188).
  const gitSweep = services.git.enabled
    ? setInterval(
        () =>
          void knownRepoIds(services.sql)
            .then((known) => services.git.sweep(known))
            .catch((err: unknown) => log.error({ err }, "git repository sweep failed")),
        3_600_000,
      )
    : undefined;
  gitSweep?.unref();
  // The lab nodes' minutes become hours; old values go (ADR 0189).
  const labStatsTimer = setInterval(
    () =>
      void rollUpLabStats(services.sql).catch((err: unknown) => log.error({ err }, "lab statistics roll-up failed")),
    10 * 60_000,
  );
  labStatsTimer.unref();
  void services.sandbox.languages().then(
    (languages) =>
      languages.length
        ? log.info({ languages }, "lab nodes ready")
        : log.error("no lab node runs a language: code exercises wait until one does (Admin console → Lab nodes)"),
    (err: unknown) => log.error({ err }, "lab sandbox check failed"),
  );
}

/** Play-through runs of lab projects, where sessions run. */
export function startPlaythroughs({ services, log }: JobContext) {
  // Play-through runs of lab projects (ADR 0192): one at a time, where sessions run.
  const playthroughs = new PlaythroughRunner({
    sql: services.sql,
    sessions: services.labSessions,
    states: services.labStates,
    pick: platformKitPicker(services.aiRouter),
    log,
  });
  if (services.labsOnNodes) playthroughs.start();
  return playthroughs;
}
