/** What the contract duties share: their dependencies, the length of a day and who among an organisation is told. */
import type { Locale } from "@academy/contracts";
import type { Sql } from "../../../db/client.js";
import type { Config } from "../../../config.js";
import type { Mailer } from "../../../mail/mailer.js";

/** A day in milliseconds, for the notice period and the time an export is kept. */
export const DAY = 86_400_000;

/** What the contract duties are given: the database, the mailer and the configuration. */
export type Deps = { sql: Sql; mailer: Mailer; config: Config };
/** One of the organisation's global administrators, as a mail addresses them. */
export type Admin = { email: string; name: string; locale: Locale | null };

/** The organisation's global administrators who can be told: not erased, not suspended. */
export const globalAdminsOf = (sql: Sql, tenantId: string) => sql<Admin[]>`
  select email, name, locale from users where tenant_id = ${tenantId} and 'global_admin' = any(roles) and erased_at is null and suspended_at is null`;

/** Where the organisation's administrators see their contracts. */
export const contractsLink = (config: Config) => `${config.webUrl}/admin/organisation#contracts`;
