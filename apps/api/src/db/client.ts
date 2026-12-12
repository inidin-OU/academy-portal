/** PostgreSQL connections, tenant transaction scope and database error classification. */
import postgres from "postgres";
import { caTls, urlHost } from "./tls.js";
import { platformTimeZone } from "../time/platform-zone.js";

export type Sql = postgres.Sql<{}>;
export type Tx = postgres.TransactionSql<{}>;

/**
 * caFile: the database server's CA (DATABASE_SSL_CA_FILE, ADR 0428), read from the environment when not
 * given, so every command line tool gets it as the API does. With it the certificate is checked
 * against that CA alone, whatever sslmode the URL says.
 */
export function createSql(url: string, opts: { max?: number; caFile?: string; timeZone?: string } = {}): Sql {
  const ssl = caTls(opts.caFile ?? (process.env.DATABASE_SSL_CA_FILE || undefined), "postgres", urlHost(url));
  const timeZone = opts.timeZone ?? sessionTimeZone();
  return postgres(url, {
    max: opts.max ?? 10,
    ...(ssl ? { ssl } : {}),
    // Column names only. postgres.camel would also rename keys *inside* JSON
    // values on read, which corrupts stored documents such as model messages
    // that must be replayed byte for byte (e.g. `search_result_index`).
    transform: { column: { from: postgres.toCamel, to: postgres.fromCamel } },
    onnotice: () => {},
    // The operator's tables are the admin console's, in its schema `platform` (ADR 0449): found after
    // the portal's own, and still in `public` on an installation before the move. The role's setting
    // (deploy/db/setup.sh) says the same, for psql in the deploy scripts.
    // Every session counts in the platform zone (ADR 0535), set here when it connects (a startup parameter,
    // as SET TIME ZONE): never the database server's own setting. academy.platform_time_zone names the platform zone
    // itself, also where the session counts in another (the tests' zone shaker): a trigger's last fallback for a
    // customer's zone (migration 0550).
    connection: {
      search_path: "public, platform",
      TimeZone: timeZone,
      "academy.platform_time_zone": platformTimeZone(),
    },
  });
}

/**
 * The zone of the database sessions: the platform zone (PLATFORM_TIME_ZONE). Only the tests may count in
 * another one, TEST_DB_TIME_ZONE (the zone shaker, ADR 0535), to show that the code names its zones itself.
 */
export function sessionTimeZone(env: NodeJS.ProcessEnv = process.env): string {
  const shaken = env.NODE_ENV === "test" ? env.TEST_DB_TIME_ZONE?.trim() : undefined;
  return shaken || platformTimeZone(env);
}

export interface TenantContext {
  tenantId: string;
  /**
   * The person acting. Private spaces (mentoring workspaces) show their rows to their members
   * only, also at the row-level-security layer, so routes on those tables pass it.
   */
  userId?: string;
  /**
   * Platform work after the access check was done (pushing a session's state to everyone in it,
   * a download link that is its own permission): lifts the membership rule, see asSystem.
   */
  system?: boolean;
}

/**
 * Runs `fn` in a transaction scoped to one tenant. The transaction switches to
 * the unprivileged `academy_app` role, so PostgreSQL row-level security
 * policies (keyed on `app.tenant_id`, and `app.user_id` for private spaces)
 * apply to every statement inside it.
 */
export function withTenant<T>(sql: Sql, ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return sql.begin((tx) => inTenantTransaction(tx, ctx, fn)) as Promise<T>;
}

/** Runs tenant work on an already-open transaction, retaining the tenant role until that transaction ends. */
export async function inTenantTransaction<T>(tx: Tx, ctx: TenantContext, fn: (tx: Tx) => Promise<T>): Promise<T> {
  await tx`set local role academy_app`;
  await tx`select set_config('app.tenant_id', ${ctx.tenantId}, true)`;
  if (ctx.userId) await tx`select set_config('app.user_id', ${ctx.userId}, true)`;
  if (ctx.system) await asSystem(tx);
  return fn(tx);
}

/**
 * Lifts the membership rule of private spaces for the rest of the transaction. Only for the
 * platform's own duties (erasure, a person's data export, key rotation, reminders), never to
 * show content to staff.
 */
export async function asSystem(tx: Tx): Promise<void> {
  await tx`select set_config('app.system', 'on', true)`;
}

export function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/** The change would leave an organisation without an administrator (trigger in migrations/0063_roles.sql). */
export function isLastAdmin(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "AC001";
}

/** The change would mix account scopes (ADR 0023; triggers in migrations/0100_account_scope.sql and 0102_learner_records.sql). */
export function isAccountScopeViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "AC002";
}
