/** Labs: runs, projects, terminals, nodes, sessions, environments, git, milestones, tasks, hubs and collaboration. */
import type { FastifyInstance } from "fastify";
import { collabRoutes } from "../collab/routes.js";
import { previewConfigOf } from "../labs/preview.js";
import { gitBrowseRoutes } from "../modules/git/browse.js";
import { gitRoutes } from "../modules/git/routes.js";
import { hubRoutes } from "../modules/hubs/routes.js";
import { environmentTemplateRoutes } from "../modules/labs/environments.js";
import { labGitRoutes } from "../modules/labs/git.js";
import { labMilestoneRoutes } from "../modules/labs/milestones.js";
import { labNodeStatsRoutes } from "../modules/labs/node-stats.js";
import { labNodeOptions, labNodeRoutes } from "../modules/labs/nodes.js";
import { orgEnvironmentRoutes } from "../modules/labs/org-environments.js";
import { labProjectRoutes } from "../modules/labs/projects.js";
import { labRoutes } from "../modules/labs/routes.js";
import { labSessionRoutes } from "../modules/labs/sessions.js";
import { labProjectDataOptions, labStateDownloadRoutes } from "../modules/labs/state-download.js";
import { labTaskRoutes } from "../modules/labs/tasks.js";
import { labTerminalRoutes } from "../modules/labs/terminal.js";
import type { AppContext } from "./context.js";

export async function registerLabs(app: FastifyInstance, c: AppContext) {
  const { config, services } = c;
  const onQueued = () => services.labs.notify();
  await app.register(labRoutes, { sql: services.sql, config, sandbox: services.sandbox, onQueued });
  await app.register(labProjectRoutes, {
    sql: services.sql,
    config,
    sandbox: services.sandbox,
    collab: services.collab,
    onQueued,
    onFilesSaved: (id, files) => services.labSessions.push(id, files),
  });
  await app.register(labStateDownloadRoutes, labProjectDataOptions(services));
  await app.register(labTerminalRoutes, {
    sql: services.sql,
    config,
    sandbox: services.sandbox,
    redis: services.redis,
    apiUrl: config.cell.apiUrl,
    cellId: config.cell.id,
  });
  // Remote nodes fetch the agent file and the installer from here (ADR 0213); the API runs in apps/api.
  // The base labs they get come from this checkout's recipes (ADR 0488).
  await app.register(labNodeRoutes, labNodeOptions(config, services, app.log));
  await app.register(labSessionRoutes, {
    sql: services.sql,
    config,
    sessions: services.labSessions,
    preview: previewConfigOf(config),
    redis: services.redis,
    apiUrl: config.cell.apiUrl,
    cellId: config.cell.id,
  });
  await app.register(environmentTemplateRoutes, { sql: services.sql });
  await app.register(orgEnvironmentRoutes, { sql: services.sql });
  await app.register(gitRoutes, { sql: services.sql, config, git: services.git });
  await app.register(gitBrowseRoutes, { sql: services.sql, config, git: services.git });
  await app.register(labNodeStatsRoutes, { sql: services.sql });
  await app.register(labMilestoneRoutes, {
    sql: services.sql,
    sessions: services.labSessions,
    states: services.labStates,
    sessionGit: services.sessionGit,
  });
  await app.register(labGitRoutes, {
    sql: services.sql,
    sessions: services.labSessions,
    sessionGit: services.sessionGit,
  });
  await app.register(labTaskRoutes, {
    sql: services.sql,
    config,
    sandbox: services.sandbox,
    hub: services.hub,
    keyring: services.keyring,
    mailer: services.mailer,
    onQueued,
  });
  await app.register(hubRoutes, {
    sql: services.sql,
    hub: services.hub,
    collab: services.collab,
    config,
    sandbox: services.sandbox,
    onQueued,
  });
  await app.register(collabRoutes, {
    sql: services.sql,
    collab: services.collab,
    redis: services.redis,
    apiUrl: config.cell.apiUrl,
    cellId: config.cell.id,
  });
}
