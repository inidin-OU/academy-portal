/**
 * An organisation that left is erased after it had its time to retrieve its data (ADR 0315; Terms
 * for Organisations § 11(3) and § 16(3), data processing agreement § 7). It left by switching to
 * another provider (the switch request's `retrieve_until`) or because the platform terminated the
 * Terms (a `termination` in force, then 30 days to export, § 11(3)). ORG_DELETE_AFTER_EXPORT_DAYS
 * (7–30, default 30) after that time ends it is due. The date is anchored to the retrieval end, never
 * to when the sweep happens. Administrators are told when scheduled and 7 days before; the team
 * gets a preparation ticket at the final notice and erases it when due with the
 * platform job `erase_organisation`. An authenticated, documented controller instruction can instead request
 * earlier erasure.
 */

import type { Redis } from "ioredis";
import { showTrash } from "../../trash/trash.js";
import type { Locale } from "@academy/contracts";
import type { Config } from "../../config.js";
import type { Keyring } from "../../crypto/keyring.js";
import { withTenant, type Sql } from "../../db/client.js";
import { retryTransaction } from "../../db/retry.js";
import { tenantTableColumns } from "../../db/catalog.js";
import { HttpError } from "../../errors.js";
import type { Mailer } from "../../mail/mailer.js";
import { renderMail } from "../../mail/templates.js";
import type { ObjectStore } from "../../storage/store.js";
import type { CellDirectory } from "../../cells/directory.js";
import type { IdentityDirectory } from "../../cells/identities.js";
import { REVOKE_FOREVER, revokeTokens } from "../../auth/plugin.js";
import { dropAccountIfUnused } from "../../compliance/erase.js";
import { operatorSettings } from "../../operator/operator.js";
import { deleteAllNow, queueDeletion, queueVideoCopies } from "../../integrations/provider-deletions.js";
import { ticketCall } from "../tickets/console.js";
import { fileTicket } from "../tickets/routes.js";
import { saveErasureLog, type ErasureEntry } from "../../compliance/erasure-log.js";
import { eraseRows } from "./erasure-rows.js";
import { forgetDecorations } from "../../knowledge/picture-memory.js";
import { dayInZone } from "./switch-dates.js";
import { isForeignKeyViolation } from "../../db/pg-errors.js";

const DAY = 86_400_000;
/** After a termination the organisation has at least 30 days to export (Terms § 16(3) with § 11(3)). */
export const EXPORT_DAYS_AFTER_TERMINATION = 30;
/** The second notice: this many days before the erasure. */
const LAST_NOTICE_DAYS = 7;

type Deps = { sql: Sql; mailer: Mailer; config: Config };
type Admin = { email: string; name: string; locale: Locale | null };

const globalAdminsOf = (sql: Sql, tenantId: string) => sql<Admin[]>`
  select email, name, locale from users where tenant_id = ${tenantId} and 'global_admin' = any(roles) and erased_at is null and suspended_at is null
    and email not like '%.invalid'`;

interface Basis {
  tenantId: string;
  name: string;
  basis: "switch" | "termination";
  sourceId: string;
  exportEndsAt: Date;
  /** The zone of the basis: the switch kept its own; a termination takes the organisation's. */
  zone: string;
}

interface Scheduled {
  tenantId: string;
  name: string;
  sourceId: string;
  exportEndsAt: Date;
  eraseAt: Date;
  firstNoticeAt: Date | null;
  lastNoticeAt: Date | null;
  dueTicketAt: Date | null;
  /** The zone the erasure kept (ADR 0535, stage 2, W9): its mails name their dates there. */
  zone: string;
}

