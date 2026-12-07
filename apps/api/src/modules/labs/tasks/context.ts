/**
 * What the lab task route parts share, built once per registration: the services, the inbox
 * delivery to learners' threads and the two route options.
 */
import type { FastifyInstance } from "fastify";
import type { Sql } from "../../../db/client.js";
import { requirePermission } from "../../../auth/plugin.js";
import type { Config } from "../../../config.js";
import type { Sandbox } from "../../../labs/sandbox.js";
import { deliver, type InboxDeps } from "../../../inbox/inbox.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { RealtimeHub } from "../../../realtime/hub.js";
import type { Mailer } from "../../../mail/mailer.js";

/** What the lab registration hands the lab task routes. */
export interface LabTaskDeps {
  sql: Sql;
  config: Config;
  sandbox: Sandbox;
  hub: RealtimeHub;
  keyring: Keyring;
  mailer: Mailer;
  onQueued: () => void;
}

/** The lab task routes' shared context. */
export type LabTaskContext = ReturnType<typeof labTaskContext>;

/** Builds the shared context; the route options are made once so every route shares the same ones. */
export function labTaskContext(app: FastifyInstance, deps: LabTaskDeps) {
  const { sql, hub, keyring, mailer, config } = deps;
  const inbox: InboxDeps = { sql, hub, keyring, mailer, config, log: app.log };
  /** Tells each learner in their own thread about the task, after the change is committed. */
  const tell = (tenantId: string, authorId: string, threads: string[]) => {
    for (const conversationId of threads)
      void deliver(inbox, tenantId, conversationId, authorId).catch((err: unknown) =>
        app.log.error({ err }, "lab task notification failed"),
      );
  };
  const authed = { preHandler: [app.authenticate] };
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };
  return { ...deps, tell, authed, teaching };
}
