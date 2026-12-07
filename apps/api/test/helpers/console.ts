// What the admin console does for the platform, done by the tests (the portal has no write path for it): the
// console's stand-in for Creative Space and lab authors, the marketplace switch, platform settings, a platform
// knowledge provider, the payout runs it lists and the platform jobs it asks for. Its own module because it
// writes the console's tables straight in the database.
import type postgres from "postgres";
import type {
  KnowledgeProviderView,
  PayoutRunView,
  PayoutView,
  PayoutWithheld,
  PlatformSettings,
  SaveKnowledgeProviderRequest,
} from "@academy/contracts";
import { PlatformJobRunner, type PlatformJobDeps } from "../../src/ops/platform-jobs.js";
import type { Sql } from "../../src/db/client.js";
import type { TestContext } from "./app.js";
import { withSecondStep } from "./accounts.js";

/**
 * What the admin console writes for the platform (ADR 0450), as the tests' stand-in for it: the
 * platform's Creative Space switch and its trainers, the lab's reference authors. The console's team
 * has no portal account; the answers look like a route's, so a test checks them the same way. The
 * console appoints only accounts with a second step: the stand-in gives them one.
 */
export interface ConsoleStandIn {
  creative(enabled: boolean): Promise<{ statusCode: number }>;
  trainer(email: string, enabled: boolean): Promise<{ statusCode: number }>;
  referenceAuthor(accountId: string, enabled: boolean): Promise<{ statusCode: number }>;
}
/** The console's stand-in on the test's database (see ConsoleStandIn). */
export function consoleStandIn(ctx: TestContext): ConsoleStandIn {
  const sql = ctx.services.sql;
  return {
    async creative(enabled) {
      await sql`insert into creative_settings (scope_key, tenant_id, enabled) values ('platform', null, ${enabled})
        on conflict (scope_key) do update set enabled = excluded.enabled, updated_at = now()`;
      return { statusCode: 200 };
    },
    async trainer(email, enabled) {
      const [account] = await sql<
        { id: string }[]
      >`select id from accounts where email = ${email.toLowerCase()} and tenant_id is null`;
      if (!account) return { statusCode: 404 };
      if (enabled) {
        await withSecondStep(ctx, account.id);
        await sql`insert into creative_trainers (account_id, assigned_by) values (${account.id}, null) on conflict do nothing`;
      } else {
        // As the console does: the trainer's memberships end with the designation.
        await sql`update creative_members set status = 'revoked', role = 'student', updated_at = now() where account_id = ${account.id} and role = 'trainer'`;
        await sql`delete from creative_trainers where account_id = ${account.id}`;
      }
      return { statusCode: 200 };
    },
    async referenceAuthor(accountId, enabled) {
      if (enabled) {
        await withSecondStep(ctx, accountId);
        await sql`insert into lab_reference_authors (account_id) values (${accountId}) on conflict do nothing`;
      } else await sql`delete from lab_reference_authors where account_id = ${accountId}`;
      return { statusCode: 200 };
    },
  };
}

/**
 * The platform's marketplace (ADR 0200), set straight in the database: organisations without their
 * own Stripe sell through the platform's account (the test's `stripe` double). Reset with `{ enabled: false }`.
 */
export async function setMarketplace(
  ctx: TestContext,
  m: { enabled: boolean; allowOwn?: boolean; allowMarketplace?: boolean },
) {
  await ctx.services
    .sql`update platform_marketplace set enabled = ${m.enabled}, allow_own = ${m.allowOwn ?? true}, allow_marketplace = ${m.allowMarketplace ?? true}`;
  if (!m.enabled) await ctx.services.sql`delete from organisation_payments`;
}