/** Why each organisation that left is to be erased, the earliest end of its time to export first. */
async function leaving(sql: Sql): Promise<Basis[]> {
  return sql<Basis[]>`
    select t.id as tenant_id, t.name, b.basis, b.source_id, b.export_ends_at, b.zone
    from tenants t
    cross join lateral (
      select * from (
        select 'switch' as basis, s.id as source_id, s.retrieve_until as export_ends_at, s.customer_time_zone as zone
        from organisation_switch_requests s where s.tenant_id = t.id and s.withdrawn_at is null and s.erased_at is null
        union all
        select 'termination', r.id, r.effective_at + make_interval(days => ${EXPORT_DAYS_AFTER_TERMINATION}), t.time_zone
        from organisation_restrictions r where r.tenant_id = t.id and r.kind = 'termination' and r.lifted_at is null
      ) x order by export_ends_at limit 1
    ) b`;
}

async function tell(
  deps: Deps,
  { tenantId, name, zone }: { tenantId: string; name: string; zone: string },
  kind: "organisation_erasure_notice" | "organisation_erased",
  when: Date,
  admins?: Admin[],
): Promise<number> {
  const to = admins ?? (await globalAdminsOf(deps.sql, tenantId));
  for (const a of to) {
    const locale = a.locale ?? "en";
    await deps.mailer.send(
      renderMail(kind, locale, a.email, {
        ...(kind === "organisation_erasure_notice" ? { tenantId } : {}),
        name: a.name || a.email,
        organisation: name,
        when: dayInZone(when, locale, zone),
        link:
          kind === "organisation_erasure_notice"
            ? `${deps.config.webUrl}/admin/organisation#contracts`
            : deps.config.webUrl,
      }),
    );
  }
  return to.length;
}

/**
 * The hourly sweep: keeps the schedule of every organisation with an active switch or termination, takes back
 * the schedule of one that withdrew its switch or whose termination was lifted, mails the two notices
 * and gives the platform's team a preparation ticket seven days before the target date.
 */
