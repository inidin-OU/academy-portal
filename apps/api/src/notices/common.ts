/** The services the parts of the notices module share; here so that no part imports the barrel notices.ts. */
import type { Redis } from "ioredis";
import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { Mailer } from "../mail/mailer.js";

export interface NoticeDeps {
  sql: Sql;
  redis: Redis;
  mailer: Mailer;
  config: Config;
  log?: { warn(obj: unknown, msg?: string): void };
}
export type MailDeps = Pick<NoticeDeps, "sql" | "mailer" | "config" | "log">;
