/** What the knowledge upload route parts share: the context built once per registration of the routes. */
import type { FastifyRequest, preHandlerHookHandler } from "fastify";
import { z } from "zod";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import type { Sql, Tx } from "../../db/client.js";
import type { KnowledgeIntake } from "../../knowledge/intake.js";
import type { tellUploader } from "../../knowledge/uploads.js";

/** The `:id` of an upload area or an upload in a route's path. */
export const IdParams = z.object({ id: z.uuid() });

/** Route options: signed in, a permission, knowledge switched on, and for uploads, a person in the web app. */
export interface UploadGuard {
  preHandler: preHandlerHookHandler[];
}

/** The services, the route options per audience and the helpers every upload route uses. */
export interface UploadContext {
  sql: Sql;
  keyring: Keyring;
  config: Config;
  intake: KnowledgeIntake;
  admins: UploadGuard;
  staff: UploadGuard;
  uploaders: UploadGuard;
  /** Whether the person administers the organisation: they see and decide everyone's uploads. */
  isAdmin: (req: FastifyRequest) => boolean;
  /** Runs `fn` in a transaction as the person's organisation. */
  tenant: <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) => Promise<T>;
  /** What the mail to an uploader about the decision needs. */
  mailDeps: Parameters<typeof tellUploader>[0];
}