export async function scheduleErasures(
  deps: Deps,
  log: { warn(obj: unknown, msg?: string): void },
): Promise<{ scheduled: number; told: number; due: number }> {
  const { sql, config } = deps;
  // A single instance has no contracts to end (ADR 0269).
  if ((await operatorSettings(sql)).operationMode === "single") return { scheduled: 0, told: 0, due: 0 };
  const now = new Date();
  const after = config.orgDeleteAfterExportDays * DAY;
  const bases = await leaving(sql);
  const active = new Map(bases.map((b) => [b.tenantId, b]));
  let scheduled = 0;
  // Taken back: the switch was withdrawn or the termination was lifted.
  for (const s of await sql<{ tenantId: string }[]>`select tenant_id from organisation_erasures`) {
    if (!active.has(s.tenantId)) await sql`delete from organisation_erasures where tenant_id = ${s.tenantId}`;
  }
  for (const b of active.values()) {
    // A delayed sweep must not silently extend a contractual deadline.
    const eraseAt = new Date(b.exportEndsAt.getTime() + after);
    const rows = await sql`
      insert into organisation_erasures (tenant_id, basis, source_id, export_ends_at, erase_at, customer_time_zone)
      values (${b.tenantId}, ${b.basis}, ${b.sourceId}, ${b.exportEndsAt}, ${eraseAt}, ${b.zone})
      on conflict (tenant_id) do update set basis = excluded.basis, source_id = excluded.source_id, export_ends_at = excluded.export_ends_at,
        erase_at = excluded.erase_at, customer_time_zone = excluded.customer_time_zone,
        first_notice_at = case when organisation_erasures.erase_at <> excluded.erase_at then null else organisation_erasures.first_notice_at end,
        last_notice_at = case when organisation_erasures.erase_at <> excluded.erase_at then null else organisation_erasures.last_notice_at end,
        due_ticket_at = case when organisation_erasures.erase_at <> excluded.erase_at then null else organisation_erasures.due_ticket_at end
        where organisation_erasures.source_id <> excluded.source_id or organisation_erasures.export_ends_at <> excluded.export_ends_at or organisation_erasures.erase_at <> excluded.erase_at
      returning (xmax = 0) as inserted`;
    if ((rows[0] as { inserted?: boolean } | undefined)?.inserted) scheduled++;
  }
  let told = 0,
    due = 0;
  const rows = await sql<Scheduled[]>`
    select e.tenant_id, t.name, e.source_id, e.export_ends_at, e.erase_at, e.first_notice_at, e.last_notice_at, e.due_ticket_at, e.customer_time_zone as zone
    from organisation_erasures e join tenants t on t.id = e.tenant_id`;
  for (const e of rows) {
    try {
      if (!e.firstNoticeAt) {
        await tell(deps, e, "organisation_erasure_notice", e.eraseAt);
        await sql`update organisation_erasures set first_notice_at = now() where tenant_id = ${e.tenantId}`;
        e.firstNoticeAt = now;
        told++;
      } else if (!e.lastNoticeAt && e.eraseAt.getTime() - LAST_NOTICE_DAYS * DAY <= now.getTime()) {
        await tell(deps, e, "organisation_erasure_notice", e.eraseAt);
        await sql`update organisation_erasures set last_notice_at = now() where tenant_id = ${e.tenantId}`;
        e.lastNoticeAt = now;
        told++;
      }
    } catch (err) {
      log.warn({ err, tenant: e.tenantId }, "erasure notice not sent; tried again in an hour");
      continue;
    }
    if (
      e.eraseAt.getTime() - LAST_NOTICE_DAYS * DAY <= now.getTime() &&
      e.firstNoticeAt &&
      e.lastNoticeAt &&
      !e.dueTicketAt
    ) {
      await fileTicket(
        { sql, mailer: deps.mailer, config, log },
        {
          // The Academy's own tickets to the platform's team have no reporter, like the server's alerts.
          tenantId: null,
          reporterAccountId: null,
          reporterUserId: null,
          reporterName: "Academy",
          queue: "platform",
          subject: `Organisation erasure deadline: ${e.name}`,
          category: "server",
          priority: "high",
          body: `${e.name} left the Academy; its time to retrieve its data ended on ${e.exportEndsAt.toISOString().slice(0, 10)}, and its global administrators were told twice. Execute erasure on ${e.eraseAt.toISOString().slice(0, 10)}; the contractual deadline is no later than 30 days after retrieval ends. A late sweep or failed notice does not extend that deadline.\nErase it in the admin console under Operations → Organisations → Erasures ("Erase now", the platform job erase_organisation).`,
          context: { page: `${config.adminConsoleUrl}/organisations/erasures` },
        },
      ).then(
        () => sql`update organisation_erasures set due_ticket_at = now() where tenant_id = ${e.tenantId}`,
        (err: unknown) => log.warn({ err, tenant: e.tenantId }, "erasure ticket not filed"),
      );
      due++;
    }
  }
  return { scheduled, told, due };
}

/** What erasing an organisation needs: the database, Redis, mail, settings, keys, the store and the directories. */
export interface EraseOrganisationDeps {
  sql: Sql;
  redis: Redis;
  mailer: Mailer;
  config: Config;
  keyring: Keyring;
  store: ObjectStore;
  identities: IdentityDirectory;
  directory: CellDirectory;
  log: {
    info(obj: unknown, msg?: string): void;
    error(obj: unknown, msg?: string): void;
    warn(obj: unknown, msg?: string): void;
  };
}

/** The areas of the object store whose keys start with `<area>/<tenant id>/`. */
export const STORE_AREAS = [
  "videos",
  "presentations",
  "avatars",
  "external-evidence",
  "assignments",
  "translations",
  "scorm",
  "mentoring-files",
  "logos",
  "learning-packages",
  "exports",
  "diagrams",
  "covers",
  // Pictures in lesson texts, uploaded or from own material (ADR 0409, 0562).
  "lesson-pictures",
  // No row names these files: the logo in a slide design's JSON, a material picture by its catalog entry's
  // `picture` (ADR 0562 addendum, bundle S).
  "slide-design-logos",
  "material-pictures",
  // A row names these, but the folder goes too: a file whose row never came (a stop between storing and recording it)
  // or went without it stays otherwise. `<area>/platform` is the platform's own and stays.
  "course-files",
  "live-files",
  "knowledge-pictures",
  "lesson-audio",
  "course-audio",
];
const STORE_KEY = /^[a-zA-Z0-9][a-zA-Z0-9._/-]*\/[a-zA-Z0-9._/-]+$/;

