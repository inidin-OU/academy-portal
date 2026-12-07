/**
 * What the lab project route parts share, built once per registration: the services, the route
 * option, the request's actor and the Pro check.
 */
import type { FastifyInstance } from "fastify";
import type { Sql } from "../../../db/client.js";
import { HttpError } from "../../../errors.js";
import type { Claims } from "../../../auth/plugin.js";
import { accountIdOf } from "../../../auth/accounts.js";
import { premiumActive } from "../../../auth/premium.js";
import type { Config } from "../../../config.js";
import type { CollabServer } from "../../../collab/server.js";
import type { Sandbox } from "../../../labs/sandbox.js";
import { labActor, labCourseTeam, type LabActor } from "./actor.js";

/** What the lab registration hands the lab project routes. */
export interface LabProjectDeps {
  sql: Sql;
  config: Config;
  sandbox: Sandbox;
  collab: CollabServer;
  onQueued: () => void;
  onFilesSaved?: (projectId: string, files: Record<string, string>) => Promise<void>;
}

/** The lab project routes' shared context. */
export type LabProjectContext = ReturnType<typeof labProjectContext>;

/** Builds the shared context; the route option is made once so every route shares the same one. */
export function labProjectContext(app: FastifyInstance, deps: LabProjectDeps) {
  const { sql } = deps;
  const authed = { preHandler: [app.authenticateAccount] };
  const actorOf = (claims: Claims) => labActor(sql, claims);

  /** Free learners keep the lab with Pro (ADR 0107): as a platform account, or as a catalogue learner of an organisation. */
  async function requirePro(actor: LabActor): Promise<void> {
    if (actor.kind === "user" && !actor.external) return;
    if (await labCourseTeam(sql, actor)) return;
    const accountId = actor.kind === "account" ? actor.accountId : await accountIdOf(sql, actor.claims);
    if (!accountId || !(await premiumActive(sql, accountId)))
      throw new HttpError(403, "pro_required", "the lab comes with Pro");
  }

  return { ...deps, authed, actorOf, requirePro };
}
