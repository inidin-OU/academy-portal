/** Starts the directory team and knowledge principal sync jobs with their operator log. */
import { syncAllDirectoryTeams } from "../modules/teams/directory.js";
import { PrincipalResolver } from "../knowledge/principals.js";
import type { JobContext } from "./context.js";

/**
 * Teams from Microsoft Entra and Google Workspace groups, and who people are in the knowledge
 * sources. The resolver starts here; the teams' sync timers come later, in startTeamSync.
 */
export function startDirectories({ services, log, config }: JobContext) {
  // Teams from Microsoft Entra and Google Workspace groups: members follow the directory once a day.
  const directories = {
    sql: services.sql,
    redis: services.redis,
    keyring: services.keyring,
    identities: services.identities,
    cellId: config.cell.id,
    graph: config.msGraph,
    google: config.googleApis,
    log,
  };
  const syncTeams = () =>
    void syncAllDirectoryTeams(directories).catch((err) => log.error({ err }, "directory team sync failed"));
  // Who people are in the knowledge sources (ADR 0020): addresses, directory ids and groups, once a day.
  const principals = new PrincipalResolver(directories);
  if (config.knowledge.workers > 0) principals.start();
  return { syncTeams, principals };
}

/** The directory teams' sync: first after two minutes, then once a day. */
export function startTeamSync(syncTeams: () => void) {
  const syncFirst = setTimeout(syncTeams, 120_000);
  const syncTimer = setInterval(syncTeams, 24 * 3600_000);
  syncFirst.unref();
  syncTimer.unref();
  return { syncFirst, syncTimer };
}