/**
 * Its own open data_request ticket in the platform's queue (ADR 0439): not any ticket of the organisation, nor a
 * closed one.
 */
async function instructionHolds(sql: Sql, tenantId: string, instruction: { ticket: number; reference: string }) {
  if (instruction.reference.trim().length < 10) return false;
  const t = await ticketCall<{ category: string; status: string } | null>(
    sql,
    "ticket_instruction",
    tenantId,
    instruction.ticket,
  );
  return t?.category === "data_request" && ["new", "open", "waiting"].includes(t.status);
}

/** The organisation's areas of the object store (STORE_AREAS). */
async function deleteStoreAreas(store: ObjectStore, tenantId: string, log: { warn(o: unknown, m: string): void }) {
  // A prefix names the folder without a closing slash: the store refuses an empty path segment.
  for (const area of STORE_AREAS)
    await store
      .deletePrefix(`${area}/${tenantId}`)
      .catch((err: unknown) => log.warn({ err, area }, "store area of an erased organisation not deleted"));
}

/** The attachments of its tickets, in the portal's store (the console erased the tickets). */
async function deleteTicketFiles(store: ObjectStore, ticketIds: string[], log: { warn(o: unknown, m: string): void }) {
  for (const id of ticketIds)
    await store
      .deletePrefix(`tickets/${id}`)
      .catch((err: unknown) => log.warn({ err, ticket: id }, "ticket files of an erased organisation not deleted"));
}

/**
 * The schedule's checks before an erasure (not for a replay or a controller's instruction): scheduled, its basis and
 * dates unchanged since, due, and both notices sent.
 */
async function checkDue(
  deps: EraseOrganisationDeps,
  tenantId: string,
  e: (Scheduled & { basis: string }) | undefined,
): Promise<void> {
  const { sql } = deps;
  if (!e)
    throw new HttpError(
      409,
      "not_scheduled",
      "this organisation is not scheduled for erasure: it hasn't left, or its time to retrieve its data isn't over",
    );
  const current = (await leaving(sql)).find((b) => b.tenantId === tenantId);
  if (
    !current ||
    current.sourceId !== e.sourceId ||
    current.exportEndsAt.getTime() !== e.exportEndsAt.getTime() ||
    e.eraseAt.getTime() !== current.exportEndsAt.getTime() + deps.config.orgDeleteAfterExportDays * DAY
  ) {
    throw new HttpError(
      409,
      "schedule_changed",
      "the switch, termination or erasure date changed: refresh the schedule before erasing",
    );
  }
  if (e.eraseAt > new Date())
    throw new HttpError(409, "not_due", `the erasure is due on ${e.eraseAt.toISOString().slice(0, 10)}`);
  if (!e.firstNoticeAt || !e.lastNoticeAt)
    throw new HttpError(409, "not_told", "the global administrators haven't had both notices yet");
}

/**
 * What the Academy made at the providers, with the organisation's keys while they still exist: AI videos and their
 * files, LiveAvatar contexts. Queued in the organisation's transaction, then deleted now.
 */
async function deleteAtProviders(deps: EraseOrganisationDeps, tenantId: string) {
  const { sql } = deps;
  await withTenant(sql, { tenantId }, async (tx) => {
    // Also of what is in the trash (ADR 0325).
    await showTrash(tx);
    const videos = await tx<{ id: string; title: string | null; originalFilename: string }[]>`
      select v.id, v.title, v.original_filename from video_assets v where exists (select 1 from avatar_jobs j where v.id = any(j.video_asset_ids))`;
    for (const v of videos)
      await queueVideoCopies(tx, {
        tenantId,
        videoAssetId: v.id,
        label: v.title ?? v.originalFilename,
        reason: "organisation_erased",
      });
    const contexts = await tx<{ contextId: string }[]>`
      select context_id from course_live_tutors where context_id is not null
      union select context_id from presentation_presenters where context_id is not null`;
    for (const c of contexts)
      await queueDeletion(tx, {
        tenantId,
        provider: "liveavatar",
        kind: "context",
        externalId: c.contextId,
        reason: "organisation_erased",
      });
  });
  const providers = await deleteAllNow({ sql, keyring: deps.keyring, config: deps.config, log: deps.log }, tenantId);
  return providers;
}

