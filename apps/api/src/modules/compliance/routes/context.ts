/** What the compliance route parts share: the services, the administrators' route options and the erasure's deps. */
import type { FastifyInstance } from "fastify";
import type { Redis } from "ioredis";
import { z } from "zod";
import type { Sql } from "../../../db/client.js";
import type { requirePermission } from "../../../auth/plugin.js";
import type { TwoStep } from "../../../auth/mfa.js";
import type { Mailer } from "../../../mail/mailer.js";
import type { Config } from "../../../config.js";
import type { EraseDeps } from "../../../compliance/erase.js";
import type { CollabServer } from "../../../collab/server.js";
import type { Keyring } from "../../../crypto/keyring.js";
import type { PersonKeyring } from "../../../crypto/person-keys.js";
import type { IdentityDirectory } from "../../../cells/identities.js";
import type { ObjectStore } from "../../../storage/store.js";

/** The `:id` of a person's membership in a route's path. */
export const IdParams = z.object({ id: z.uuid() });

/** Where the sweep that deletes the accounts whose 48 hours are over is handed to the app. */
export interface AccountDeletions {
  finish?: (now?: Date) => Promise<number>;
}

/** The services the compliance routes use. */
export interface ComplianceDeps {
  sql: Sql;
  redis: Redis;
  collab: CollabServer;
  keyring: Keyring;
  personKeys: PersonKeyring;
  identities: IdentityDirectory;
  store: ObjectStore;
  twoStep: TwoStep;
  mailer: Mailer;
  config: Config;
  /** Filled with the sweep that deletes the accounts whose 48 hours are over (app.ts decorates it). */
  deletions?: AccountDeletions;
}

/** Route options: signed in, then allowed to manage the organisation. */
export interface AdminGuard {
  preHandler: [FastifyInstance["authenticate"], ReturnType<typeof requirePermission>];
}

/** The services plus the administrators' route options and what the erasures need, built once per registration. */
export interface ComplianceContext extends ComplianceDeps {
  admins: AdminGuard;
  erase: EraseDeps;
}