/** What the admin console writes when the operator changes a platform setting (no write path in the portal). */
export async function saveSettings(sql: Sql, settings: Partial<PlatformSettings>, by: string | null = null) {
  for (const [key, value] of Object.entries(settings)) {
    if (value === undefined) continue;
    await sql`
      insert into platform_settings (key, value, updated_by) values (${key}, ${sql.json(value as postgres.JSONValue)}, ${by})
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
  }
}

/**
 * A platform knowledge provider as the admin console writes it (the portal reads and tests them,
 * it has no way to save one): inserted, or changed when `id` is given. Returns the portal's view of it.
 */
export async function platformKnowledgeProvider(
  ctx: TestContext,
  body: SaveKnowledgeProviderRequest,
  id: string | null = null,
): Promise<KnowledgeProviderView> {
  const sql = ctx.services.sql;
  const secret = body.secret ? ctx.services.kms.sealSecret(body.secret).toString("base64") : undefined;
  const values = {
    name: body.name,
    protocol: body.protocol,
    endpoint: body.endpoint,
    auth_header: body.authHeader ?? null,
    config: sql.json((body.protocol === "rest" ? body.rest! : body.mcp!) as never),
    rights: body.rights,
    duties: body.duties,
    cautions: body.cautions ?? null,
    terms_url: body.termsUrl ?? null,
    contract: body.contract ?? null,
    trust: body.trust,
    languages: body.languages,
    enabled: body.enabled,
    cost_per_call: body.costPerCall,
    monthly_eur: body.monthlyEur ?? null,
  };
  const [row] = id
    ? await sql<{ id: string }[]>`
        update platform.knowledge_providers set ${sql(values)}, ${secret === undefined ? sql`updated_at = now()` : sql`secret = ${secret}, updated_at = now()`}
        where id = ${id} and tenant_id is null returning id`
    : await sql<
        { id: string }[]
      >`insert into platform.knowledge_providers ${sql({ ...values, tenant_id: null, secret: secret ?? null })} returning id`;
  return (await ctx.services.commons.providers.list(null)).find((p) => p.id === row!.id)!;
}

interface RunRow {
  id: string;
  number: string;
  provider: PayoutRunView["provider"];
  status: PayoutRunView["status"];
  cutoff: Date;
  preparedAt: Date;
  preparedBy: string | null;
  releasedAt: Date | null;
  releasedBy: string | null;
}
interface PayoutRow {
  id: string;
  runId: string;
  tenantId: string;
  slug: string;
  name: string;
  amountCents: number;
  currency: string;
  status: PayoutView["status"];
  withheld: PayoutWithheld[];
  statementNumber: string | null;
  paidAt: Date | null;
  failedReason: string | null;
}

const toPayout = (p: PayoutRow): PayoutView => ({
  id: p.id,
  tenantId: p.tenantId,
  slug: p.slug,
  name: p.name,
  amountCents: p.amountCents,
  currency: p.currency,
  status: p.status,
  withheld: p.withheld,
  statementNumber: p.statementNumber,
  paidAt: p.paidAt?.toISOString() ?? null,
  failedReason: p.failedReason,
});

const payoutsOf = (sql: Sql, runIds: string[]) => sql<PayoutRow[]>`
  select p.id, p.run_id, p.tenant_id, t.slug, t.name, p.amount_cents, p.currency, p.status, p.withheld, p.statement_number, p.paid_at, p.failed_reason
  from marketplace_payouts p join tenants t on t.id = p.tenant_id where p.run_id = any(${runIds}::uuid[]) order by t.name`;

/** What the admin console lists: the payout runs with their payouts, newest first (the portal has no screen for it). */
export async function payoutRuns(sql: Sql, limit = 24): Promise<PayoutRunView[]> {
  const rows = await sql<RunRow[]>`
    select r.id, r.number, r.provider, r.status, r.cutoff, r.prepared_at, pa.name as prepared_by, r.released_at, ra.name as released_by
    from marketplace_payout_runs r left join accounts pa on pa.id = r.prepared_by left join accounts ra on ra.id = r.released_by
    order by r.number desc limit ${limit}`;
  const payouts = rows.length
    ? await payoutsOf(
        sql,
        rows.map((r) => r.id),
      )
    : [];
  return rows.map((r) => ({
    id: r.id,
    number: Number(r.number),
    provider: r.provider,
    status: r.status,
    cutoff: r.cutoff.toISOString(),
    preparedAt: r.preparedAt.toISOString(),
    preparedBy: r.preparedBy,
    releasedAt: r.releasedAt?.toISOString() ?? null,
    releasedBy: r.releasedBy,
    payouts: payouts.filter((p) => p.runId === r.id).map(toPayout),
  }));
}

/** A platform job worker (ADR 0262) on the test's services; tests run its jobs one at a time. */
export function platformJobRunner(ctx: TestContext, overrides: Partial<PlatformJobDeps> = {}): PlatformJobRunner {
  return new PlatformJobRunner({
    sql: ctx.services.sql,
    redis: ctx.services.redis,
    mailer: ctx.services.mailer,
    directory: ctx.services.directory,
    config: ctx.config,
    identities: ctx.services.identities,
    collab: ctx.services.collab,
    store: ctx.services.store,
    keyring: ctx.services.keyring,
    forgetLabProject: (id) => ctx.services.labStates.forget(id),
    knowledgeProviders: ctx.services.commons.providers,
    intake: ctx.services.intake,
    kms: ctx.services.kms,
    log: { error: () => {}, warn: () => {} },
    ...overrides,
  });
}

/** A platform job's row after the worker took it: its status, result, error and file. */
export interface PlatformJobRow {
  status: string;
  result: Record<string, unknown> | null;
  error: string | null;
  errorDetail: string | null;
  blob: Buffer | null;
}

/** Asks for a platform job as the admin console does (a row, nothing else), lets the worker take every waiting job, and returns this one. */
export async function runPlatformJob(
  ctx: TestContext,
  runner: PlatformJobRunner,
  kind: string,
  payload: object,
  blob?: Buffer,
  requestedBy = "support@console.test",
): Promise<PlatformJobRow> {
  const [job] = await ctx.services.sql<{ id: string }[]>`
    insert into platform_jobs (kind, payload, blob, requested_by) values (${kind}, ${ctx.services.sql.json(payload as never)}, ${blob ?? null}, ${requestedBy}) returning id`;
  while (await runner.processNext());
  return (
    await ctx.services.sql<
      PlatformJobRow[]
    >`select status, result, error, error_detail, blob from platform_jobs where id = ${job!.id}`
  )[0]!;
}