/** Every file a row of the organisation names (columns ending in `key`, secrets aside); returns how many went. */
async function deleteNamedFiles(deps: EraseOrganisationDeps, tenantId: string): Promise<number> {
  const { sql, store } = deps;
  const keys = new Set<string>();
  const columns = (await tenantTableColumns(sql)).filter(
    (c) => c.dataType === "text" && /(^|_)key$/.test(c.columnName),
  );
  for (const c of columns) {
    if (/(secret|token|hash|api|signing|idempotency|private)/i.test(`${c.tableName}.${c.columnName}`)) continue;
    const rows = await sql.unsafe<{ k: string | null }[]>(
      `select "${c.columnName}" as k from "${c.tableName}" where tenant_id = $1 and "${c.columnName}" is not null`,
      [tenantId],
    );
    for (const r of rows) if (r.k && STORE_KEY.test(r.k)) keys.add(r.k);
  }
  let files = 0;
  for (const k of keys) {
    await store.deletePrefix(k).then(
      () => files++,
      (err: unknown) => deps.log.warn({ err }, "file of an erased organisation not deleted"),
    );
  }
  return files;
}

/** The accounts behind its memberships that nothing else uses any more; returns how many went. */
async function dropUnusedAccounts(
  deps: EraseOrganisationDeps,
  people: { id: string; accountId: string | null }[],
): Promise<number> {
  const { sql, store } = deps;
  let accounts = 0;
  for (const a of new Set(people.map((p) => p.accountId).filter((x): x is string => !!x)))
    if (await dropAccountIfUnused({ sql, store, erasureLogFile: deps.config.erasureLogFile, log: deps.log }, a))
      accounts++;
  return accounts;
}

/**
 * Erases an organisation that is due (the platform job `erase_organisation`): first what the Academy
 * made at the providers, with the organisation's own keys while they still exist (AI videos, the files
 * uploaded for them, LiveAvatar contexts); then its files; then the organisation's rows, every table
 * with its `tenant_id` going with it. Platform payments, contract acceptances and the rights log keep
 * their rows without the organisation (the schema sets their link to null); the marketplace's invoices,
 * payouts and ledger entries, which the platform must keep seven years, are copied to the accounting
 * archive in the same transaction (ADR 0324), and the erasure goes into the erasure log (ADR 0330).
 * Refused when it isn't due or its administrators weren't told, or when it runs an own lab node. Its
 * former global administrators get a confirmation. `replay`: the log's entry of an erasure a restored
 * backup undid, run again under its id, without the schedule's checks and without mails.
 */
