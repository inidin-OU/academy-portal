/**
 * The HR sync (ADR 0039): an organisation's HR connection read and applied here, by hand, daily or on a webhook.
 *
 * The parts are in sync/: the shapes (types.ts), the source per connection kind (sources.ts), the run
 * (run.ts, finish.ts, checks.ts), the comparison and its steps (compare*.ts), the teams (teams.ts) and the
 * scheduled runs (schedule.ts). This file is what the rest imports.
 */
export { F_HR_CREDENTIALS, toRun } from "./sync/types.js";
export type { ConnectionRow, HrCredentials, HrDeps, RunRow } from "./sync/types.js";
export { sourceFor } from "./sync/sources.js";
export { assertHrAdmin } from "./sync/checks.js";
export { runHrSync } from "./sync/run.js";
export { dueHrConnections, dueHrWebhookConnections, runDueHrSyncs, runPendingHrWebhooks } from "./sync/schedule.js";
