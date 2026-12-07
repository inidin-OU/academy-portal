/** What every class route uses: the services and the two guards (sign-in plus a permission), built once for all route groups. */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { requirePermission } from "../../auth/plugin.js";
import type { MailDeps } from "../../auth/invitations.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { Mailer } from "../../mail/mailer.js";
import type { Config } from "../../config.js";
import type { Sql } from "../../db/client.js";

/** The class routes' services. */
export interface ClassDeps {
  sql: Sql;
  redis: Redis;
  config: Config;
  directory: CellDirectory;
  identities: IdentityDirectory;
  mailer: Mailer;
}

/** The services and the guards: `teaching` for trainers, `admins` for who manages the organisation. */
export function openClasses(app: FastifyInstance, { sql, redis, config, directory, identities, mailer }: ClassDeps) {
  const teaching = { preHandler: [app.authenticate, requirePermission("teach")] };
  const admins = { preHandler: [app.authenticate, requirePermission("manageOrg")] };
  const mail: MailDeps = { sql, mailer, config };
  return { app, sql, redis, config, directory, identities, teaching, admins, mail };
}

/** What every class route group receives from `openClasses`. */
export type ClassContext = ReturnType<typeof openClasses>;