export async function eraseOrganisation(
  deps: EraseOrganisationDeps,
  tenantId: string,
  opts: { replay?: ErasureEntry; instruction?: { ticket: number; reference: string } } = {},
): Promise<Record<string, unknown>> {
  const { sql, store } = deps;
  const { replay, instruction } = opts;
  if (replay && instruction)
    throw new HttpError(400, "instruction_invalid", "a restore replay is not a new erasure instruction");
  if (instruction && !(await instructionHolds(sql, tenantId, instruction)))
    throw new HttpError(
      409,
      "instruction_invalid",
      "the verified instruction must reference an open data_request ticket of this organisation in the platform's queue",
    );
  const [e] = await sql<(Scheduled & { basis: string })[]>`
    select e.tenant_id, t.name, e.basis, e.source_id, e.export_ends_at, e.erase_at, e.first_notice_at, e.last_notice_at, e.due_ticket_at, e.customer_time_zone as zone
    from organisation_erasures e join tenants t on t.id = e.tenant_id where e.tenant_id = ${tenantId}`;
  const [tenant] = await sql<{ name: string; zone: string }[]>`
    select t.name, coalesce(e.customer_time_zone, t.time_zone) as zone
    from tenants t left join organisation_erasures e on e.tenant_id = t.id where t.id = ${tenantId}`;
  // Run again after a restore (ADR 0330): it was due and erased once; the restored database may predate its schedule.
  if (!replay && !instruction) await checkDue(deps, tenantId, e);
  if (!tenant) throw new HttpError(404, "not_found", "no such organisation");
  const [lab] = await sql`select 1 from lab_nodes where tenant_id = ${tenantId} limit 1`;
  if (lab) throw new HttpError(409, "lab_node", "the organisation runs an own lab node: remove it first");

  // 1. At the providers, with the organisation's keys (they go with it).
  const providers = await deleteAtProviders(deps, tenantId);

  // 2. Who is told afterwards, and whose sessions and accounts end.
  const admins = await globalAdminsOf(sql, tenantId);
  const people = await sql<
    { id: string; accountId: string | null }[]
  >`select id, account_id from users where tenant_id = ${tenantId}`;

  // 3. The files: every key a row names, and the organisation's areas of the store.
  const files = await deleteNamedFiles(deps, tenantId);
  await deleteStoreAreas(store, tenantId, deps.log);

  // 4. The organisation itself: every table with its tenant_id goes with it.
  for (const p of people) await revokeTokens(deps.redis, p.id, REVOKE_FOREVER);
  await forgetDecorations(deps.redis, tenantId, deps.log); // its pictures' memory (ADR 0541)
  // A deadlock or serialisation failure rolls the whole transaction back: it is tried again from its start, three
  // tries in all. The steps before it are done and not repeated; the steps after it run once, after it committed.
  const { archived, erasureId, ticketFiles } = await retryTransaction(
    () => sql.begin((tx) => eraseRows(tx, tenantId, replay)),
    { onRetry: (err) => deps.log.warn({ err, tenant: tenantId }, "organisation erasure's transaction tried again") },
  ).catch((err: unknown) => {
    if (isForeignKeyViolation(err))
      throw new HttpError(
        409,
        "still_referenced",
        `a record outside the organisation still points to it: ${(err as Error).message}`,
      );
    throw err;
  });
  await deleteTicketFiles(store, ticketFiles, deps.log);
  await deps.identities
    .removeTenant(tenantId)
    .catch((err: unknown) => deps.log.warn({ err }, "identity directory not cleaned"));
  await deps.directory
    .unregister(tenantId)
    .catch((err: unknown) => deps.log.warn({ err }, "cell directory not cleaned"));
  const accounts = await dropUnusedAccounts(deps, people);

  await saveErasureLog(sql, deps.config.erasureLogFile).catch((err: unknown) =>
    deps.log.error({ err }, "the erasure log's file could not be written"),
  );

  // 5. The confirmation (§ 11(3): the erasure is confirmed); once: not again after a restore.
  const told = replay
    ? 0
    : await tell(deps, { tenantId, ...tenant }, "organisation_erased", new Date(), admins).catch((err: unknown) => {
        deps.log.warn({ err }, "erasure confirmation not sent");
        return 0;
      });
  return {
    erased: true,
    erasureId,
    ...(replay ? { afterRestore: true } : {}),
    organisation: tenant.name,
    basis: instruction ? "controller_instruction" : (e?.basis ?? null),
    ...(instruction ? { instructionTicket: instruction.ticket } : {}),
    exportEndedAt: e?.exportEndsAt.toISOString() ?? null,
    members: people.length,
    accountsGone: accounts,
    files,
    accountingArchived: archived,
    atProviders: { done: providers.done, failed: providers.failed, notSupported: providers.notSupported.length },
    told,
  };
}
